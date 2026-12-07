import { originsForPayment } from "@/lib/embed";
export const dynamic = "force-dynamic";
/** Internal lookup for the edge middleware (it cannot reach the database): which origins may frame the card fields of this payment. Unknown ids look the same as ids without domains. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const origins = /^[0-9a-f-]{36}$/.test(id) ? await originsForPayment(id) : [];
  return Response.json({ origins }, { headers: { "cache-control": "no-store" } });
}
