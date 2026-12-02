import { q } from "./db";
export type PaymentDetailData = { id: string; org_id: string; org: string; amount_minor: string; currency: string; status: string; description: string | null; customer_email: string | null; fee_minor: string; fee_bps: number; refunded_minor: string; created_at: string; category: string | null; provider: string | null; provider_ref: string | null; card_brand: string | null; card_last4: string | null; card_exp_month: number | null; card_exp_year: number | null; card_fingerprint: string | null; billing_country: string | null; billing_postal: string | null; link_id: string | null; invoice_id: string | null };
/** Scope with `orgId` for merchants (a payment of another business is simply "not found"); staff pass null. */
export async function loadPaymentDetail(id: string, orgId: string | null) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const p = (await q<PaymentDetailData>("select p.id,p.org_id,o.name org,p.amount_minor,p.currency,p.status,p.description,p.customer_email,p.fee_minor,p.fee_bps,p.refunded_minor,p.created_at,p.category,p.provider,p.provider_ref,p.card_brand,p.card_last4,p.card_exp_month,p.card_exp_year,p.card_fingerprint,p.billing_country,p.billing_postal,p.link_id,p.invoice_id from payments p join organizations o on o.id=p.org_id where p.id=$1 and ($2::uuid is null or p.org_id=$2)", [id, orgId]))[0];
  if (!p) return null;
  const refunds = await q<{ id: string; amount_minor: string; reason: string | null; created_at: string }>("select id,amount_minor,reason,created_at from refunds where payment_id=$1 order by created_at", [id]);
  const order = (await q<{ id: string; status: string; protection_ends_at: string | null }>("select id,status,protection_ends_at from orders where payment_id=$1", [id]))[0] ?? null;
  const sameCard = !orgId && p.card_fingerprint ? Number((await q<{ n: string }>("select count(*) n from payments where card_fingerprint=$1 and id<>$2", [p.card_fingerprint, id]))[0].n) : null;
  return { p, refunds, order, sameCard };
}
