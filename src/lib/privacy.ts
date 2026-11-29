import { q } from "./db";
import { audit } from "./audit";

type Actor = { id: string; role: string };
/** Financial-record retention (years). Placeholder default: must be validated by counsel against Algerian law. */
export const RETENTION_YEARS = Number(process.env.RETENTION_YEARS ?? 10);
const mail = (e: string) => { const v = e.trim().toLowerCase(); if (!/^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/.test(v)) throw new Error("Email invalide"); return v; };

export async function createRequest(actor: Actor, type: "access" | "correction" | "erasure", email: string, notes?: string) {
  const id = (await q<{ id: string }>("insert into data_requests(type,subject_email,notes) values($1,$2,$3) returning id", [type, mail(email), notes?.slice(0, 1000) ?? null]))[0].id;
  await audit({ actorId: actor.id, role: actor.role, action: "privacy.request_created", resource: "data_request", resourceId: id, meta: { type } }); return id;
}
/** Everything held about an email across tenants (access request). Card data is never stored, so none appears here. */
export async function exportSubjectData(actor: Actor, email: string) {
  const e = mail(email);
  const payments = await q("select p.id,o.name merchant,p.amount_minor,p.currency,p.status,p.description,p.created_at from payments p join organizations o on o.id=p.org_id where lower(p.customer_email)=$1 order by p.created_at", [e]);
  const invoices = await q("select i.number,o.name merchant,i.customer_name,i.total_minor,i.status,i.issued_at from invoices i join organizations o on o.id=i.org_id where lower(i.customer_email)=$1 order by i.created_at", [e]);
  const orders = await q("select o.id,g.name merchant,o.status,o.delivered_at from orders o join payments p on p.id=o.payment_id join organizations g on g.id=o.org_id where lower(p.customer_email)=$1", [e]);
  const subs = await q("select s.id,s.status,s.current_period_end from subscriptions s where lower(s.customer_email)=$1", [e]);
  await audit({ actorId: actor.id, role: actor.role, action: "privacy.export", resource: "subject", resourceId: "email:***", meta: { payments: payments.length, invoices: invoices.length } });
  return { subject: e, generated_at: new Date().toISOString(), payments, invoices, orders, subscriptions: subs };
}
/** Erasure is refused for data we must keep: records inside the retention window, or under legal hold. */
export async function erasureCheck(email: string) {
  const e = mail(email); const reasons: string[] = [];
  const kept = Number((await q<{ n: string }>("select (select count(*) from payments where lower(customer_email)=$1 and created_at > now() - make_interval(years=>$2)) + (select count(*) from invoices where lower(customer_email)=$1 and created_at > now() - make_interval(years=>$2)) n", [e, RETENTION_YEARS]))[0].n);
  if (kept) reasons.push(`${kept} enregistrement(s) financier(s) soumis à l’obligation de conservation (${RETENTION_YEARS} ans, à valider juridiquement)`);
  if ((await q("select 1 from legal_holds where subject_kind='email' and lower(subject_value)=$1 and released_at is null", [e])).length) reasons.push("suspension légale (legal hold) active");
  const orgs = await q("select 1 from legal_holds h join payments p on lower(p.customer_email)=$1 and p.org_id::text=h.subject_value where h.subject_kind='org' and h.released_at is null limit 1", [e]);
  if (orgs.length) reasons.push("suspension légale sur un marchand lié");
  return { allowed: reasons.length === 0, reasons };
}
export async function completeRequest(actor: Actor, id: string, outcome: "completed" | "rejected", note: string) {
  if (note.trim().length < 5) throw new Error("Justification requise");
  const r = (await q<{ type: string; subject_email: string; status: string }>("select type,subject_email,status from data_requests where id=$1", [id]))[0];
  if (!r || ["completed", "rejected"].includes(r.status)) throw new Error("Demande introuvable ou déjà clôturée");
  if (outcome === "completed" && r.type === "erasure") { const c = await erasureCheck(r.subject_email); if (!c.allowed) throw new Error(`Effacement impossible : ${c.reasons.join(" ; ")}. Rejetez avec justification.`); }
  await q("update data_requests set status=$2, outcome=$3, handled_by=$4, completed_at=now() where id=$1", [id, outcome, note.trim(), actor.id]);
  await audit({ actorId: actor.id, role: actor.role, action: `privacy.request_${outcome}`, resource: "data_request", resourceId: id });
}
export async function addLegalHold(actor: Actor, kind: "org" | "email", value: string, reason: string) {
  const v = kind === "email" ? mail(value) : value.trim(); if (kind === "org" && !/^[0-9a-f-]{36}$/.test(v)) throw new Error("Identifiant invalide"); if (reason.trim().length < 5) throw new Error("Motif requis");
  await q("insert into legal_holds(subject_kind,subject_value,reason,created_by) values($1,$2,$3,$4)", [kind, v, reason.trim(), actor.id]);
  await audit({ actorId: actor.id, role: actor.role, action: "privacy.legal_hold_added", resource: "legal_hold", resourceId: kind });
}
export async function releaseLegalHold(actor: Actor, id: string) {
  const r = await q("update legal_holds set released_at=now() where id=$1 and released_at is null returning id", [id]); if (!r.length) throw new Error("Introuvable");
  await audit({ actorId: actor.id, role: actor.role, action: "privacy.legal_hold_released", resource: "legal_hold", resourceId: id });
}
