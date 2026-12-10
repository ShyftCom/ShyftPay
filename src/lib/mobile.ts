import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { q } from "./db";
import { hit } from "./ratelimit";
import { can, type Perm } from "./rbac";
import { audit } from "./audit";
import { verifyPassword } from "./auth-hash";
import { verifyTotp, hashCode } from "./totp";
import { decrypt } from "./crypto";

/** Mobile app API (merchant app). Bearer session tokens stored hashed in the same `sessions` table as web sessions,
 *  so they show up (and can be revoked) in the Security Center. Password -> pending token -> TOTP -> full token. */
export type MobileUser = { id: string; email: string; name: string; kind: string; role: string; org_id: string | null; totp_enabled: boolean; mfa_at: string | null; sid: string };
export class MobileError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const SEL = "select u.id,u.email,u.name,u.kind,u.role,u.org_id,u.totp_enabled,s.mfa_at,s.id sid from sessions s join users u on u.id=s.user_id where s.id=$1 and s.expires_at>now() and u.disabled_at is null";
const json = (status: number, data: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...extra } });
const bearer = (req: Request) => { const m = /^Bearer\s+([a-f0-9]{64})$/i.exec(req.headers.get("authorization") ?? ""); return m ? m[1] : null; };
const ip = (req: Request) => (req.headers.get("x-forwarded-for") ?? "local").split(",")[0].trim().slice(0, 45);

async function sessionFor(req: Request, mfaOk: boolean): Promise<MobileUser | null> {
  const t = bearer(req); if (!t) return null;
  return (await q<MobileUser>(SEL + (mfaOk ? " and s.mfa_ok" : " and not s.mfa_ok"), [sha(t)]))[0] ?? null;
}
export async function issueToken(userId: string, mfaOk: boolean) {
  const token = randomBytes(32).toString("hex");
  await q("insert into sessions(id,user_id,expires_at,mfa_ok,mfa_at) values($1,$2, now() + interval '30 days', $3, case when $3 then now() end)", [sha(token), userId, mfaOk]);
  return token;
}

type Ctx = { req: Request; params: Record<string, string>; body: unknown; user: MobileUser };
/** Authenticated merchant route: full (MFA-verified) token, merchant account with an organization, optional permission. */
export function withMobile(perm: Perm | null, fn: (c: Ctx) => Promise<unknown>) {
  return async (req: Request, ctx: { params: Promise<Record<string, string>> }) => {
    try {
      const user = await sessionFor(req, true);
      if (!user) return json(401, { error: { code: "unauthenticated", message: "Session expired. Sign in again." } }, { "www-authenticate": "Bearer" });
      if (user.kind !== "merchant" || !user.org_id) return json(403, { error: { code: "merchant_only", message: "The mobile app is for merchant accounts." } });
      if (perm && !can(user.role, perm)) return json(403, { error: { code: "forbidden", message: `Permission required: ${perm}` } });
      if (!(await hit(`mobile:${user.sid}`, 240, 60_000))) return json(429, { error: { code: "rate_limited", message: "Too many requests" } }, { "retry-after": "60" });
      let body: unknown;
      if (req.method === "POST") { const text = await req.text(); if (text.length > 16_384) throw new MobileError(413, "too_large", "Body too large"); if (text) { try { body = JSON.parse(text); } catch { throw new MobileError(400, "bad_json", "Invalid JSON"); } } }
      return json(200, await fn({ req, params: ctx ? await ctx.params : {}, body, user }));
    } catch (e) { return fail(e); }
  };
}
export function fail(e: unknown) {
  if (e instanceof MobileError) return json(e.status, { error: { code: e.code, message: e.message } });
  if (e instanceof z.ZodError) return json(400, { error: { code: "invalid_request", message: e.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") } });
  console.error("[mobile]", (e as Error).message); return json(500, { error: { code: "server_error", message: "Internal error" } });
}

// ---------- auth ----------
export async function mobileLogin(req: Request) {
  try {
    const p = z.object({ email: z.string().email(), password: z.string().min(1).max(200) }).parse(await req.json().catch(() => ({})));
    const email = p.email.toLowerCase();
    if (!(await hit(`mlogin:${ip(req)}:${email}`, 5, 15 * 60_000))) throw new MobileError(429, "rate_limited", "Too many attempts, try again later");
    const u = (await q<{ id: string; password_hash: string; kind: string; role: string; totp_enabled: boolean }>("select id,password_hash,kind,role,totp_enabled from users where email=$1 and disabled_at is null", [email]))[0];
    const ok = u ? await verifyPassword(u.password_hash, p.password) : false;
    if (!u || !ok) { await audit({ action: "auth.mobile_login_failed", meta: { email } }); throw new MobileError(401, "invalid_credentials", "Invalid email or password"); }
    if (u.kind !== "merchant") throw new MobileError(403, "merchant_only", "The mobile app is for merchant accounts.");
    if (!u.totp_enabled) throw new MobileError(403, "mfa_setup_required", "Turn on two-step login on the web dashboard first (Security).");
    const token = await issueToken(u.id, false);
    await audit({ actorId: u.id, role: u.role, action: "auth.mobile_password_ok_mfa_pending" });
    return json(200, { token, mfa_required: true });
  } catch (e) { return fail(e); }
}
export async function mobileMfa(req: Request) {
  try {
    const u = await sessionFor(req, false); if (!u) throw new MobileError(401, "unauthenticated", "Sign in again");
    if (!(await hit(`mmfa:${u.sid}`, 5, 10 * 60_000))) { await q("delete from sessions where id=$1", [u.sid]); throw new MobileError(429, "locked", "Too many attempts, sign in again later"); }
    const code = z.object({ code: z.string().min(6).max(20) }).parse(await req.json().catch(() => ({}))).code.replace(/\s/g, "");
    if (!(await secondFactor(u.id, code))) { await audit({ actorId: u.id, action: "auth.mobile_mfa_failed" }); throw new MobileError(401, "invalid_code", "Wrong code"); }
    await q("delete from sessions where id=$1", [u.sid]); // pending token is single-use: swap for a fresh full one
    const token = await issueToken(u.id, true);
    await audit({ actorId: u.id, role: u.role, action: "auth.mobile_login" });
    return json(200, { token, user: { name: u.name, email: u.email, role: u.role } });
  } catch (e) { return fail(e); }
}
async function secondFactor(userId: string, c: string) {
  const row = (await q<{ totp_secret: string; totp_last_step: string }>("select totp_secret,totp_last_step from users where id=$1 and totp_enabled", [userId]))[0];
  if (!row) return false;
  if (/^\d{6}$/.test(c)) {
    const st = verifyTotp(decrypt(row.totp_secret), c);
    if (st === null || st <= Number(row.totp_last_step)) return false;
    return (await q("update users set totp_last_step=$2 where id=$1 and totp_last_step < $2 returning id", [userId, st])).length > 0;
  }
  const r = await q("update recovery_codes set used_at=now() where user_id=$1 and code_hash=$2 and used_at is null returning id", [userId, hashCode(c)]);
  if (r.length) { await audit({ actorId: userId, action: "auth.recovery_code_used" }); return true; }
  return false;
}
export async function mobileLogout(req: Request) {
  const t = bearer(req); if (t) await q("delete from sessions where id=$1", [sha(t)]);
  return json(200, { ok: true });
}

// ---------- data ----------
const OK = "('succeeded','partially_refunded','refunded')";
const n = (v: unknown) => Number(v ?? 0);
export async function summary(orgId: string) {
  const [org] = await q<{ name: string; status: string }>("select name,status from organizations where id=$1", [orgId]);
  const [vol] = await q<{ gross: string; cnt: string; fees: string; refunded: string }>(`select coalesce(sum(amount_minor),0) gross, count(*) cnt, coalesce(sum(fee_minor),0) fees, coalesce(sum(refunded_minor),0) refunded from payments where org_id=$1 and status in ${OK} and created_at > now() - interval '30 days'`, [orgId]);
  const [today] = await q<{ gross: string }>(`select coalesce(sum(amount_minor),0) gross from payments where org_id=$1 and status in ${OK} and created_at >= date_trunc('day', now())`, [orgId]);
  const held = await q<{ status: string; cnt: string; amt: string }>(`select o.status, count(*) cnt, coalesce(sum(p.amount_minor - p.refunded_minor),0) amt from orders o join payments p on p.id=o.payment_id
    where o.org_id=$1 and not exists(select 1 from settlements s where s.order_id=o.id) and o.status not in ('cancelled','refunded','resolved_refund','returned') and p.amount_minor > p.refunded_minor group by o.status`, [orgId]);
  const [disp] = await q<{ cnt: string; amt: string }>(`select count(*) cnt, coalesce(sum(p.amount_minor),0) amt from disputes d join orders o on o.id=d.order_id join payments p on p.id=o.payment_id where o.org_id=$1 and d.status in ('open','under_review')`, [orgId]);
  const [settled] = await q<{ req: string; conf: string }>(`select coalesce(sum(amount_minor) filter (where status='requested'),0) req, coalesce(sum(amount_minor) filter (where status='confirmed' and confirmed_at > now() - interval '30 days'),0) conf from settlements where org_id=$1`, [orgId]);
  const days = await q<{ d: string; amt: string }>(`select to_char(date_trunc('day', created_at),'YYYY-MM-DD') d, coalesce(sum(amount_minor),0) amt from payments where org_id=$1 and status in ${OK} and created_at > now() - interval '14 days' group by 1 order by 1`, [orgId]);
  return {
    organization: { name: org?.name ?? "", status: org?.status ?? "draft" }, currency: "DZD", sandbox: true,
    volume_30d: n(vol.gross), payments_30d: n(vol.cnt), fees_30d: n(vol.fees), refunded_30d: n(vol.refunded), today: n(today.gross),
    protection: held.map((h) => ({ status: h.status, count: n(h.cnt), amount: n(h.amt) })), held_total: held.reduce((s, h) => s + n(h.amt), 0),
    disputes_open: n(disp.cnt), disputes_amount: n(disp.amt), settlements_requested: n(settled.req), settlements_confirmed_30d: n(settled.conf),
    daily: days.map((d) => ({ day: d.d, amount: n(d.amt) })),
  };
}
const STATUSES = ["succeeded", "failed", "requires_authentication", "requires_payment_method", "partially_refunded", "refunded", "cancelled", "expired", "processing"];
export async function listPayments(orgId: string, url: URL) {
  const status = url.searchParams.get("status"); const search = (url.searchParams.get("q") ?? "").trim().slice(0, 80);
  const before = url.searchParams.get("before"); const limit = Math.min(50, Math.max(1, n(url.searchParams.get("limit")) || 25));
  const args: unknown[] = [orgId]; let w = "p.org_id=$1";
  if (status && STATUSES.includes(status)) { args.push(status); w += ` and p.status=$${args.length}`; }
  if (search) { args.push(`%${search.toLowerCase()}%`); w += ` and (lower(coalesce(p.customer_email,'')) like $${args.length} or lower(coalesce(p.description,'')) like $${args.length} or p.id::text like $${args.length})`; }
  if (before && !Number.isNaN(Date.parse(before))) { args.push(before); w += ` and p.created_at < $${args.length}`; }
  args.push(limit + 1);
  const rows = await q<Record<string, unknown>>(`select p.id,p.amount_minor,p.currency,p.status,p.description,p.customer_email,p.fee_minor,p.refunded_minor,p.card_brand,p.card_last4,p.created_at,o.status order_status,o.protection_ends_at
    from payments p left join orders o on o.payment_id=p.id where ${w} order by p.created_at desc limit $${args.length}`, args);
  const more = rows.length > limit; const data = rows.slice(0, limit).map(pay);
  return { data, has_more: more, next_before: more ? data[data.length - 1].created_at : null };
}
const pay = (r: Record<string, unknown>) => ({ id: r.id as string, amount: n(r.amount_minor), currency: r.currency, status: r.status, description: r.description ?? null, customer_email: r.customer_email ?? null,
  fee: n(r.fee_minor), refunded: n(r.refunded_minor), card_brand: r.card_brand ?? null, card_last4: r.card_last4 ?? null, created_at: new Date(r.created_at as string).toISOString(),
  order_status: r.order_status ?? null, protection_ends_at: r.protection_ends_at ? new Date(r.protection_ends_at as string).toISOString() : null });
export async function getPayment(orgId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new MobileError(404, "not_found", "Payment not found");
  const r = (await q<Record<string, unknown>>(`select p.id,p.amount_minor,p.currency,p.status,p.description,p.customer_email,p.fee_minor,p.refunded_minor,p.card_brand,p.card_last4,p.created_at,o.status order_status,o.protection_ends_at,o.id order_id,o.delivered_at
    from payments p left join orders o on o.payment_id=p.id where p.id=$1 and p.org_id=$2`, [id, orgId]))[0];
  if (!r) throw new MobileError(404, "not_found", "Payment not found");
  const ships = r.order_id ? await q<{ carrier: string; tracking: string; status: string; last_event_at: string | null }>("select carrier,tracking,status,last_event_at from shipments where order_id=$1 order by created_at", [r.order_id]) : [];
  const disputes = r.order_id ? await q<{ id: string; category: string; status: string; created_at: string }>("select id,category,status,created_at from disputes where order_id=$1 order by created_at desc", [r.order_id]) : [];
  const settlement = r.order_id ? (await q<{ status: string; amount_minor: string }>("select status,amount_minor from settlements where order_id=$1", [r.order_id]))[0] ?? null : null;
  return { ...pay(r), delivered_at: r.delivered_at ? new Date(r.delivered_at as string).toISOString() : null, shipments: ships, disputes,
    settlement: settlement ? { status: settlement.status, amount: n(settlement.amount_minor) } : null };
}
export async function listDisputes(orgId: string) {
  const rows = await q<Record<string, unknown>>(`select d.id,d.category,d.description,d.status,d.created_at,p.id payment_id,p.amount_minor,p.customer_email from disputes d join orders o on o.id=d.order_id join payments p on p.id=o.payment_id
    where o.org_id=$1 order by (d.status in ('open','under_review')) desc, d.created_at desc limit 50`, [orgId]);
  return { data: rows.map((r) => ({ id: r.id, category: r.category, description: r.description, status: r.status, created_at: new Date(r.created_at as string).toISOString(), payment_id: r.payment_id, amount: n(r.amount_minor), customer_email: r.customer_email ?? null })) };
}
export async function listSettlements(orgId: string) {
  const rows = await q<Record<string, unknown>>("select s.id,s.amount_minor,s.status,s.created_at,s.confirmed_at,o.payment_id from settlements s join orders o on o.id=s.order_id where s.org_id=$1 order by s.created_at desc limit 50", [orgId]);
  return { data: rows.map((r) => ({ id: r.id, amount: n(r.amount_minor), status: r.status, created_at: new Date(r.created_at as string).toISOString(), confirmed_at: r.confirmed_at ? new Date(r.confirmed_at as string).toISOString() : null, payment_id: r.payment_id })) };
}
export async function listLinks(orgId: string, origin: string) {
  const rows = await q<Record<string, unknown>>(`select l.id,l.slug,l.type,l.amount_minor,l.description,l.active,l.uses,l.max_uses,l.views,l.expires_at,l.created_at,
    (select coalesce(sum(p.amount_minor),0) from payments p where p.link_id=l.id and p.status in ${OK}) revenue from payment_links l where l.org_id=$1 order by l.created_at desc limit 50`, [orgId]);
  return { data: rows.map((r) => ({ id: r.id, slug: r.slug, url: `${origin}/l/${r.slug}`, type: r.type, amount: r.amount_minor == null ? null : n(r.amount_minor), description: r.description ?? null, active: r.active, uses: n(r.uses), max_uses: r.max_uses == null ? null : n(r.max_uses), views: n(r.views), revenue: n(r.revenue), expires_at: r.expires_at ? new Date(r.expires_at as string).toISOString() : null, created_at: new Date(r.created_at as string).toISOString() })) };
}
export const LinkBody = z.object({ amount: z.number().int().min(100).max(1_000_000_000), description: z.string().trim().min(1).max(200), category: z.enum(["physical", "electronics", "digital", "service"]).default("physical"), single_use: z.boolean().default(false), expires_in_days: z.number().int().min(1).max(365).optional() }).strict();
