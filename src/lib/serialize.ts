export type PRow = { id: string; amount_minor: string | number; currency: string; status: string; description: string | null; customer_email?: string | null; fee_minor?: string | number; refunded_minor: string | number; created_at?: string | Date; category?: string };
/** Public representation of a payment: integer minor units, no internal columns. */
export function paymentObject(p: PRow, origin?: string) {
  return {
    id: p.id, object: "payment", amount: Number(p.amount_minor), currency: p.currency, status: p.status, description: p.description,
    customer_email: p.customer_email ?? null, amount_refunded: Number(p.refunded_minor), fee: p.fee_minor === undefined ? undefined : Number(p.fee_minor),
    created: p.created_at ? new Date(p.created_at).toISOString() : undefined, livemode: false,
    ...(origin ? { checkout_url: `${origin}/pay/${p.id}` } : {}),
  };
}
