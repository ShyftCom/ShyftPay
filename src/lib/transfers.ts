import { bg } from "./telemetry";
import { q, withTx, num, type Tx } from "./db";
import { audit } from "./audit";
import { accountNumber, limitsFor, needProvider } from "./banking";
import { ProviderRejected, ProviderTimeout } from "./banking-provider";
import { evaluate, settlementHeld } from "./risk";
import { emitEvent } from "./webhooks";
import { notifyOrg } from "./notify";
import { fmtMoney } from "./mail-templates";
import { buildPdf, pdfMoney } from "./pdf";

type Actor = { id: string; role: string };
export const PURPOSES = ["supplier_payment", "salary", "tax", "refund", "own_account", "other"] as const;
export type TStatus = "pending_approval" | "approved" | "scheduled" | "held" | "submitting" | "processing" | "completed" | "failed" | "cancelled" | "pending_reconciliation";
export type Transfer = { id: string; org_id: string; account_id: string; beneficiary_id: string; amount_minor: string; purpose: string; reference: string; status: TStatus; scheduled_for: string | null; created_by: string; approved_by: string | null; provider_ref: string | null; attempts: number; failure_reason: string | null; note: string | null; idem_key: string | null };
/** Indicative fee estimate (0.40%, min 50 DZD). Real fees come from the partner; this is shown as an estimate only. */
export const estimateFee = (amount: number) => Math.max(5000, Math.floor((amount * 40) / 10_000));
const TERMINAL: TStatus[] = ["completed", "failed", "cancelled"];
const ACTIVE_FOR_LIMIT = ["pending_approval", "approved", "scheduled", "held", "submitting", "processing", "completed", "pending_reconciliation"];

async function names(id: string, tx?: Tx) { return (await q<{ bname: string; org: string }>("select b.name bname,o.name org from transfers t join beneficiaries b on b.id=t.beneficiary_id join organizations o on o.id=t.org_id where t.id=$1", [id], tx))[0]; }
async function notifyStatus(t: Transfer, status: string, note = "", tx?: Tx) {
  const n = await names(t.id, tx); const amt = fmtMoney(t.amount_minor, "fr");
  await notifyOrg(t.org_id, { category: "billing", template: "transfer_status", data: { status, amount: amt, beneficiary: n?.bname ?? "", note }, url: `/dashboard/transfers`, dedupeKey: `tr:${t.id}:${status}`, inApp: { title: `Virement ${status}`, body: amt } }, tx);
}

export async function createTransfer(orgId: string, a: Actor, i: { accountId: string; beneficiaryId: string; amountMinor: number; purpose: string; reference: string; scheduledFor?: Date | null; subAccountId?: string | null; idemKey: string }) {
  if (!/^[\w\-:.]{8,64}$/.test(i.idemKey)) throw new Error("Clé d’idempotence invalide");
  if (!Number.isInteger(i.amountMinor) || i.amountMinor < 100) throw new Error("Montant invalide");
  if (!(PURPOSES as readonly string[]).includes(i.purpose)) throw new Error("Motif invalide");
  const ref = i.reference.trim(); if (!/^[A-Za-z0-9 .,'\-/]{3,35}$/.test(ref)) throw new Error("Référence : 3 à 35 caractères (lettres, chiffres, espaces, . , ' - /)");
  if (i.scheduledFor && (i.scheduledFor.getTime() < Date.now() + 60_000 || i.scheduledFor.getTime() > Date.now() + 90 * 864e5)) throw new Error("Date planifiée : entre 1 minute et 90 jours");
  return withTx(async (tx) => {
    const dup = (await q<{ id: string }>("select id from transfers where org_id=$1 and idem_key=$2", [orgId, i.idemKey], tx))[0]; if (dup) return dup.id; // idempotent replay
    const acc = (await q<{ status: string }>("select status from bank_accounts where id=$1 and org_id=$2", [i.accountId, orgId], tx))[0]; if (!acc || acc.status !== "verified") throw new Error("Compte source non vérifié");
    const b = (await q<{ status: string }>("select status from beneficiaries where id=$1 and org_id=$2", [i.beneficiaryId, orgId], tx))[0]; if (!b || b.status !== "verified") throw new Error("Bénéficiaire non vérifié (approbation par un autre membre requise)");
    if (i.subAccountId && !(await q("select 1 from sub_accounts where id=$1 and org_id=$2", [i.subAccountId, orgId], tx)).length) throw new Error("Sous-compte introuvable");
    const lim = await limitsFor(orgId, tx); if (i.amountMinor > lim.perTransfer) throw new Error(`Montant supérieur au plafond par virement (${fmtMoney(lim.perTransfer, "fr")})`);
    const day = num((await q<{ s: string }>("select coalesce(sum(amount_minor),0) s from transfers where org_id=$1 and status = any($2) and created_at > now() - interval '24 hours'", [orgId, ACTIVE_FOR_LIMIT], tx))[0].s);
    if (day + i.amountMinor > lim.daily) throw new Error(`Plafond journalier dépassé (${fmtMoney(lim.daily, "fr")} / 24 h)`);
    const id = (await q<{ id: string }>("insert into transfers(org_id,account_id,beneficiary_id,amount_minor,purpose,reference,scheduled_for,fee_estimate_minor,sub_account_id,created_by,idem_key) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id", [orgId, i.accountId, i.beneficiaryId, i.amountMinor, i.purpose, ref, i.scheduledFor?.toISOString() ?? null, estimateFee(i.amountMinor), i.subAccountId ?? null, a.id, i.idemKey], tx))[0].id;
    await audit({ actorId: a.id, role: a.role, action: "transfer.created", resource: "transfer", resourceId: id, meta: { amount: i.amountMinor } }, tx);
    const n = await names(id, tx);
    await notifyOrg(orgId, { category: "billing", template: "transfer_approval", data: { maker: "Un membre", amount: fmtMoney(i.amountMinor, "fr"), beneficiary: n?.bname ?? "" }, url: "/dashboard/transfers", dedupeKey: `tr-appr:${id}`, inApp: { title: "Virement à approuver", body: fmtMoney(i.amountMinor, "fr") } }, tx);
    return id;
  });
}
/** Maker-checker: the creator can never approve (also enforced by a DB trigger). Compare-and-set prevents double approval. */
export async function approveTransfer(orgId: string, a: Actor, id: string) {
  const t = await withTx(async (tx) => {
    const r = (await q<Transfer>("select * from transfers where id=$1 and org_id=$2 for update", [id, orgId], tx))[0]; if (!r) throw new Error("Virement introuvable");
    if (r.created_by === a.id) throw new Error("Séparation des tâches : un autre membre doit approuver ce virement");
    if (r.status !== "pending_approval") throw new Error("Ce virement n’est plus en attente d’approbation");
    const bs = (await q<{ status: string }>("select b.status from beneficiaries b where b.id=$1", [r.beneficiary_id], tx))[0]; if (bs.status !== "verified") throw new Error("Bénéficiaire modifié ou désactivé : nouvelle vérification requise");
    const next: TStatus = r.scheduled_for && new Date(r.scheduled_for) > new Date() ? "scheduled" : "approved";
    await q("update transfers set status=$2, approved_by=$3, approved_at=now() where id=$1 and status='pending_approval'", [id, next, a.id], tx);
    await audit({ actorId: a.id, role: a.role, action: "transfer.approved", resource: "transfer", resourceId: id, meta: { next } }, tx); return { ...r, status: next };
  });
  if (t.status === "approved") return submitTransfer(orgId, id); // report the real outcome (completed / processing / held / pending_reconciliation / failed)
  return t.status;
}
export async function cancelTransfer(orgId: string, a: Actor, id: string) {
  const r = await q("update transfers set status='cancelled' where id=$1 and org_id=$2 and status in ('pending_approval','approved','scheduled','held') returning id", [id, orgId]);
  if (!r.length) throw new Error("Annulation impossible : le virement est déjà transmis au partenaire ou clos");
  await audit({ actorId: a.id, role: a.role, action: "transfer.cancelled", resource: "transfer", resourceId: id });
}

/** Sends one approved transfer. Never retried blindly: a timeout parks it as pending_reconciliation and the partner's authoritative status decides. */
export async function submitTransfer(orgId: string, id: string): Promise<TStatus> {
  const claimed = await withTx(async (tx) => {
    const t = (await q<Transfer>("select * from transfers where id=$1 and org_id=$2 for update", [id, orgId], tx))[0]; if (!t) throw new Error("Virement introuvable");
    if (!["approved", "held"].includes(t.status)) return null;
    if (await settlementHeld(orgId, { transferId: id }, tx)) { await q("update transfers set status='held', note='Vérifications complémentaires en cours' where id=$1", [id], tx); return null; }
    if (t.status === "approved") { const rd = await evaluate({ type: "transfer", id, orgId, amount: num(t.amount_minor) }, tx); if (rd.decision === "review") { await q("update transfers set status='held', note='Vérifications complémentaires en cours' where id=$1", [id], tx); await audit({ action: "transfer.held_for_review", resource: "transfer", resourceId: id }, tx); return null; } }
    await q("update transfers set status='submitting', attempts=attempts+1, note=null where id=$1", [id], tx);
    const acc = (await q<{ provider_ref: string }>("select provider_ref from bank_accounts where id=$1", [t.account_id], tx))[0]; const ben = (await q<{ number_enc: string }>("select number_enc from beneficiaries where id=$1", [t.beneficiary_id], tx))[0];
    return { t, fromRef: acc.provider_ref, to: accountNumber(ben.number_enc) };
  });
  if (!claimed) return (await q<{ status: TStatus }>("select status from transfers where id=$1", [id]))[0].status;
  const { t, fromRef, to } = claimed;
  let outcome: { status: TStatus; ref?: string; reason?: string };
  try { const r = await needProvider().submitTransfer({ idemKey: `shyft-${id}`, fromRef, toAccountNumber: to, amountMinor: num(t.amount_minor), reference: t.reference }); outcome = { status: r.status, ref: r.providerRef }; }
  catch (e) { outcome = e instanceof ProviderRejected ? { status: "failed", reason: e.reason } : e instanceof ProviderTimeout ? { status: "pending_reconciliation" } : { status: "pending_reconciliation" }; } // any ambiguity => reconcile, never "failed" without evidence
  return applyOutcome(orgId, id, outcome);
}
async function applyOutcome(orgId: string, id: string, o: { status: TStatus; ref?: string; reason?: string }): Promise<TStatus> {
  const t = (await q<Transfer>("update transfers set status=$2, provider_ref=coalesce($3,provider_ref), failure_reason=$4, completed_at = case when $2 in ('completed','failed') then now() end where id=$1 and status in ('submitting','processing','pending_reconciliation') returning *", [id, o.status, o.ref ?? null, o.reason ?? null]))[0];
  if (!t) return (await q<{ status: TStatus }>("select status from transfers where id=$1", [id]))[0].status;
  await audit({ action: `transfer.${o.status}`, resource: "transfer", resourceId: id, meta: { reason: o.reason } });
  if (o.status === "completed" || o.status === "failed") { await emitEvent(orgId, o.status === "completed" ? "transfer.completed" : "transfer.failed", { id, amount: num(t.amount_minor), reason: o.reason ?? null }); await notifyStatus(t, o.status === "completed" ? "exécuté" : "échoué", o.reason ? `Motif : ${o.reason}` : ""); }
  if (o.status === "pending_reconciliation") await notifyStatus(t, "en cours de rapprochement", "Statut incertain : vérification auprès du partenaire en cours, aucun renvoi automatique.");
  return o.status;
}
/** Asks the partner for the authoritative status. "not_found" proves it never arrived, so one safe resubmission (same idempotency key) is allowed. */
export async function reconcileTransfer(orgId: string, id: string): Promise<TStatus> {
  const t = (await q<Transfer>("select * from transfers where id=$1 and org_id=$2", [id, orgId]))[0]; if (!t) throw new Error("Virement introuvable");
  if (!["pending_reconciliation", "processing", "submitting"].includes(t.status)) return t.status;
  let r; try { r = await needProvider().getTransfer(`shyft-${id}`); } catch { return t.status; } // partner unreachable: stay as is
  if (r.status === "completed") return applyOutcome(orgId, id, { status: "completed", ref: r.providerRef });
  if (r.status === "failed") return applyOutcome(orgId, id, { status: "failed", ref: r.providerRef, reason: r.reason ?? "rejected_by_partner" });
  if (r.status === "processing") return applyOutcome(orgId, id, { status: "processing", ref: r.providerRef });
  if (t.status === "pending_reconciliation" && t.attempts < 3) { await q("update transfers set status='approved', note='Non reçu par le partenaire : renvoi sécurisé' where id=$1 and status='pending_reconciliation'", [id]); return submitTransfer(orgId, id); }
  return t.status;
}
export async function recoverTransfer(orgId: string, a: Actor, id: string, idemKey: string) {
  const t = (await q<Transfer>("select * from transfers where id=$1 and org_id=$2", [id, orgId]))[0]; if (!t || t.status !== "failed") throw new Error("Seul un virement échoué peut être relancé");
  return createTransfer(orgId, a, { accountId: t.account_id, beneficiaryId: t.beneficiary_id, amountMinor: num(t.amount_minor), purpose: t.purpose, reference: t.reference, idemKey }); // a NEW instruction: needs fresh approval, no automatic replay
}
/** Background pass: release due scheduled transfers, poll processing ones, reconcile ambiguous ones. */
export async function runTransferJobs() {
  const out = { released: 0, polled: 0 };
  const due = await q<{ id: string; org_id: string }>("update transfers set status='approved' where status='scheduled' and scheduled_for <= now() returning id,org_id");
  for (const d of due) { await submitTransfer(d.org_id, d.id).catch(() => undefined); out.released++; }
  const open = await q<{ id: string; org_id: string }>("select id,org_id from transfers where (status in ('processing','pending_reconciliation') and updated_at < now() - interval '10 seconds') or (status='submitting' and updated_at < now() - interval '2 minutes')");
  for (const o of open) { await reconcileTransfer(o.org_id, o.id).catch(() => undefined); out.polled++; }
  const held = await q<{ id: string; org_id: string }>("select t.id,t.org_id from transfers t where t.status='held' and not exists (select 1 from risk_cases c where c.subject_type='transfer' and c.subject_id=t.id::text and c.status in ('open','in_review','escalated'))");
  for (const h of held) { await submitTransfer(h.org_id, h.id).catch(() => undefined); }
  return out;
}
const g = globalThis as unknown as { __bankTimer?: NodeJS.Timeout };
export function startBankingLoop() { if (g.__bankTimer || process.env.PG_PATH) return; let busy = false; g.__bankTimer = setInterval(bg(async () => { if (busy) return; busy = true; try { await runTransferJobs(); } catch { /* next */ } finally { busy = false; } }), 5000); g.__bankTimer.unref?.(); }

export async function receiptPdf(orgId: string, id: string) {
  const r = (await q<{ amount_minor: string; reference: string; purpose: string; status: string; completed_at: string | null; created_at: string; fee_estimate_minor: string; provider_ref: string | null; org: string; bname: string; blast: string; alast: string; inst: string }>(
    "select t.amount_minor,t.reference,t.purpose,t.status,t.completed_at,t.created_at,t.fee_estimate_minor,t.provider_ref,o.name org,b.name bname,b.last4 blast,a.last4 alast,b.institution_code inst from transfers t join organizations o on o.id=t.org_id join beneficiaries b on b.id=t.beneficiary_id join bank_accounts a on a.id=t.account_id where t.id=$1 and t.org_id=$2", [id, orgId]))[0]; if (!r) return null;
  const L = (y: number, k: string, v: string, b = false) => [{ x: 50, y, text: k, size: 10 }, { x: 545, y, text: v, size: 10, bold: b, align: "r" as const }];
  return buildPdf([[{ x: 50, y: 800, text: r.org, size: 16, bold: true }, { x: 545, y: 800, text: "RECU DE VIREMENT", size: 14, bold: true, align: "r" }, { x: 545, y: 784, text: `Ref. ${id.slice(0, 8).toUpperCase()}`, size: 9, align: "r" },
    ...L(740, "Statut", r.status), ...L(722, "Montant", pdfMoney(r.amount_minor), true), ...L(704, "Frais estimes", pdfMoney(r.fee_estimate_minor)), ...L(686, "Beneficiaire", `${r.bname} (${r.inst} ...${r.blast})`), ...L(668, "Compte source", `...${r.alast}`), ...L(650, "Reference", r.reference), ...L(632, "Motif", r.purpose),
    ...L(614, "Cree le", new Date(r.created_at).toISOString().slice(0, 16).replace("T", " ")), ...L(596, "Execute le", r.completed_at ? new Date(r.completed_at).toISOString().slice(0, 16).replace("T", " ") : "-"), ...L(578, "Ref. partenaire", r.provider_ref ?? "-"),
    { x: 50, y: 40, text: "DOCUMENT SANDBOX - aucun fonds reel n'a ete deplace. Recu non opposable.", size: 8 }]]);
}
void TERMINAL;
