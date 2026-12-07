import { q } from "@/lib/db";
import { creditNotePdf } from "@/lib/billing";
export const dynamic = "force-dynamic";
/** Customer download: the unguessable invoice token authorises only that invoice's credit notes. */
export async function GET(req: Request, ctx: { params: Promise<{ token: string; id: string }> }) {
  const { token, id } = await ctx.params; const no = () => new Response("Not found", { status: 404 });
  if (!/^[0-9a-f]{64}$/.test(token) || !/^[0-9a-f-]{36}$/.test(id)) return no();
  if (!(await q("select 1 from credit_notes c join invoices i on i.id=c.invoice_id where c.id=$1 and i.token=$2 and i.status<>'draft'", [id, token])).length) return no();
  const pdf = await creditNotePdf(id, new URL(req.url).searchParams.get("lang") === "en" ? "en" : "fr"); if (!pdf) return no();
  return new Response(new Uint8Array(pdf), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="credit-note.pdf"`, "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}
