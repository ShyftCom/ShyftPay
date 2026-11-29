import { q, withTx, num } from "./db";
import { audit } from "./audit";
import { enqueue, EMAIL_RE } from "./mail";
import { layout, type Lang } from "./mail-templates";
import { signToken, verifyToken } from "./crypto";

type Actor = { id: string; role: string };
const origin = () => process.env.APP_ORIGIN ?? "http://localhost:3000";
export const MAX_RECIPIENTS = 1000, MAX_CAMPAIGNS_PER_DAY = 5, MAX_IMPORT = 500;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

// ---------- contacts & consent ----------
/** Merchant attests consent for imported contacts; every grant is recorded immutably (who/when/source). */
export async function addContacts(orgId: string, a: Actor, raw: string, attested: boolean, listId?: string) {
  if (!attested) throw new Error("Vous devez attester disposer du consentement de ces personnes");
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean); if (lines.length > MAX_IMPORT) throw new Error(`Maximum ${MAX_IMPORT} contacts par import`);
  if (listId && !(await q("select 1 from contact_lists where id=$1 and org_id=$2", [listId, orgId])).length) throw new Error("Liste introuvable");
  let added = 0, skipped = 0;
  await withTx(async (tx) => {
    for (const l of lines) {
      const [email, ...n] = l.split(/[;,\t]/).map((x) => x.trim()); const e = (email ?? "").toLowerCase();
      if (!EMAIL_RE.test(e)) { skipped++; continue; }
      const c = await q<{ id: string; fresh: boolean }>("insert into contacts(org_id,email,name,source) values($1,$2,$3,'merchant_attested') on conflict (org_id,email) do update set name=coalesce(contacts.name, excluded.name) returning id, (xmax = 0) fresh", [orgId, e, n.join(" ").slice(0, 100) || null], tx);
      if (c[0].fresh) { added++; await q("insert into consent_records(org_id,email,action,source,evidence) values($1,$2,'granted','merchant_attested',$3)", [orgId, e, `user:${a.id}`], tx); }
      if (listId) await q("insert into list_members(list_id,contact_id) values($1,$2) on conflict do nothing", [listId, c[0].id], tx);
    }
    await audit({ actorId: a.id, role: a.role, action: "marketing.contacts_imported", resource: "organization", resourceId: orgId, meta: { added, skipped } }, tx);
  });
  return { added, skipped };
}
export async function createList(orgId: string, name: string) {
  const n = name.trim(); if (n.length < 2 || n.length > 80) throw new Error("Nom invalide");
  const r = await q<{ id: string }>("insert into contact_lists(org_id,name) values($1,$2) on conflict do nothing returning id", [orgId, n]); if (!r.length) throw new Error("Cette liste existe déjà"); return r[0].id;
}

// ---------- unsubscribe (stateless signed token) ----------
export const unsubscribeToken = (orgId: string, email: string) => signToken("unsub", `${orgId}|${email.toLowerCase()}`);
export const unsubscribeUrl = (orgId: string, email: string) => `${origin()}/unsubscribe/${unsubscribeToken(orgId, email)}`;
/** Idempotent. Per-merchant: unsubscribing from one sender never affects another. */
export async function unsubscribe(token: string) {
  const d = verifyToken("unsub", token); if (!d) throw new Error("Lien invalide"); const [orgId, email] = d.split("|");
  const r = await q("update contacts set status='unsubscribed' where org_id=$1 and email=$2 and status='subscribed' returning id", [orgId, email]);
  if (r.length) await q("insert into consent_records(org_id,email,action,source) values($1,$2,'withdrawn','unsubscribe_link')", [orgId, email]);
  return { orgId, changed: r.length > 0 };
}

// ---------- campaigns ----------
/** Merchant text becomes safe HTML: everything escaped, newlines → paragraphs, bare http(s) URLs linkified. No raw HTML (anti-XSS/phishing). */
export function bodyToHtml(body: string, vars: Record<string, string>) {
  const filled = body.replace(/\{\{(name|email)\}\}/g, (_, k) => vars[k] ?? "");
  return filled.split(/\n{2,}/).map((p) => `<p style="margin:0 0 12px">${esc(p).replace(/\n/g, "<br>").replace(/(https?:\/\/[^\s<]+)/g, (u) => `<a href="${u}" style="color:#6d28d9">${u}</a>`)}</p>`).join("");
}
export async function createCampaign(orgId: string, a: Actor, i: { name: string; subject: string; body: string; listId?: string; postalAddress: string; replyTo?: string }) {
  const f = { name: i.name.trim(), subject: i.subject.replace(/[\r\n]+/g, " ").trim(), body: i.body.trim(), addr: i.postalAddress.trim() };
  if (f.name.length < 2 || f.subject.length < 3 || f.subject.length > 150 || f.body.length < 10 || f.body.length > 10_000) throw new Error("Nom, objet ou contenu invalide");
  if (f.addr.length < 8) throw new Error("Adresse postale de l’expéditeur requise (obligation légale anti-spam)");
  if (i.replyTo && !EMAIL_RE.test(i.replyTo)) throw new Error("Email de réponse invalide");
  if (i.listId && !(await q("select 1 from contact_lists where id=$1 and org_id=$2", [i.listId, orgId])).length) throw new Error("Liste introuvable");
  const id = (await q<{ id: string }>("insert into campaigns(org_id,name,subject,body,list_id,postal_address,reply_to,created_by) values($1,$2,$3,$4,$5,$6,$7,$8) returning id", [orgId, f.name, f.subject, f.body, i.listId ?? null, f.addr, i.replyTo ?? null, a.id]))[0].id;
  await audit({ actorId: a.id, role: a.role, action: "campaign.created", resource: "campaign", resourceId: id }); return id;
}
type Camp = { id: string; org_id: string; subject: string; body: string; postal_address: string; reply_to: string | null; list_id: string | null; status: string; org: string };
export function renderCampaign(c: Pick<Camp, "subject" | "body" | "postal_address" | "org">, contact: { email: string; name: string | null; lang?: string }, unsubUrl: string) {
  const lang = (contact.lang === "en" || contact.lang === "ar" ? contact.lang : "fr") as Lang;
  const footerHtml = `${esc(c.org)} — ${esc(c.postal_address)}<br>Envoyé via ShyftPay (sandbox). <a href="${esc(unsubUrl)}">Se désabonner / Unsubscribe</a>`;
  const r = layout(lang, { title: c.subject, bodyHtml: bodyToHtml(c.body, { name: contact.name ?? "", email: contact.email }), textBody: c.body.replace(/\{\{name\}\}/g, contact.name ?? "").replace(/\{\{email\}\}/g, contact.email), footerHtml, footerText: `${c.org} — ${c.postal_address}\nSe désabonner: ${unsubUrl}` });
  return { ...r, subject: c.subject };
}
const unsubHeaders = (url: string) => ({ "List-Unsubscribe": `<${url}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });
export async function sendTest(orgId: string, a: Actor, campaignId: string, to: string) {
  const c = (await q<Camp>("select c.*,o.name org from campaigns c join organizations o on o.id=c.org_id where c.id=$1 and c.org_id=$2", [campaignId, orgId]))[0]; if (!c) throw new Error("Campagne introuvable");
  const u = unsubscribeUrl(orgId, to); const r = renderCampaign(c, { email: to, name: "Test" }, u);
  const e = await enqueue({ kind: "transactional", to, template: "campaign_test", subject: `[TEST] ${r.subject}`, html: r.html, text: r.text, orgId, dedupeKey: `camp-test:${campaignId}:${Date.now()}` });
  if (e.status === "invalid") throw new Error("Email invalide"); return e;
}
/** Queues one message per subscribed contact (idempotent per campaign+contact). Daily and size limits protect sender reputation. */
export async function sendCampaign(orgId: string, a: Actor, campaignId: string) {
  return withTx(async (tx) => {
    const c = (await q<Camp>("select c.*,o.name org from campaigns c join organizations o on o.id=c.org_id where c.id=$1 and c.org_id=$2 for update of c", [campaignId, orgId], tx))[0]; if (!c) throw new Error("Campagne introuvable");
    if (c.status !== "draft") throw new Error("Campagne déjà envoyée ou annulée");
    const today = num((await q<{ n: string }>("select count(*) n from campaigns where org_id=$1 and sent_at > now()-interval '24 hours'", [orgId], tx))[0].n); if (today >= MAX_CAMPAIGNS_PER_DAY) throw new Error(`Limite de ${MAX_CAMPAIGNS_PER_DAY} campagnes / 24 h atteinte`);
    const contacts = await q<{ id: string; email: string; name: string | null; lang: string }>(c.list_id
      ? "select c.id,c.email,c.name,c.lang from contacts c join list_members m on m.contact_id=c.id where m.list_id=$1 and c.org_id=$2 and c.status='subscribed' order by c.created_at"
      : "select id,email,name,lang from contacts where org_id=$2 and status='subscribed' and $1::uuid is null order by created_at", [c.list_id, orgId], tx);
    if (!contacts.length) throw new Error("Aucun destinataire abonné"); if (contacts.length > MAX_RECIPIENTS) throw new Error(`Maximum ${MAX_RECIPIENTS} destinataires par campagne`);
    let queued = 0;
    for (const k of contacts) {
      const u = unsubscribeUrl(orgId, k.email); const r = renderCampaign(c, k, u);
      const e = await enqueue({ kind: "marketing", to: k.email, toName: k.name, template: "campaign", subject: r.subject, html: r.html, text: r.text, lang: k.lang, orgId, campaignId, replyTo: c.reply_to, headers: unsubHeaders(u), dedupeKey: `camp:${campaignId}:${k.id}` }, tx);
      if (e.status === "queued") queued++;
    }
    await q("update campaigns set status='sending', recipients=$2, sent_at=now() where id=$1", [campaignId, contacts.length], tx);
    await audit({ actorId: a.id, role: a.role, action: "campaign.sent", resource: "campaign", resourceId: campaignId, meta: { recipients: contacts.length, queued } }, tx);
    return { recipients: contacts.length, queued };
  });
}
export const campaignStats = async (id: string) => (await q<{ queued: string; sent: string; failed: string; suppressed: string; bounced: string; complained: string; opened: string; clicked: string }>(
  "select count(*) filter (where status in ('queued','sending')) queued, count(*) filter (where status='sent') sent, count(*) filter (where status='failed') failed, count(*) filter (where status='suppressed') suppressed, count(*) filter (where status='bounced') bounced, count(*) filter (where status='complained') complained, count(*) filter (where opened_at is not null) opened, count(*) filter (where clicked_at is not null) clicked from email_messages where campaign_id=$1", [id]))[0];
