import { q } from "@/lib/db";
import { withApi, ApiError } from "@/lib/api";
import { paymentObject, type PRow } from "@/lib/serialize";
export const dynamic = "force-dynamic";
export const GET = withApi("payments:read", async ({ key, params, origin }) => {
  if (!/^[0-9a-f-]{36}$/.test(params.id)) throw new ApiError(404, "invalid_request_error", "Paiement introuvable");
  const r = (await q<PRow>("select * from payments where id=$1 and org_id=$2", [params.id, key.org_id]))[0]; // tenant-scoped: other orgs get 404, never 403
  if (!r) throw new ApiError(404, "invalid_request_error", "Paiement introuvable");
  return { data: paymentObject(r, origin) };
});
