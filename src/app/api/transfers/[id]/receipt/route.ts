import { getUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { receiptPdf } from "@/lib/transfers";
export const dynamic = "force-dynamic";
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params; const u = await getUser();
  if (!u || u.kind !== "merchant" || !can(u.role, "banking:read") || !/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const pdf = await receiptPdf(u.org_id!, id); if (!pdf) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(pdf), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="virement-${id.slice(0, 8)}.pdf"`, "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}
