import { randomBytes, randomUUID } from "node:crypto";
import { q, withTx, num, type Tx } from "./db";
import { audit } from "./audit";
import { can } from "./rbac";
import { encryptFile, decryptFile } from "./crypto";
import { putObject, getObject } from "./storage";
import { MAX_BYTES, sniff, scan, sha256, safeName } from "./scan";
import { emailTo, notifyUser, notifyStaff } from "./notify";

export const CATEGORIES: Record<string, { label: string; dept: string; priority: Priority }> = {
  general: { label: "Question générale", dept: "general", priority: "normal" }, payments: { label: "Paiements", dept: "payments", priority: "high" }, refunds: { label: "Remboursements", dept: "payments", priority: "normal" },
  kyb: { label: "Vérification (KYB)", dept: "kyb", priority: "normal" }, disputes: { label: "Litiges", dept: "disputes", priority: "high" }, technical: { label: "Technique / API", dept: "technical", priority: "normal" },
  billing: { label: "Facturation & frais", dept: "billing", priority: "normal" }, account: { label: "Compte & accès", dept: "general", priority: "normal" }, security: { label: "Sécurité (fraude, compromission)", dept: "technical", priority: "urgent" },
};
export const DEPARTMENTS = ["general", "payments", "kyb", "disputes", "technical", "billing"] as const;
export const STATUSES = ["open", "assigned", "in_progress", "waiting_customer", "waiting_merchant", "escalated", "resolved", "closed"] as const;
export type Status = (typeof STATUSES)[number]; export type Priority = "low" | "normal" | "high" | "urgent"; const PRIOS: Priority[] = ["low", "normal", "high", "urgent"];
export const RESOURCES = ["order", "payment", "invoice", "transfer", "card", "dispute", "kyb_case", "settlement"] as const;
export const MAX_FILES = 5, REOPEN_DAYS = 14, AUTO_CLOSE_DAYS = 7;
export const DEFAULT_SLA: Record<Priority, [number, number]> = { urgent: [30, 240], high: [120, 1440], normal: [480, 4320], low: [1440, 10080] };

export type Ticket = { id: string; number: string; org_id: string | null; requester_kind: "merchant_user" | "customer" | "staff"; requester_user_id: string | null; requester_email: string; requester_name: string; token: string | null; subject: string; category: string; priority: Priority; status: Status; department: string; assigned_to: string | null; resource_type: string | null; resource_id: string | null; first_responded_at: string | null; resolved_at: string | null; closed_at: string | null; escalated_at: string | null; sla_paused_at: string | null; sla_paused_seconds: string; csat_score: number | null; last_activity_at: string; created_at: string };
export type Viewer = { kind: "staff"; id: string; role: string } | { kind: "merchant"; id: string; role: string; orgId: string } | { kind: "token"; token: string };
const origin = () => process.env.APP_ORIGIN ?? "http://localhost:3000";
const text = (s: unknown, min: number, max: number, label: string) => { const v = String(s ?? "").replace(/\r\n/g, "\n").trim(); if (v.length < min || v.length > max) throw new Error(`${label} : ${min} à ${max} caractères`); return v; };
const ev = (id: string, kind: string, detail: string | null, actor: string | null, tx?: Tx) => q("insert into ticket_events(ticket_id,kind,detail,actor_id) values($1,$2,$3,$4)", [id, kind, detail, actor], tx);
export const ticketUrl = (t: Pick<Ticket, "id" | "token" | "requester_kind">) => (t.requester_kind === "customer" && t.token ? `/support/t/${t.token}` : `/dashboard/support/${t.id}`);

// ---------- SLA ----------
export async function slaPolicies(tx?: Tx): Promise<Record<Priority, [number, number]>> {
  const out = { ...DEFAULT_SLA }; for (const r of await q<{ priority: Priority; first_response_minutes: number; resolution_minutes: number }>("select * from sla_policies", [], tx)) out[r.priority] = [r.first_response_minutes, r.resolution_minutes]; return out;
}
export async function setSla(actor: { id: string; role: string }, priority: Priority, firstMin: number, resMin: number) {
  if (!PRIOS.includes(priority) || !Number.isInteger(firstMin) || !Number.isInteger(resMin) || firstMin < 5 || resMin < firstMin) throw new Error("Politique SLA invalide");
  await q("insert into sla_policies(priority,first_response_minutes,resolution_minutes) values($1,$2,$3) on conflict (priority) do update set first_response_minutes=excluded.first_response_minutes, resolution_minutes=excluded.resolution_minutes", [priority, firstMin, resMin]);
  await audit({ actorId: actor.id, role: actor.role, action: "support.sla_updated", resource: "sla", resourceId: priority });
}
export type Sla = { firstDue: Date; resolutionDue: Date; paused: boolean; firstBreached: boolean; resolutionBreached: boolean; firstMet: boolean };
/** Due times = creation + policy + every paused interval. While waiting on the requester the clock is paused and nothing can breach. */
export function slaState(t: Pick<Ticket, "created_at" | "priority" | "first_responded_at" | "resolved_at" | "closed_at" | "sla_paused_at" | "sla_paused_seconds">, pol: Record<Priority, [number, number]>, now = new Date()): Sla {
  const [f, r] = pol[t.priority]; const extra = num(t.sla_paused_seconds) * 1000 + (t.sla_paused_at ? now.getTime() - new Date(t.sla_paused_at).getTime() : 0);
  const base = new Date(t.created_at).getTime(); const firstDue = new Date(base + f * 60_000 + extra), resolutionDue = new Date(base + r * 60_000 + extra); const paused = !!t.sla_paused_at;
  const done = !!(t.resolved_at || t.closed_at);
  return { firstDue, resolutionDue, paused, firstMet: !!t.first_responded_at, firstBreached: !paused && !t.first_responded_at && !done && now > firstDue, resolutionBreached: !paused && !done && now > resolutionDue };
}

// ---------- attachments ----------
export type FileIn = { name: string; data: Buffer; restricted?: boolean };
async function storeFiles(tx: Tx, ticketId: string, messageId: string | null, files: FileIn[], by: string) {
  if (files.length > MAX_FILES) throw new Error(`Maximum ${MAX_FILES} fichiers`);
  const rejected: string[] = [];
  for (const f of files) {
    if (!f.data.length) throw new Error("Fichier vide"); if (f.data.length > MAX_BYTES) throw new Error("Fichier trop volumineux (5 Mo max)");
    const kind = sniff(f.data); if (!kind) throw new Error("Type de fichier non autorisé (PDF, PNG ou JPEG)");
    const sc = scan(f.data, kind.mime); const key = randomUUID(); const { blob, dekEnc } = encryptFile(f.data); putObject(key, blob);
    await q("insert into ticket_attachments(ticket_id,message_id,original_name,mime,size,sha256,storage_key,dek_enc,scan_status,restricted,uploaded_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)", [ticketId, messageId, `${safeName(f.name.replace(/\.[^.]*$/, ""))}.${kind.ext}`, kind.mime, f.data.length, sha256(f.data), key, dekEnc, sc.clean ? "clean" : "quarantined", !!f.restricted, by], tx);
    if (!sc.clean) rejected.push(f.name);
  }
  return rejected;
}
/** Download authorization: tenant/token ownership, quarantine block, and restricted files only for staff with support:sensitive. */
export async function readAttachment(viewer: Viewer, id: string) {
  const a = (await q<{ ticket_id: string; original_name: string; mime: string; storage_key: string; dek_enc: string; scan_status: string; restricted: boolean }>("select * from ticket_attachments where id=$1", [id]))[0]; if (!a) return null;
  const t = await loadTicket(a.ticket_id); if (!t || !(await canView(t, viewer))) return null;
  if (a.scan_status !== "clean") return null;
  if (a.restricted && !(viewer.kind === "staff" && can(viewer.role, "support:sensitive")) && !(await isUploader(a, viewer))) return null;
  await audit({ actorId: viewer.kind === "token" ? null : viewer.id, role: viewer.kind === "token" ? "customer" : viewer.role, action: "support.attachment_accessed", resource: "ticket", resourceId: a.ticket_id });
  return { name: a.original_name, mime: a.mime, data: decryptFile(getObject(a.storage_key), a.dek_enc) };
}
const isUploader = async (a: { ticket_id: string }, v: Viewer) => v.kind !== "staff" && (await q("select 1 from ticket_attachments where ticket_id=$1 and uploaded_by=$2 limit 1", [a.ticket_id, v.kind === "token" ? `token` : `user:${v.id}`])).length > 0;

// ---------- access ----------
export const loadTicket = async (id: string, tx?: Tx) => (await q<Ticket>("select * from tickets where id=$1", [id], tx))[0] ?? null;
export const loadByToken = async (token: string) => (/^[0-9a-f]{64}$/.test(token) ? (await q<Ticket>("select * from tickets where token=$1", [token]))[0] ?? null : null);
export async function canView(t: Ticket, v: Viewer): Promise<boolean> {
  if (v.kind === "staff") return can(v.role, "support:handle");
  if (v.kind === "token") return !!t.token && t.token === v.token;
  if (t.requester_kind !== "merchant_user" || !t.org_id || t.org_id !== v.orgId) return false; // customer tickets about a merchant stay private to the customer + support
  return t.requester_user_id === v.id || can(v.role, "support:org");
}
export type Msg = { id: string; author_kind: string; author_name: string; body: string; internal: boolean; created_at: string };
/** Requesters never receive internal notes. */
export const messagesFor = (t: Ticket, v: Viewer) => q<Msg>(`select id,author_kind,author_name,body,internal,created_at from ticket_messages where ticket_id=$1 ${v.kind === "staff" ? "" : "and not internal"} order by created_at`, [t.id]);
export const attachmentsFor = async (t: Ticket, v: Viewer) => {
  const rows = await q<{ id: string; message_id: string | null; original_name: string; size: number; scan_status: string; restricted: boolean; uploaded_by: string }>("select id,message_id,original_name,size,scan_status,restricted,uploaded_by from ticket_attachments where ticket_id=$1 order by created_at", [t.id]);
  return rows.map((r) => ({ ...r, downloadable: r.scan_status === "clean" && (!r.restricted || (v.kind === "staff" && can(v.role, "support:sensitive")) || (v.kind !== "staff" && r.uploaded_by === (v.kind === "token" ? "token" : `user:${v.id}`))) }));
};

// ---------- create / reply ----------
const hits = new Map<string, { n: number; t: number }>();
const limited = (k: string, max: number, ms: number) => { const now = Date.now(), h = hits.get(k); if (!h || now - h.t > ms) { hits.set(k, { n: 1, t: now }); return false; } return ++h.n > max; };
async function checkResource(orgId: string | null, type: string | null, id: string | null, tx?: Tx) {
  if (!type) return null; if (!(RESOURCES as readonly string[]).includes(type) || !id || !/^[0-9a-f-]{36}$/.test(id)) throw new Error("Élément lié invalide");
  if (!orgId) throw new Error("Élément lié invalide");
  const tbl: Record<string, string> = { order: "orders", payment: "payments", invoice: "invoices", transfer: "transfers", card: "cards", settlement: "settlements", kyb_case: "kyb_cases" };
  const sql = type === "dispute" ? "select 1 from disputes d join orders o on o.id=d.order_id where d.id=$1 and o.org_id=$2" : `select 1 from ${tbl[type]} where id=$1 and org_id=$2`; // tenant check: you can only link your own records
  if (!(await q(sql, [id, orgId], tx)).length) throw new Error("Élément lié introuvable pour votre compte"); return { type, id };
}
export type NewTicket = { subject: string; body: string; category: string; resource?: { type: string; id: string } | null; files?: FileIn[]; sensitiveFiles?: boolean };
export async function createTicket(who: { kind: "merchant_user"; userId: string; orgId: string; email: string; name: string } | { kind: "customer"; email: string; name: string; orderToken?: string; honeypot?: string } | { kind: "staff"; userId: string; email: string; name: string; orgId?: string; role: string }, i: NewTicket) {
  const subject = text(i.subject, 5, 140, "Objet"), body = text(i.body, 10, 8000, "Message"); const cat = CATEGORIES[i.category]; if (!cat) throw new Error("Catégorie invalide");
  const email = who.email.trim().toLowerCase(); if (!/^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/.test(email)) throw new Error("Email invalide");
  let orgId: string | null = who.kind === "customer" ? null : (who as { orgId?: string }).orgId ?? null; let resource = i.resource ?? null;
  if (who.kind === "customer") {
    if (who.honeypot) throw new Error("Requête refusée"); if (limited(`tk:${email}`, 3, 3_600_000)) throw new Error("Trop de demandes : réessayez dans une heure");
    if (who.orderToken) { const o = (await q<{ id: string; org_id: string }>("select id,org_id from orders where access_token=$1", [who.orderToken]))[0]; if (!o) throw new Error("Commande introuvable"); orgId = o.org_id; resource = { type: "order", id: o.id }; }
  } else if (limited(`tku:${email}`, 100, 3_600_000)) throw new Error("Trop de demandes");
  const link = await checkResource(who.kind === "customer" ? orgId : orgId, resource?.type ?? null, resource?.id ?? null);
  const token = who.kind === "customer" ? randomBytes(32).toString("hex") : null; const kind = who.kind;
  const pol = await slaPolicies();
  const t = await withTx(async (tx) => {
    const row = (await q<Ticket>("insert into tickets(org_id,requester_kind,requester_user_id,requester_email,requester_name,token,subject,category,priority,department,resource_type,resource_id) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning *", [orgId, kind, who.kind === "customer" ? null : who.userId, email, who.name.trim().slice(0, 100) || email, token, subject, i.category, cat.priority, cat.dept, link?.type ?? null, link?.id ?? null], tx))[0];
    const m = (await q<{ id: string }>("insert into ticket_messages(ticket_id,author_kind,author_user_id,author_name,body) values($1,'requester',$2,$3,$4) returning id", [row.id, who.kind === "customer" ? null : who.userId, row.requester_name, body], tx))[0].id;
    const rejected = await storeFiles(tx, row.id, m, (i.files ?? []).map((f) => ({ ...f, restricted: !!i.sensitiveFiles })), who.kind === "customer" ? "token" : `user:${who.userId}`);
    await ev(row.id, "created", `${i.category} · priorité ${cat.priority}${link ? ` · lié à ${link.type}` : ""}`, who.kind === "customer" ? null : who.userId, tx);
    await audit({ actorId: who.kind === "customer" ? null : who.userId, role: who.kind === "customer" ? "customer" : (who as { role?: string }).role ?? "owner", action: "ticket.created", resource: "ticket", resourceId: row.id, meta: { category: i.category } }, tx);
    await emailTo({ to: email, template: "ticket_created", data: { name: row.requester_name, number: row.number, subject }, url: ticketUrl(row), dedupeKey: `tk-created:${row.id}`, orgId: orgId ?? undefined }, tx);
    if (rejected.length) await ev(row.id, "attachment_quarantined", rejected.join(", "), null, tx);
    return { row, rejected };
  });
  if (cat.priority === "urgent") await notifyStaff("support:handle", { category: "account", template: "staff_alert", data: { title: `Ticket urgent ${t.row.number}`, body: subject }, url: `/admin/support/${t.row.id}`, dedupeKey: `tk-urgent:${t.row.id}`, inApp: { title: `Ticket urgent ${t.row.number}`, body: subject } });
  void pol; return { id: t.row.id, number: t.row.number, token, rejected: t.rejected };
}
const closedForReply = (t: Ticket) => t.status === "closed" && t.closed_at && Date.now() - new Date(t.closed_at).getTime() > REOPEN_DAYS * 864e5;
export async function addMessage(v: Viewer, ticketId: string, i: { body: string; internal?: boolean; files?: FileIn[]; sensitiveFiles?: boolean; status?: Status }) {
  const body = text(i.body, 1, 8000, "Message"); const t = await loadTicket(ticketId); if (!t || !(await canView(t, v))) throw new Error("Ticket introuvable");
  const staff = v.kind === "staff"; if (i.internal && !staff) throw new Error("Notes internes réservées au support");
  if (!staff && closedForReply(t)) throw new Error(`Ticket clos depuis plus de ${REOPEN_DAYS} jours : ouvrez une nouvelle demande`);
  if (staff && i.status && !(STATUSES as readonly string[]).includes(i.status)) throw new Error("Statut invalide");
  const name = staff ? `Support ShyftPay` : t.requester_name; const by = staff ? `staff:${v.id}` : v.kind === "token" ? "token" : `user:${v.id}`;
  const out = await withTx(async (tx) => {
    const cur = (await q<Ticket>("select * from tickets where id=$1 for update", [ticketId], tx))[0];
    const m = (await q<{ id: string }>("insert into ticket_messages(ticket_id,author_kind,author_user_id,author_name,body,internal) values($1,$2,$3,$4,$5,$6) returning id", [ticketId, staff ? "staff" : "requester", v.kind === "token" ? null : v.id, name, body, !!i.internal], tx))[0].id;
    const rejected = await storeFiles(tx, ticketId, m, (i.files ?? []).map((f) => ({ ...f, restricted: !!i.sensitiveFiles })), by);
    let next: Status = cur.status; const now = new Date();
    if (staff && !i.internal) {
      if (!cur.first_responded_at) await q("update tickets set first_responded_at=now() where id=$1", [ticketId], tx);
      next = i.status ?? (["resolved", "closed", "escalated"].includes(cur.status) ? cur.status : cur.requester_kind === "merchant_user" ? "waiting_merchant" : "waiting_customer");
    } else if (staff && i.internal) next = i.status ?? cur.status;
    else if (!staff) next = ["resolved", "closed"].includes(cur.status) ? "open" : ["waiting_customer", "waiting_merchant"].includes(cur.status) ? (cur.assigned_to ? "in_progress" : "open") : cur.status;
    if (next !== cur.status) await changeStatus(tx, cur, next, staff ? v.id : null, now); else await q("update tickets set last_activity_at=now() where id=$1", [ticketId], tx);
    if (!staff && ["resolved", "closed"].includes(cur.status)) await ev(ticketId, "reopened", "Réouvert par le demandeur", null, tx);
    await ev(ticketId, i.internal ? "note" : staff ? "reply" : "requester_reply", null, v.kind === "token" ? null : v.id, tx);
    if (staff && !i.internal) await emailTo({ to: cur.requester_email, template: "ticket_reply", data: { name: cur.requester_name, number: cur.number, subject: cur.subject, snippet: body.slice(0, 280) }, url: ticketUrl(cur), dedupeKey: `tk-reply:${m}`, orgId: cur.org_id ?? undefined }, tx);
    return { id: m, rejected, ticket: cur };
  });
  if (!staff && out.ticket.assigned_to) await notifyUser(out.ticket.assigned_to, { category: "account", template: "staff_alert", data: { title: `Réponse sur ${out.ticket.number}`, body: body.slice(0, 200) }, url: `/admin/support/${ticketId}`, dedupeKey: `tk-rr:${out.id}`, inApp: { title: `Réponse sur ${out.ticket.number}`, body: body.slice(0, 120) } });
  if (staff && !i.internal && out.ticket.requester_user_id) await notifyUser(out.ticket.requester_user_id, { category: "account", template: "ticket_reply", data: { number: out.ticket.number, subject: out.ticket.subject, snippet: body.slice(0, 280) }, url: ticketUrl(out.ticket), dedupeKey: `tk-reply-inapp:${out.id}`, inApp: { title: `Réponse du support — ${out.ticket.number}`, body: body.slice(0, 120) } });
  return out;
}
/** Status changes keep the SLA clock honest: waiting on the requester pauses it; any other status resumes it (extending due times). */
async function changeStatus(tx: Tx, t: Ticket, to: Status, actorId: string | null, now: Date) {
  const waiting = ["waiting_customer", "waiting_merchant"].includes(to), wasWaiting = !!t.sla_paused_at;
  const sets = ["status=$2", "last_activity_at=now()"]; const p: unknown[] = [t.id, to];
  if (waiting && !wasWaiting) sets.push("sla_paused_at=now()");
  if (!waiting && wasWaiting) { p.push(Math.max(0, Math.round((now.getTime() - new Date(t.sla_paused_at!).getTime()) / 1000))); sets.push(`sla_paused_seconds=sla_paused_seconds+$${p.length}`, "sla_paused_at=null"); }
  if (to === "resolved") sets.push("resolved_at=now()"); else if (t.resolved_at && !["closed"].includes(to)) sets.push("resolved_at=null");
  if (to === "closed") sets.push("closed_at=now()"); if (to === "escalated") sets.push("escalated_at=coalesce(escalated_at,now())");
  await q(`update tickets set ${sets.join(",")} where id=$1`, p, tx); await ev(t.id, "status", `${t.status} → ${to}`, actorId, tx);
  if (to === "resolved") await emailTo({ to: t.requester_email, template: "ticket_resolved", data: { name: t.requester_name, number: t.number, subject: t.subject }, url: ticketUrl(t), dedupeKey: `tk-resolved:${t.id}:${Date.now()}`, orgId: t.org_id ?? undefined }, tx);
}

// ---------- staff operations ----------
type Actor = { id: string; role: string };
const need = (a: Actor, perm: "support:handle" | "support:manage") => { if (!can(a.role, perm)) throw new Error("Permission refusée"); };
export async function takeTicket(a: Actor, id: string) {
  need(a, "support:handle"); const r = await q<Ticket>("update tickets set assigned_to=$2, status=case when status='open' then 'assigned' else status end, last_activity_at=now() where id=$1 and (assigned_to is null) and status not in ('closed') returning *", [id, a.id]);
  if (!r.length) throw new Error("Ticket déjà pris en charge ou clos"); await ev(id, "assigned", `pris en charge`, a.id); await audit({ actorId: a.id, role: a.role, action: "ticket.taken", resource: "ticket", resourceId: id });
}
export async function assignTicket(a: Actor, id: string, userId: string | null) {
  need(a, "support:manage");
  if (userId) { const u = (await q<{ role: string; kind: string }>("select role,kind from users where id=$1", [userId]))[0]; if (!u || u.kind !== "staff" || !can(u.role, "support:handle")) throw new Error("Agent invalide"); }
  const r = await q("update tickets set assigned_to=$2, status=case when $2::uuid is not null and status='open' then 'assigned' else status end, last_activity_at=now() where id=$1 and status<>'closed' returning id", [id, userId]); if (!r.length) throw new Error("Ticket introuvable ou clos");
  await ev(id, "assigned", userId ? `assigné à ${userId.slice(0, 8)}` : "désassigné", a.id); await audit({ actorId: a.id, role: a.role, action: "ticket.assigned", resource: "ticket", resourceId: id });
  if (userId && userId !== a.id) await notifyUser(userId, { category: "account", template: "staff_alert", data: { title: "Ticket assigné", body: "Un ticket vous a été assigné." }, url: `/admin/support/${id}`, dedupeKey: `tk-assign:${id}:${userId}:${Date.now()}`, inApp: { title: "Ticket assigné" } });
}
export async function setStatus(a: Actor, id: string, to: Status) {
  need(a, "support:handle"); if (!(STATUSES as readonly string[]).includes(to)) throw new Error("Statut invalide");
  await withTx(async (tx) => { const t = (await q<Ticket>("select * from tickets where id=$1 for update", [id], tx))[0]; if (!t) throw new Error("Ticket introuvable"); if (t.status === to) return; if (t.status === "closed" && to !== "open") throw new Error("Un ticket clos ne peut être que rouvert"); await changeStatus(tx, t, to, a.id, new Date()); await audit({ actorId: a.id, role: a.role, action: "ticket.status", resource: "ticket", resourceId: id, meta: { to } }, tx); });
}
export async function setPriority(a: Actor, id: string, p: Priority) {
  need(a, "support:handle"); if (!PRIOS.includes(p)) throw new Error("Priorité invalide"); const r = await q("update tickets set priority=$2 where id=$1 and status<>'closed' returning id", [id, p]); if (!r.length) throw new Error("Ticket introuvable ou clos");
  await ev(id, "priority", p, a.id); await audit({ actorId: a.id, role: a.role, action: "ticket.priority", resource: "ticket", resourceId: id, meta: { p } });
}
export async function setDepartment(a: Actor, id: string, dept: string) {
  need(a, "support:handle"); if (!(DEPARTMENTS as readonly string[]).includes(dept)) throw new Error("Département invalide"); await q("update tickets set department=$2 where id=$1", [id, dept]); await ev(id, "department", dept, a.id);
}
export async function escalate(a: Actor, id: string, reason: string, auto = false) {
  if (!auto) need(a, "support:handle"); const why = text(reason, 5, 500, "Motif");
  const t = await withTx(async (tx) => {
    const cur = (await q<Ticket>("select * from tickets where id=$1 for update", [id], tx))[0]; if (!cur || ["resolved", "closed", "escalated"].includes(cur.status)) return null;
    const np = PRIOS[Math.min(PRIOS.length - 1, PRIOS.indexOf(cur.priority) + 1)]; await q("update tickets set priority=$2 where id=$1", [id, np], tx); await changeStatus(tx, cur, "escalated", auto ? null : a.id, new Date());
    await q("insert into ticket_messages(ticket_id,author_kind,author_name,body,internal) values($1,'system','Système',$2,true)", [id, `Escalade${auto ? " automatique (SLA)" : ""} : ${why}`], tx); await ev(id, "escalated", why, auto ? null : a.id, tx); return cur;
  });
  if (!t) throw new Error("Ticket non escaladable");
  await audit({ actorId: auto ? null : a.id, role: auto ? "system" : a.role, action: "ticket.escalated", resource: "ticket", resourceId: id });
  await notifyStaff("support:manage", { category: "account", template: "staff_alert", data: { title: `Escalade ${t.number}`, body: why }, url: `/admin/support/${id}`, dedupeKey: `tk-esc:${id}`, inApp: { title: `Ticket escaladé ${t.number}`, body: why } });
}
/** Requester closes their own ticket. */
export async function closeByRequester(v: Viewer, id: string) {
  const t = await loadTicket(id); if (!t || v.kind === "staff" || !(await canView(t, v))) throw new Error("Ticket introuvable"); if (t.status === "closed") return;
  await withTx(async (tx) => changeStatus(tx, t, "closed", v.kind === "token" ? null : v.id, new Date()));
}
export async function rate(v: Viewer, id: string, score: number, comment?: string) {
  const t = await loadTicket(id); if (!t || v.kind === "staff" || !(await canView(t, v))) throw new Error("Ticket introuvable");
  if (!["resolved", "closed"].includes(t.status)) throw new Error("Évaluation possible une fois la demande résolue"); if (!Number.isInteger(score) || score < 1 || score > 5) throw new Error("Note de 1 à 5");
  const r = await q("update tickets set csat_score=$2, csat_comment=$3, csat_at=now() where id=$1 and csat_score is null returning id", [id, score, comment?.trim().slice(0, 500) || null]); if (!r.length) throw new Error("Déjà évalué");
  await ev(id, "csat", String(score), v.kind === "token" ? null : v.id);
}

// ---------- canned responses ----------
export async function saveCanned(a: Actor, i: { id?: string; title: string; body: string; department?: string | null }) {
  need(a, "support:manage"); const title = text(i.title, 3, 80, "Titre"), body = text(i.body, 5, 3000, "Texte");
  if (i.id) { const r = await q("update canned_responses set title=$2, body=$3, department=$4 where id=$1 returning id", [i.id, title, body, i.department || null]); if (!r.length) throw new Error("Introuvable"); return i.id; }
  return (await q<{ id: string }>("insert into canned_responses(title,body,department,created_by) values($1,$2,$3,$4) returning id", [title, body, i.department || null, a.id]))[0].id;
}
export const toggleCanned = async (a: Actor, id: string) => { need(a, "support:manage"); await q("update canned_responses set active = not active where id=$1", [id]); };

// ---------- inbox / lists / stats ----------
export type Filter = { status?: string; priority?: string; dept?: string; assignee?: string; sla?: string; q?: string; me?: string };
export async function inbox(f: Filter, now = new Date()) {
  const where: string[] = []; const p: unknown[] = [];
  const add = (sql: string, v: unknown) => { p.push(v); where.push(sql.replace("?", `$${p.length}`)); };
  if (f.status === "active") where.push("status not in ('resolved','closed')"); else if (f.status && (STATUSES as readonly string[]).includes(f.status)) add("status=?", f.status);
  if (f.priority && PRIOS.includes(f.priority as Priority)) add("priority=?", f.priority); if (f.dept && (DEPARTMENTS as readonly string[]).includes(f.dept)) add("department=?", f.dept);
  if (f.assignee === "none") where.push("assigned_to is null and status not in ('resolved','closed')"); else if (f.assignee === "me" && f.me) add("assigned_to=?", f.me);
  if (f.q?.trim()) { const like = `%${f.q.trim().slice(0, 80).replace(/[%_\\]/g, "\\$&")}%`; p.push(like); const i = p.length; where.push(`(subject ilike $${i} or number ilike $${i} or requester_email ilike $${i} or exists (select 1 from ticket_messages m where m.ticket_id=tickets.id and m.body ilike $${i}))`); }
  const rows = await q<Ticket & { org: string | null }>(`select tickets.*, (select name from organizations o where o.id=tickets.org_id) org from tickets ${where.length ? "where " + where.join(" and ") : ""} order by case priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end, last_activity_at desc limit 200`, p);
  const pol = await slaPolicies(); const out = rows.map((r) => ({ ...r, sla: slaState(r, pol, now) }));
  return f.sla === "breached" ? out.filter((r) => r.sla.firstBreached || r.sla.resolutionBreached) : out;
}
export async function supportStats(now = new Date()) {
  const open = await q<Ticket>("select * from tickets where status not in ('resolved','closed')"); const pol = await slaPolicies();
  const sla = open.map((t) => slaState(t, pol, now)); const cs = (await q<{ a: string | null; n: string }>("select avg(csat_score) a, count(csat_score) n from tickets"))[0];
  return { open: open.length, unassigned: open.filter((t) => !t.assigned_to).length, escalated: open.filter((t) => t.status === "escalated").length, breached: sla.filter((s) => s.firstBreached || s.resolutionBreached).length, csatAvg: cs.a ? Number(cs.a) : null, csatCount: num(cs.n) };
}
export async function listForMerchant(u: { id: string; role: string; orgId: string }) {
  const all = can(u.role, "support:org");
  return q<Ticket>(`select * from tickets where org_id=$1 and requester_kind='merchant_user' ${all ? "" : "and requester_user_id=$2"} order by last_activity_at desc limit 100`, all ? [u.orgId] : [u.orgId, u.id]);
}
export const eventsFor = (id: string) => q<{ kind: string; detail: string | null; created_at: string }>("select kind,detail,created_at from ticket_events where ticket_id=$1 order by id desc", [id]);

/** Background pass: auto-escalate resolution breaches once, auto-close stale resolved tickets, remind requesters after 3 idle days. */
export async function runSupportJobs(now = new Date()) {
  const out = { escalated: 0, closed: 0, reminded: 0 }; const pol = await slaPolicies();
  const open = await q<Ticket>("select * from tickets where status not in ('resolved','closed','escalated','waiting_customer','waiting_merchant')");
  for (const t of open) { if (slaState(t, pol, now).resolutionBreached) { await escalate({ id: "00000000-0000-0000-0000-000000000000", role: "system" }, t.id, "Délai de résolution dépassé", true).then(() => out.escalated++).catch(() => undefined); } }
  const stale = await q<Ticket>("select * from tickets where status='resolved' and resolved_at < $1::timestamptz - make_interval(days=>$2)", [now.toISOString(), AUTO_CLOSE_DAYS]);
  for (const t of stale) { await withTx((tx) => changeStatus(tx, t, "closed", null, now)); out.closed++; }
  const idle = await q<Ticket>("select * from tickets where status in ('waiting_customer','waiting_merchant') and last_activity_at < $1::timestamptz - interval '3 days'", [now.toISOString()]);
  for (const t of idle) { const r = await emailTo({ to: t.requester_email, template: "ticket_reply", data: { name: t.requester_name, number: t.number, subject: t.subject, snippet: "Nous attendons votre retour pour poursuivre le traitement de votre demande." }, url: ticketUrl(t), dedupeKey: `tk-idle:${t.id}`, orgId: t.org_id ?? undefined }); if (r?.status === "queued") out.reminded++; }
  return out;
}
export { origin as _origin };
