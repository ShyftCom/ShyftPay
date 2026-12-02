import { z } from "zod";
import { q } from "@/lib/db";
import { withApi, ApiError, idemHeader } from "@/lib/api";
import { createPayment } from "@/lib/payments";
import { paymentObject, type PRow } from "@/lib/serialize";
export const dynamic = "force-dynamic";

const Create = z.object({ external_ref: z.string().regex(/^[A-Za-z0-9_.:#-]{1,64}$/).optional(), amount: z.number().int().min(100).max(1_000_000_000), currency: z.literal("DZD").optional(), description: z.string().max(200).optional(), customer_email: z.string().email().optional(), category: z.enum(["physical", "electronics", "digital", "service"]).optional() }).strict();

export const POST = withApi("payments:write", async ({ key, req, body, origin }) => {
  const b = Create.parse(body); const idem = idemHeader(req);
  if (idem) {
    const ex = (await q<PRow>("select * from payments where org_id=$1 and idem_key=$2", [key.org_id, idem]))[0];
    if (ex) {
      if (Number(ex.amount_minor) !== b.amount) throw new ApiError(409, "idempotency_error", "Idempotency-Key déjà utilisée avec des paramètres différents");
      return { status: 200, data: paymentObject(ex, origin) };
    }
  }
  const id = await createPayment(key.org_id, { amount: b.amount, description: b.description, email: b.customer_email, category: b.category, idem: idem ?? undefined, externalRef: b.external_ref });
  const row = (await q<PRow>("select * from payments where id=$1", [id]))[0];
  return { status: 201, data: paymentObject(row, origin) };
});

export const GET = withApi("payments:read", async ({ key, req, origin }) => {
  const limit = Math.min(100, Math.max(1, Number(new URL(req.url).searchParams.get("limit") ?? 20) || 20));
  const rows = await q<PRow>("select * from payments where org_id=$1 order by created_at desc limit $2", [key.org_id, limit]);
  return { data: { object: "list", data: rows.map((r) => paymentObject(r, origin)) } };
});
