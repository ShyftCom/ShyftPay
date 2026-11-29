import { q, type Tx } from "./db";
import { audit } from "./audit";
import { can, type Perm } from "./rbac";
import { enqueue } from "./mail";
import { render, type Lang } from "./mail-templates";

export type Category = "security" | "billing" | "orders" | "compliance" | "account";
export const CATEGORIES: Category[] = ["security", "billing", "orders", "compliance", "account"];
const MANDATORY: Category[] = ["security"]; // cannot be switched off
const origin = () => process.env.APP_ORIGIN ?? "http://localhost:3000";
const lng = (l?: string | null): Lang => (l === "en" || l === "ar" ? l : "fr");
export const absolute = (p: string) => (p.startsWith("http") ? p : `${origin()}${p}`);

type Recipient = { id: string; email: string; name: string; lang: string; role: string };
/** Never lets email problems break the caller: callers use this from business flows. */
async function safe<T>(fn: () => Promise<T>): Promise<T | undefined> { try { return await fn(); } catch (e) { console.error("[notify]", (e as Error).message); return undefined; } }

async function wantsEmail(userId: string, cat: Category, tx?: Tx) {
  if (MANDATORY.includes(cat)) return true;
  const r = (await q<{ email: boolean }>("select email from notification_prefs where user_id=$1 and category=$2", [userId, cat], tx))[0]; return r ? r.email : true;
}
export async function setPref(userId: string, cat: string, email: boolean) {
  if (!(CATEGORIES as string[]).includes(cat)) throw new Error("Catégorie inconnue"); if (MANDATORY.includes(cat as Category)) throw new Error("Les alertes de sécurité ne peuvent pas être désactivées");
  await q("insert into notification_prefs(user_id,category,email) values($1,$2,$3) on conflict (user_id,category) do update set email=excluded.email", [userId, cat, email]);
}
/** Direct transactional email to an external address (e.g. the buyer). */
export const emailTo = (o: { to: string; template: string; lang?: string; data: Record<string, unknown>; url?: string; dedupeKey?: string; orgId?: string }, tx?: Tx) =>
  safe(() => { const r = render(o.template, lng(o.lang), o.data, o.url ? absolute(o.url) : undefined); return enqueue({ kind: "transactional", to: o.to, template: o.template, subject: r.subject, html: r.html, text: r.text, lang: lng(o.lang), dedupeKey: o.dedupeKey, orgId: o.orgId }, tx); });

async function deliver(rec: Recipient, o: { category: Category; template: string; data: Record<string, unknown>; url?: string; dedupeKey?: string; orgId?: string; inApp?: { title: string; body?: string } }, tx?: Tx) {
  if (o.inApp) await q("insert into notifications(user_id,org_id,category,title,body,link) values($1,null,$2,$3,$4,$5)", [rec.id, o.category, o.inApp.title.slice(0, 160), o.inApp.body?.slice(0, 500) ?? null, o.url ?? null], tx);
  if (await wantsEmail(rec.id, o.category, tx)) await emailTo({ to: rec.email, template: o.template, lang: rec.lang, data: { name: rec.name, ...o.data }, url: o.url, dedupeKey: o.dedupeKey ? `${o.dedupeKey}:${rec.id}` : undefined, orgId: o.orgId }, tx);
}
export const notifyUser = (userId: string, o: Parameters<typeof deliver>[1], tx?: Tx) => safe(async () => { const u = (await q<Recipient>("select id,email,name,lang,role from users where id=$1", [userId], tx))[0]; if (u) await deliver(u, o, tx); });
const ORG_ROLES: Record<Category, string[]> = { security: ["owner", "administrator"], billing: ["owner", "administrator", "finance_manager"], orders: ["owner", "administrator", "customer_support", "employee"], compliance: ["owner", "administrator"], account: ["owner", "administrator"] };
/** Fans out to the merchant users who should see this category (in-app + email per preferences). */
export const notifyOrg = (orgId: string, o: Parameters<typeof deliver>[1], tx?: Tx) => safe(async () => {
  const users = await q<Recipient>("select id,email,name,lang,role from users where org_id=$1 and kind='merchant' and role = any($2)", [orgId, ORG_ROLES[o.category]], tx);
  for (const u of users) await deliver(u, { ...o, orgId }, tx);
});
export const notifyStaff = (perm: Perm, o: Parameters<typeof deliver>[1], tx?: Tx) => safe(async () => {
  const users = (await q<Recipient>("select id,email,name,lang,role from users where kind='staff'", [], tx)).filter((u) => can(u.role, perm));
  for (const u of users) await deliver(u, o, tx);
});

export const unreadCount = async (userId: string) => Number((await q<{ n: string }>("select count(*) n from notifications where user_id=$1 and read_at is null", [userId]))[0].n);
export async function markRead(userId: string, id?: string) { await q("update notifications set read_at=now() where user_id=$1 and read_at is null and ($2::uuid is null or id=$2)", [userId, id ?? null]); }

/** Periodic jobs (idempotent via dedupe keys): KYB document expiry notices, stale review cases for staff. */
export async function runNotificationJobs(now = new Date()) {
  const out = { expiry: 0, stale: 0 };
  const docs = await q<{ org_id: string; case_id: string; field_key: string; expires_on: string; d: string }>(
    "select c.org_id,d.case_id,d.field_key,d.expires_on, (d.expires_on - $1::date) d from (select distinct on (case_id,field_key) * from kyb_documents order by case_id,field_key,version desc) d join kyb_cases c on c.id=d.case_id where d.expires_on is not null and d.expires_on <= $1::date + 30", [now.toISOString().slice(0, 10)]);
  const byOrg = new Map<string, { band: string; keys: string[] }>();
  for (const x of docs) { const days = Number(x.d); const band = days < 0 ? "expired" : days <= 7 ? "7d" : "30d"; const rank: Record<string, number> = { expired: 0, "7d": 1, "30d": 2 }; const cur = byOrg.get(x.org_id) ?? { band, keys: [] as string[] }; cur.keys.push(x.field_key); if (rank[band] < rank[cur.band]) cur.band = band; byOrg.set(x.org_id, cur); }
  for (const [orgId, v] of byOrg) { await notifyOrg(orgId, { category: "compliance", template: "kyb_expiring", data: { docs: v.keys.join(", ") }, url: "/dashboard/onboarding", dedupeKey: `kyb-exp:${orgId}:${v.band}:${now.toISOString().slice(0, 7)}`, inApp: { title: "Documents KYB à renouveler", body: v.keys.join(", ") } }); out.expiry++; }
  const stale = await q<{ id: string; what: string }>("select id, 'risk' what from risk_cases where status='open' and created_at < $1::timestamptz - interval '48 hours' union all select id, 'kyb' from kyb_cases where status='submitted' and submitted_at < $1::timestamptz - interval '48 hours'", [now.toISOString()]);
  for (const s of stale) { await notifyStaff(s.what === "risk" ? "risk:review" : "kyb:review", { category: "compliance", template: "staff_alert", data: { title: s.what === "risk" ? "Dossier de risque en attente > 48 h" : "Dossier KYB en attente > 48 h", body: `Dossier ${s.id.slice(0, 8)} non traité depuis plus de 48 h.` }, url: s.what === "risk" ? `/admin/risk/${s.id}` : `/admin/kyb/${s.id}`, dedupeKey: `stale:${s.what}:${s.id}`, inApp: { title: "Dossier en attente > 48 h", body: s.id.slice(0, 8) } }); out.stale++; }
  return out;
}
void audit;
