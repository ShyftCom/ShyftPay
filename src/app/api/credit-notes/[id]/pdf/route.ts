import { getUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { q } from "@/lib/db";
import { creditNotePdf } from "@/lib/billing";
export const dynamic = "force-dynamic";
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params; const u = await getUser(); const no = () => new Response("Not found", { status: 404 });
  if (!u || u.kind !== "merchant" || !can(u.role, "payments:read") || !/^[0-9a-f-]{36}$/.test(id)) return no();
  if (!(await q("select 1 from credit_notes where id=$1 and org_id=$2", [id, u.org_id])).length) return no();
  const pdf = await creditNotePdf(id, new URL(req.url).searchParams.get("lang") === "en" ? "en" : "fr"); if (!pdf) return no();
  return new Response(new Uint8Array(pdf), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="credit-note-${id.slice(0, 8)}.pdf"`, "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}
