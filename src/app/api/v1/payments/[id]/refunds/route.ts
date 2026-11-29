import { z } from "zod";
import { q } from "@/lib/db";
import { withApi, ApiError, idemHeader } from "@/lib/api";
import { refundPayment } from "@/lib/payments";
import { paymentObject, type PRow } from "@/lib/serialize";
export const dynamic = "force-dynamic";
const Body = z.object({ amount: z.number().int().positive().optional(), reason: z.string().max(200).optional() }).strict();
export const POST = withApi("refunds:write", async ({ key, req, params, body, origin }) => {
  const b = Body.parse(body ?? {}); const idem = idemHeader(req);
  if (!idem) throw new ApiError(400, "invalid_request_error", "En-tête Idempotency-Key requis pour les remboursements");
  const p = (await q<PRow>("select * from payments where id=$1 and org_id=$2", [params.id, key.org_id]))[0];
  if (!p) throw new ApiError(404, "invalid_request_error", "Paiement introuvable");
  const amount = b.amount ?? Number(p.amount_minor) - Number(p.refunded_minor);
  try { await refundPayment({ id: key.id, role: "api", org_id: key.org_id }, p.id, amount, b.reason ?? "api", `api:${key.org_id}:${idem}`); }
  catch (e) { throw new ApiError(422, "refund_error", (e as Error).message); }
  const r = (await q<PRow>("select * from payments where id=$1", [p.id]))[0];
  return { status: 201, data: paymentObject(r, origin) };
});
