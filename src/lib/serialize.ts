export type PRow = { id: string; amount_minor: string | number; currency: string; status: string; description: string | null; customer_email?: string | null; fee_minor?: string | number; refunded_minor: string | number; created_at?: string | Date; category?: string; external_ref?: string | null; card_brand?: string | null; card_last4?: string | null; card_exp_month?: number | null; card_exp_year?: number | null };
/** Public representation of a payment: integer minor units, no internal columns. */
export function paymentObject(p: PRow, origin?: string) {
  return {
    id: p.id, object: "payment", amount: Number(p.amount_minor), currency: p.currency, status: p.status, description: p.description,
    customer_email: p.customer_email ?? null, amount_refunded: Number(p.refunded_minor), fee: p.fee_minor === undefined ? undefined : Number(p.fee_minor),
    created: p.created_at ? new Date(p.created_at).toISOString() : undefined, livemode: false,
    external_ref: p.external_ref ?? null,
    payment_method: p.card_last4 ? { type: "card", brand: p.card_brand ?? "unknown", last4: p.card_last4, exp_month: p.card_exp_month ?? null, exp_year: p.card_exp_year ?? null } : null,
    ...(origin ? { checkout_url: `${origin}/pay/${p.id}` } : {}),
  };
}
