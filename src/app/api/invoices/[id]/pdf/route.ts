import { getUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { invoicePdf } from "@/lib/billing";
export const dynamic = "force-dynamic";
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params; const u = await getUser();
  if (!u || u.kind !== "merchant" || !/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const ok = await q("select 1 from invoices where id=$1 and org_id=$2", [id, u.org_id]); if (!ok.length) return new Response("Not found", { status: 404 });
  const lang = new URL(req.url).searchParams.get("lang") === "en" ? "en" : "fr"; const pdf = await invoicePdf(id, lang);
  return new Response(new Uint8Array(pdf!), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="invoice-${id.slice(0, 8)}.pdf"`, "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}
