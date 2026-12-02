import { tracedLoop, bg } from "./telemetry";
import dns from "node:dns";
import { timingSafeEqual } from "node:crypto";
import { q, num, type Tx } from "./db";
import { audit } from "./audit";

export type Kind = "transactional" | "marketing";
export type OutMail = { id: string; to: string; toName?: string | null; from: string; fromName: string; replyTo?: string | null; subject: string; html: string; text: string; headers: Record<string, string> };
export interface MailProvider { name: string; sandbox: boolean; send(m: OutMail): Promise<{ providerId: string }> }

export const EMAIL_RE = /^[^\s@<>"',;:\\()[\]]{1,64}@[^\s@<>"',;:\\()[\]]{1,255}\.[A-Za-z]{2,}$/;
export const FROM = { transactional: () => ({ email: process.env.EMAIL_FROM_TX ?? "no-reply@shyftpay.local", name: "ShyftPay" }), marketing: () => ({ email: process.env.EMAIL_FROM_MKT ?? "news@shyftpay.local", name: "ShyftPay" }) };

/** Dev provider: "sends" by keeping the message in the database (viewable at /dev/mail). Nothing leaves the machine. */
export const sandboxProvider: MailProvider = { name: "sandbox", sandbox: true, async send(m) { return { providerId: `sbx_${m.id.slice(0, 8)}` }; } };
/**
 * Brevo transactional API (POST /v3/smtp/email, `api-key` header, 201 {messageId}) as documented publicly.
 * NOT verified against the live service in this environment: validate with real credentials before relying on it.
 */
export const brevoProvider = (key: string): MailProvider => ({
  name: "brevo", sandbox: false,
  async send(m) {
    const r = await fetch("https://api.brevo.com/v3/smtp/email", { method: "POST", signal: AbortSignal.timeout(10_000), headers: { "api-key": key, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ sender: { name: m.fromName, email: m.from }, to: [{ email: m.to, ...(m.toName ? { name: m.toName } : {}) }], ...(m.replyTo ? { replyTo: { email: m.replyTo } } : {}), subject: m.subject, htmlContent: m.html, textContent: m.text, headers: m.headers }) });
    if (!r.ok) throw new Error(`brevo HTTP ${r.status}`);
    const j = (await r.json().catch(() => ({}))) as { messageId?: string }; return { providerId: j.messageId ?? "unknown" };
  },
});
/** No provider in production unless configured: messages stay queued/failed, never silently "sent". */
export function getMailProvider(): MailProvider | null {
  const p = process.env.EMAIL_PROVIDER ?? (process.env.NODE_ENV === "production" ? "none" : "sandbox");
  if (p === "sandbox" && process.env.NODE_ENV !== "production") return sandboxProvider;
  if (p === "brevo" && process.env.BREVO_API_KEY) return brevoProvider(process.env.BREVO_API_KEY);
  return null;
}

const one = (s: string) => s.replace(/[\r\n]+/g, " ").trim().slice(0, 200);
export type EnqueueOpts = { kind: Kind; to: string; toName?: string | null; template: string; subject: string; html: string; text: string; lang?: string; orgId?: string | null; dedupeKey?: string; campaignId?: string | null; replyTo?: string | null; headers?: Record<string, string>; meta?: Record<string, unknown> };
export async function isSuppressed(email: string, kind: Kind, tx?: Tx) {
  return (await q("select 1 from email_suppressions where email=$1 and (scope='all' or ($2='marketing' and scope='marketing'))", [email.toLowerCase(), kind], tx)).length > 0;
}
/** Idempotent via dedupeKey. Suppressed recipients are recorded (for audit) but never sent. Safe to call inside a business transaction (outbox). */
export async function enqueue(o: EnqueueOpts, tx?: Tx): Promise<{ id?: string; status: "queued" | "suppressed" | "duplicate" | "invalid" }> {
  const to = o.to.trim().toLowerCase(); if (!EMAIL_RE.test(to)) return { status: "invalid" };
  const sup = await isSuppressed(to, o.kind, tx);
  const r = await q<{ id: string }>("insert into email_messages(org_id,kind,template,to_email,to_name,subject,html,body_text,lang,status,dedupe_key,campaign_id,reply_to,headers,meta) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) on conflict (dedupe_key) where dedupe_key is not null do nothing returning id",
    [o.orgId ?? null, o.kind, o.template, to, o.toName ? one(o.toName) : null, one(o.subject), o.html, o.text, o.lang ?? "fr", sup ? "suppressed" : "queued", o.dedupeKey ?? null, o.campaignId ?? null, o.replyTo ?? null, JSON.stringify(o.headers ?? {}), JSON.stringify(o.meta ?? {})], tx);
  return r[0] ? { id: r[0].id, status: sup ? "suppressed" : "queued" } : { status: "duplicate" };
}

export const BACKOFF_MIN = [1, 5, 30, 120, 720]; export const MAX_ATTEMPTS = 5;
async function stillAllowed(m: { kind: Kind; to_email: string; org_id: string | null; campaign_id: string | null }) {
  if (await isSuppressed(m.to_email, m.kind)) return false;
  if (m.kind === "marketing" && m.campaign_id) { const c = (await q<{ status: string }>("select status from contacts where org_id=$1 and email=$2", [m.org_id, m.to_email]))[0]; if (!c || c.status !== "subscribed") return false; }
  return true;
}
/** Leases due messages (lease also recovers crashed workers), re-checks suppression/consent at send time, sends, retries with backoff. */
async function _processQueue(limit = 20) {
  const prov = getMailProvider(); const res = { sent: 0, retried: 0, failed: 0, suppressed: 0, skipped: 0 };
  const rows = await q<{ id: string; kind: Kind; to_email: string; to_name: string | null; subject: string; html: string; body_text: string; org_id: string | null; campaign_id: string | null; reply_to: string | null; headers: Record<string, string>; attempts: number }>(
    "update email_messages set status='sending', next_attempt_at=now()+interval '2 minutes' where id in (select id from email_messages where status in ('queued','sending') and next_attempt_at<=now() order by next_attempt_at limit $1 for update skip locked) returning id,kind,to_email,to_name,subject,html,body_text,org_id,campaign_id,reply_to,headers,attempts", [limit]);
  for (const m of rows) {
    if (!(await stillAllowed(m))) { await q("update email_messages set status='suppressed' where id=$1", [m.id]); res.suppressed++; continue; }
    if (!prov) { await q("update email_messages set status='queued', next_attempt_at=now()+interval '10 minutes', error='aucun fournisseur d’email configuré' where id=$1", [m.id]); res.skipped++; continue; }
    const f = FROM[m.kind]();
    try {
      const r = await prov.send({ id: m.id, to: m.to_email, toName: m.to_name, from: f.email, fromName: f.name, replyTo: m.reply_to, subject: m.subject, html: m.html, text: m.body_text, headers: m.headers });
      await q("update email_messages set status='sent', provider=$2, provider_message_id=$3, sent_at=now(), attempts=attempts+1, error=null where id=$1", [m.id, prov.name, r.providerId]); res.sent++;
    } catch (e) {
      const n = m.attempts + 1; const err = String((e as Error).message).slice(0, 200);
      if (n >= MAX_ATTEMPTS) { await q("update email_messages set status='failed', attempts=$2, error=$3 where id=$1", [m.id, n, err]); res.failed++; }
      else { await q("update email_messages set status='queued', attempts=$2, error=$3, next_attempt_at=now()+make_interval(mins=>$4) where id=$1", [m.id, n, err, BACKOFF_MIN[n - 1]]); res.retried++; }
    }
  }
  return res;
}
const g = globalThis as unknown as { __mailTimer?: NodeJS.Timeout };
export function startMailLoop() {
  if (g.__mailTimer || process.env.PG_PATH) return;
  let busy = false;
  g.__mailTimer = setInterval(bg(async () => { if (busy) return; busy = true; try { await processQueue(); const { runNotificationJobs } = await import("./notify"); await runNotificationJobs(); const { runSupportJobs } = await import("./support"); await runSupportJobs(); const { runSchedules } = await import("./reports"); await runSchedules(); } catch { /* next tick */ } finally { busy = false; } }), 3000);
  g.__mailTimer.unref?.();
}
export async function retryMessage(actorId: string, id: string) {
  const r = await q("update email_messages set status='queued', attempts=0, next_attempt_at=now(), error=null where id=$1 and status in ('failed','queued')  returning id", [id]); if (!r.length) throw new Error("Message introuvable");
  await audit({ actorId, action: "email.retry", resource: "email_message", resourceId: id });
}

// ---------- suppression & provider events ----------
export async function suppress(email: string, scope: "all" | "marketing", reason: string, by?: string) {
  const e = email.trim().toLowerCase(); if (!EMAIL_RE.test(e)) throw new Error("Email invalide");
  await q("insert into email_suppressions(email,scope,reason,created_by) values($1,$2,$3,$4) on conflict (email,scope) do nothing", [e, scope, reason, by ?? null]);
}
export async function unsuppress(actorId: string, email: string, scope: string) {
  const r = await q("delete from email_suppressions where email=$1 and scope=$2 returning email", [email.toLowerCase(), scope]); if (!r.length) throw new Error("Entrée introuvable");
  await audit({ actorId, action: "email.suppression_removed", resource: "email", resourceId: "***" });
}
export type ProviderEvent = { type: "delivered" | "hard_bounce" | "soft_bounce" | "complaint" | "unsubscribe" | "opened" | "clicked"; email: string; messageId?: string };
/** Normalized provider callback handling. Hard bounces and complaints suppress the address globally; duplicates are harmless. */
export async function ingestProviderEvent(ev: ProviderEvent) {
  const email = ev.email.trim().toLowerCase(); if (!EMAIL_RE.test(email)) return "ignored" as const;
  const where = ev.messageId ? "provider_message_id=$1" : "to_email=$1 and id=(select id from email_messages where to_email=$1 order by created_at desc limit 1)"; const arg = ev.messageId ?? email;
  if (ev.type === "hard_bounce") { await suppress(email, "all", "hard_bounce"); await q(`update email_messages set status='bounced' where ${where}`, [arg]); }
  else if (ev.type === "complaint") { await suppress(email, "all", "complaint"); await q(`update email_messages set status='complained' where ${where}`, [arg]); }
  else if (ev.type === "unsubscribe") { await q("update contacts set status='unsubscribed' where email=$1", [email]); await q("insert into consent_records(org_id,email,action,source) select org_id,email,'withdrawn','provider_unsubscribe' from contacts where email=$1", [email]); }
  else if (ev.type === "opened") await q(`update email_messages set opened_at=coalesce(opened_at,now()) where ${where}`, [arg]);
  else if (ev.type === "clicked") await q(`update email_messages set clicked_at=coalesce(clicked_at,now()) where ${where}`, [arg]);
  return "ok" as const;
}
/** Maps Brevo-style event names (per its public webhook docs; verify at integration time). */
export function mapProviderPayload(p: unknown): ProviderEvent[] {
  const arr = Array.isArray(p) ? p : [p]; const out: ProviderEvent[] = [];
  const M: Record<string, ProviderEvent["type"]> = { delivered: "delivered", hard_bounce: "hard_bounce", hardBounce: "hard_bounce", soft_bounce: "soft_bounce", softBounce: "soft_bounce", spam: "complaint", complaint: "complaint", unsubscribed: "unsubscribe", unsubscribe: "unsubscribe", opened: "opened", unique_opened: "opened", click: "clicked", clicked: "clicked" };
  for (const x of arr.slice(0, 200)) { const o = x as Record<string, unknown>; const t = M[String(o?.event ?? "")]; const email = String(o?.email ?? ""); if (t && email) out.push({ type: t, email, messageId: (o["message-id"] ?? o.messageId) ? String(o["message-id"] ?? o.messageId) : undefined }); }
  return out;
}
export function checkWebhookAuth(header: string | null) {
  const secret = process.env.EMAIL_WEBHOOK_SECRET; if (!secret || !header) return false;
  const a = Buffer.from(header.replace(/^Bearer /, "")), b = Buffer.from(secret); return a.length === b.length && timingSafeEqual(a, b);
}

// ---------- sender domain DNS (SPF / DKIM / DMARC) ----------
export const hasSpf = (txt: string[][]) => txt.map((r) => r.join("")).some((t) => /^v=spf1\b/i.test(t));
export const spfIncludes = (txt: string[][], inc: string) => txt.map((r) => r.join("")).some((t) => /^v=spf1\b/i.test(t) && t.includes(`include:${inc}`));
export const dmarcPolicy = (txt: string[][]) => { const t = txt.map((r) => r.join("")).find((x) => /^v=DMARC1\b/i.test(x)); return t ? (/;\s*p=(\w+)/i.exec(t)?.[1]?.toLowerCase() ?? "none") : null; };
export async function checkDomain(domain: string, dkimSelector?: string, spfInclude?: string) {
  if (!/^[a-z0-9.-]{3,100}$/i.test(domain)) throw new Error("Domaine invalide");
  const txt = async (n: string) => dns.promises.resolveTxt(n).catch(() => [] as string[][]);
  const spf = await txt(domain), dmarc = await txt(`_dmarc.${domain}`), dkim = dkimSelector && /^[a-z0-9_-]{1,63}$/i.test(dkimSelector) ? await txt(`${dkimSelector}._domainkey.${domain}`) : null;
  return { domain, spf: hasSpf(spf), spfIncludesProvider: spfInclude ? spfIncludes(spf, spfInclude) : null, dkim: dkim ? dkim.length > 0 : null, dmarc: dmarcPolicy(dmarc) };
}
export const queueStats = async () => (await q<{ status: string; n: string }>("select status,count(*) n from email_messages group by status")).reduce((a, r) => ({ ...a, [r.status]: num(r.n) }), {} as Record<string, number>);
export const processQueue = tracedLoop("job.mail_queue", _processQueue);
