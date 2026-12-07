import { traced, annotate } from "./telemetry";
import { q, withTx, num, type Tx } from "./db";
import { ACCOUNTS, account, merchantPayable, post } from "./ledger";
import { audit } from "./audit";
import { emitEvent } from "./webhooks";
import { paymentObject } from "./serialize";
import { blindIndex } from "./crypto";
import { startWorkflow } from "./workflow";
import { PAYMENT_EXPIRY_HOURS } from "./workflow-defs";
import { digits, detectScheme, last4, validateCard, maskedLabel, type CardInput } from "./cardmeta";
import { evaluate } from "./risk";
import type { NetContext } from "./netsignals";
import { emailTo, notifyOrg } from "./notify";
import { fmtMoney } from "./mail-templates";

export const FEE_BPS = 150; // 1.50% sandbox default; snapshotted per payment (never retroactive)
export type PStatus = "requires_payment_method"|"processing"|"requires_authentication"|"succeeded"|"failed"|"cancelled"|"expired"|"partially_refunded"|"refunded";
const T: Record<PStatus, PStatus[]> = {
  requires_payment_method: ["processing", "cancelled", "expired"],
  processing: ["succeeded", "failed", "requires_authentication"],
  requires_authentication: ["succeeded", "failed", "cancelled"],
  failed: ["processing", "cancelled"],
  succeeded: ["partially_refunded", "refunded"],
  partially_refunded: ["partially_refunded", "refunded"],
  refunded: [], cancelled: [], expired: [],
};
const assertT = (from: PStatus, to: PStatus) => { if (!T[from]?.includes(to)) throw new Error(`Invalid transition ${from} -> ${to}`); };

/** Sandbox provider. Test numbers only; the number is used to pick an outcome and is never stored. */
export const SANDBOX_CARDS: Record<string, { outcome: "succeeded" | "failed" | "requires_authentication"; label: string }> = {
  "0000000000000001": { outcome: "succeeded", label: "Succès" },
  "0000000000000002": { outcome: "failed", label: "Refusé" },
  "0000000000000003": { outcome: "requires_authentication", label: "Authentification 3-D Secure" },
  // Luhn-valid sandbox numbers for the Stripe-style checkout (public test numbers; the CIB one is synthetic and only meaningful inside this sandbox)
  "4242424242424242": { outcome: "succeeded", label: "Visa — succès" },
  "4000000000000002": { outcome: "failed", label: "Visa — refusée" },
  "4000002500003155": { outcome: "requires_authentication", label: "Visa — 3-D Secure" },
  "5555555555554444": { outcome: "succeeded", label: "Mastercard — succès" },
  "6280000000000008": { outcome: "succeeded", label: "CIB — succès (sandbox)" },
};

export type Payment = { card_brand?: string | null; card_last4?: string | null; card_exp_month?: number | null; card_exp_year?: number | null; category?: string; link_id?: string | null; invoice_id?: string | null; id: string; org_id: string; amount_minor: string; currency: string; status: PStatus; description: string | null; customer_email: string | null; fee_bps: number; fee_minor: string; refunded_minor: string; created_at: string; provider: string };

export async function createPayment(orgId: string, i: { amount: number; description?: string; email?: string; idem?: string; category?: string; linkId?: string; invoiceId?: string; couponId?: string; externalRef?: string }, tx?: Tx) {
  if (!Number.isInteger(i.amount) || i.amount < 100 || i.amount > 1_000_000_000) throw new Error("Montant invalide");
  const fee = Math.floor((i.amount * FEE_BPS) / 10_000);
  const r = await q<{ id: string }>(
    `insert into payments(org_id,amount_minor,status,description,customer_email,fee_bps,fee_minor,idem_key,category,link_id,invoice_id,coupon_id,external_ref) values($1,$2,'requires_payment_method',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     on conflict (org_id, idem_key) do update set idem_key=excluded.idem_key returning id`,
    [orgId, i.amount, i.description ?? null, i.email ?? null, FEE_BPS, fee, i.idem ?? null, ((i.category && ['physical','electronics','digital','service'].includes(i.category)) ? i.category : 'physical'), i.linkId ?? null, i.invoiceId ?? null, i.couponId ?? null, i.externalRef ?? null], tx);
  if (!i.invoiceId) { const h = PAYMENT_EXPIRY_HOURS(); if (h > 0) await startWorkflow("payment_expiry", r[0].id, {}, { runAt: new Date(Date.now() + h * 3_600_000), orgId, tx, firstStep: "expire" }); } // durable timer: unpaid payments expire (invoice payments follow the invoice's own due date)
  return r[0].id;
}
/** Workflow step: marks an unpaid payment as expired (idempotent; a payment that was paid/cancelled/attempted meanwhile is left alone). */
export async function expirePayment(id: string) {
  return withTx(async (tx) => {
    const p = await lock(tx, id); if (p.status !== "requires_payment_method") return false;
    await setStatus(tx, p, "expired"); await audit({ action: "payment.expired", resource: "payment", resourceId: id }, tx); return true;
  });
}

async function lock(tx: Tx, id: string): Promise<Payment> {
  const r = await q<Payment>("select * from payments where id=$1 for update", [id], tx);
  if (!r[0]) throw new Error("Paiement introuvable"); return r[0];
}
async function setStatus(tx: Tx, p: Payment, to: PStatus) {
  assertT(p.status, to);
  await q("update payments set status=$2, updated_at=now() where id=$1", [p.id, to], tx); p.status = to;
}
/** Blocks confirmation when the originating link/invoice can no longer accept a payment (single-use, expiry, void). */
async function assertPayable(tx: Tx, p: Payment) {
  if (p.link_id) {
    const l = (await q<{ active: boolean; uses: number; max_uses: number | null; expires_at: string | null }>("select active,uses,max_uses,expires_at from payment_links where id=$1 for update", [p.link_id], tx))[0];
    if (!l || !l.active || (l.max_uses !== null && l.uses >= l.max_uses) || (l.expires_at && new Date(l.expires_at) < new Date())) throw new Error("Ce lien de paiement n’est plus valide");
  }
  if (p.invoice_id) {
    const i = (await q<{ status: string }>("select status from invoices where id=$1 for update", [p.invoice_id], tx))[0];
    if (!i || i.status !== "open") throw new Error("Cette facture n’est plus payable");
  }
}
async function capture(tx: Tx, p: Payment) {
  const clearing = await account(...ACCOUNTS.clearing, tx);
  const fees = await account(...ACCOUNTS.fees, tx);
  const mp = await merchantPayable(p.org_id, tx);
  const amt = num(p.amount_minor), fee = num(p.fee_minor);
  const cat = p.category ?? "physical";
  const pol = (await q<{ version: number; days: number }>("select version,days from protection_policies where category=$1 and active order by version desc limit 1", [cat], tx))[0] ?? { version: 0, days: 7 };
  await q("insert into orders(org_id,payment_id,category,policy_version,protection_days) values($1,$2,$3,$4,$5) on conflict (payment_id) do nothing", [p.org_id, p.id, cat, pol.version, pol.days], tx);
  const mer = (await q<{ name: string }>("select name from organizations where id=$1", [p.org_id], tx))[0]?.name ?? "";
  const tok = (await q<{ access_token: string }>("select access_token from orders where payment_id=$1", [p.id], tx))[0]?.access_token;
  if (p.customer_email) await emailTo(p.invoice_id ? { to: p.customer_email, template: "invoice_paid", data: { number: (await q<{ number: string }>("select number from invoices where id=$1", [p.invoice_id], tx))[0]?.number, merchant: mer, total: fmtMoney(p.amount_minor, "fr") }, dedupeKey: `paid:${p.id}`, orgId: p.org_id } : { to: p.customer_email, template: "payment_receipt", data: { method: maskedLabel(p.card_brand, p.card_last4), merchant: mer, total: fmtMoney(p.amount_minor, "fr"), description: p.description ?? "" }, url: tok ? `/track/${tok}` : undefined, dedupeKey: `receipt:${p.id}`, orgId: p.org_id }, tx);
  if (p.link_id) await q("update payment_links set uses=uses+1, active = case when not reusable or (max_uses is not null and uses+1 >= max_uses) then false else active end where id=$1", [p.link_id], tx);
  if (p.invoice_id) {
    await q("update invoices set status='paid', paid_at=now(), payment_id=$2 where id=$1 and status='open'", [p.invoice_id, p.id], tx);
    await q("update subscriptions s set status='active', current_period_start=i.period_start, current_period_end=i.period_end from invoices i where i.id=$1 and i.subscription_id=s.id and s.status<>'canceled'", [p.invoice_id], tx);
    await q("insert into invoice_events(invoice_id,kind,body) values($1,'paid','Paiement reçu')", [p.invoice_id], tx);
    await emitEvent(p.org_id, "invoice.paid", { id: p.invoice_id, payment_id: p.id, amount: Number(p.amount_minor) }, tx);
    await notifyOrg(p.org_id, { category: "billing", template: "invoice_paid", data: { number: (await q<{ number: string }>("select number from invoices where id=$1", [p.invoice_id], tx))[0]?.number, merchant: mer, total: fmtMoney(p.amount_minor, "fr") }, url: `/dashboard/invoices/${p.invoice_id}`, dedupeKey: `org-paid:${p.id}`, inApp: { title: "Facture payée", body: fmtMoney(p.amount_minor, "fr") } }, tx);
  }
  await post(`pay:${p.id}`, "Sandbox payment captured", [{ account: clearing, debit: amt }, { account: mp, credit: amt - fee }, { account: fees, credit: fee }], tx);
}

/** Confirm with a sandbox test number. Server-authoritative; browser redirects are never trusted. */
export type CheckoutCard = CardInput & { email?: string; country?: string; postal?: string };
type Resolved = { outcome: "succeeded" | "failed" | "requires_authentication"; brand: string; last4: string; expMonth: number | null; expYear: number | null; fp: string; email?: string; country?: string; postal?: string; userId?: string | null; net?: NetContext };
/** `input` is either a bare test number (legacy API/tests) or the full checkout card. Only brand/last4/expiry/fingerprint are persisted: never the number, CVC or name. */
export async function confirmPayment(id: string, input: string | CheckoutCard, opts: { userId?: string; net?: NetContext } = {}) {
  const key = digits(typeof input === "string" ? input : input.pan);
  const card = SANDBOX_CARDS[key];
  const meta = typeof input === "string" ? { brand: detectScheme(key) ?? "unknown", expMonth: null as number | null, expYear: null as number | null } : { brand: validateCard(input).brand as string, expMonth: input.expMonth, expYear: input.expYear < 100 ? 2000 + input.expYear : input.expYear };
  if (!card) throw new Error("Sandbox : utilisez un numéro de test (aucune vraie carte n’est acceptée)");
  const extra = typeof input === "string" ? null : input;
  return settle(id, { outcome: card.outcome, brand: meta.brand, last4: last4(key), expMonth: meta.expMonth, expYear: meta.expYear, fp: blindIndex("card", key).slice(0, 32), email: extra?.email, country: extra?.country, postal: extra?.postal, userId: opts.userId, net: opts.net });
}
/** Charge a customer's saved payment method (vault token). The caller must have authorised the customer; this re-checks ownership and that the method is active. No card number exists anywhere in this path. */
export async function confirmSaved(id: string, userId: string, methodId: string, net?: NetContext) {
  const m = (await q<{ id: string; user_id: string; brand: string; last4: string; exp_month: number; exp_year: number; fingerprint: string; sandbox_outcome: Resolved["outcome"] }>("select id,user_id,brand,last4,exp_month,exp_year,fingerprint,sandbox_outcome from payment_methods where id=$1 and user_id=$2 and deleted_at is null", [methodId, userId]))[0];
  if (!m) throw new Error("Moyen de paiement introuvable");
  const now = new Date(); if (m.exp_year < now.getUTCFullYear() || (m.exp_year === now.getUTCFullYear() && m.exp_month < now.getUTCMonth() + 1)) throw new Error("Carte expirée");
  const r = await settle(id, { outcome: m.sandbox_outcome, brand: m.brand, last4: m.last4, expMonth: m.exp_month, expYear: m.exp_year, fp: m.fingerprint, userId, net });
  await audit({ actorId: userId, action: "payment_method.used", resource: "payment_method", resourceId: m.id, meta: { payment: id } }); return r;
}
async function _settle(id: string, r: Resolved) {
  const status = await withTx(async (tx) => {
    const p = await lock(tx, id);
    if (p.status === "expired") throw new Error("Ce paiement a expiré");
    if (["requires_payment_method", "failed"].includes(p.status)) {
      const email = r.email?.trim().toLowerCase();
      await q("update payments set card_brand=$2, card_last4=$3, card_exp_month=$4, card_exp_year=$5, card_fingerprint=$6, billing_country=coalesce($7,billing_country), billing_postal=coalesce($8,billing_postal), customer_email=coalesce(customer_email,$9), customer_user_id=coalesce($10::uuid,customer_user_id) where id=$1",
        [id, r.brand, r.last4, r.expMonth, r.expYear, r.fp, /^[A-Za-z]{2}$/.test(r.country ?? "") ? r.country!.toUpperCase() : null, r.postal?.trim().slice(0, 12) || null, email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null, r.userId ?? null], tx);
      Object.assign(p, { card_brand: r.brand, card_last4: r.last4, card_exp_month: r.expMonth, card_exp_year: r.expYear, customer_email: p.customer_email ?? (email || null) });
    }
    let attempt: string | undefined; // recorded before scoring so the current try counts
    const attemptOutcome = async (o: string) => { if (attempt) await q("update checkout_attempts set outcome=$2 where id=$1", [attempt, o], tx); };
    if (["requires_payment_method", "failed"].includes(p.status)) {
      await assertPayable(tx, p);
      if (r.net) attempt = (await q<{ id: string }>("insert into checkout_attempts(payment_id,org_id,ip_hash,ipnet_hash,device_hash,card_fp,ip_country) values($1,$2,$3,$4,$5,$6,$7) returning id", [p.id, p.org_id, r.net.ipHash, r.net.netHash, r.net.deviceHash, r.fp, r.net.ipCountry], tx))[0].id;
      const rd = await evaluate({ type: "payment", id: p.id, orgId: p.org_id, amount: num(p.amount_minor), email: p.customer_email, net: r.net, billingCountry: /^[A-Za-z]{2}$/.test(r.country ?? "") ? r.country!.toUpperCase() : null }, tx);
      if (rd.decision === "block") { // explicit, human-curated control only (block list / temporary pause): fail safely, never reach the provider
        await setStatus(tx, p, "processing"); await setStatus(tx, p, "failed"); await attemptOutcome("blocked");
        await emitEvent(p.org_id, "payment.failed", paymentObject(p), tx);
        await audit({ action: "risk.payment_blocked", resource: "payment", resourceId: id, meta: { event: rd.eventId } }, tx);
        return p.status;
      }
    }
    await setStatus(tx, p, "processing");
    await q("update payments set provider_ref=$2 where id=$1", [id, `sbx_${id.slice(0, 8)}`], tx);
    await setStatus(tx, p, r.outcome); await attemptOutcome(r.outcome);
    if (r.outcome === "succeeded") await capture(tx, p);
    await emitEvent(p.org_id, `payment.${r.outcome}` as "payment.succeeded", paymentObject(p), tx);
    await audit({ action: `payment.${r.outcome}`, resource: "payment", resourceId: id }, tx);
    return p.status;
  });
  annotate({ "payment.id": id, "payment.status": status, "payment.brand": r.brand }); // on the payment.settle span (outside the transaction span)
  return status;
}
export async function completeAuth(id: string, approve: boolean) {
  return withTx(async (tx) => {
    const p = await lock(tx, id);
    await setStatus(tx, p, approve ? "succeeded" : "failed");
    await q("update checkout_attempts set outcome=$2 where payment_id=$1 and outcome='requires_authentication'", [id, p.status], tx);
    if (approve) await capture(tx, p);
    await emitEvent(p.org_id, approve ? "payment.succeeded" : "payment.failed", paymentObject(p), tx);
    await audit({ action: approve ? "payment.succeeded" : "payment.failed", resource: "payment", resourceId: id, meta: { via: "3ds-sandbox" } }, tx);
    return p.status;
  });
}

async function _refundPayment(actor: { id: string; role: string; org_id: string | null }, paymentId: string, amount: number, reason: string, idem: string) {
  if (!Number.isInteger(amount) || amount <= 0) throw new Error("Montant invalide");
  return withTx(async (tx) => {
    const p = await lock(tx, paymentId);
    if (actor.org_id && p.org_id !== actor.org_id) throw new Error("Accès refusé");
    const dup = await q("select 1 from refunds where idem_key=$1", [idem], tx);
    if (dup.length) return p.status; // idempotent replay
    const st = await q("select 1 from settlements s join orders o on o.id=s.order_id where o.payment_id=$1 and s.status='confirmed'", [p.id], tx);
    if (st.length) throw new Error("Déjà réglé au marchand — un chargeback est requis");
    const total = num(p.amount_minor), done = num(p.refunded_minor);
    if (!["succeeded", "partially_refunded"].includes(p.status)) throw new Error("Paiement non remboursable");
    if (amount > total - done) throw new Error("Le remboursement dépasse le montant remboursable");
    const feeBack = Math.floor((num(p.fee_minor) * amount) / total);
    const clearing = await account(...ACCOUNTS.clearing, tx), fees = await account(...ACCOUNTS.fees, tx), mp = await merchantPayable(p.org_id, tx);
    const rid = (await q<{ id: string }>("insert into refunds(payment_id,amount_minor,reason,idem_key,created_by) values($1,$2,$3,$4,$5) returning id", [p.id, amount, reason, idem, actor.id], tx))[0].id;
    await post(`refund:${rid}`, "Refund", [{ account: mp, debit: amount - feeBack }, { account: fees, debit: feeBack }, { account: clearing, credit: amount }], tx);
    await q("update payments set refunded_minor=refunded_minor+$2 where id=$1", [p.id, amount], tx);
    p.refunded_minor = String(done + amount);
    await setStatus(tx, p, done + amount === total ? "refunded" : "partially_refunded");
    if (p.customer_email) await emailTo({ to: p.customer_email, template: "refund_confirmation", data: { merchant: (await q<{ name: string }>("select name from organizations where id=$1", [p.org_id], tx))[0]?.name ?? "", total: fmtMoney(amount, "fr") }, dedupeKey: `refund:${rid}`, orgId: p.org_id }, tx);
    await emitEvent(p.org_id, "refund.created", { id: rid, payment_id: p.id, amount, currency: p.currency, payment: paymentObject(p) }, tx);
    await audit({ actorId: actor.id, role: actor.role, action: "refund.created", resource: "payment", resourceId: p.id, meta: { amount, reason } }, tx);
    return p.status;
  });
}
const settle = traced("payment.settle", _settle);
export const refundPayment = traced("payment.refund", _refundPayment);
