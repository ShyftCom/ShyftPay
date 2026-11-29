import { q } from "@/lib/db";
import { invoicePdf } from "@/lib/billing";
export const dynamic = "force-dynamic";
export async function GET(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!/^[0-9a-f]{64}$/.test(token)) return new Response("Not found", { status: 404 });
  const i = (await q<{ id: string }>("select id from invoices where token=$1 and status<>'draft'", [token]))[0]; if (!i) return new Response("Not found", { status: 404 });
  const lang = new URL(req.url).searchParams.get("lang") === "en" ? "en" : "fr"; const pdf = await invoicePdf(i.id, lang);
  return new Response(new Uint8Array(pdf!), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="invoice.pdf"`, "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}
