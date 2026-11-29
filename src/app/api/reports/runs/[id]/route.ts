import { getUser } from "@/lib/auth";
import { readRun } from "@/lib/reports";
export const dynamic = "force-dynamic";
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params; const u = await getUser(); if (!u || u.kind === "customer" || !/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const r = await readRun(u.kind === "staff" ? { kind: "staff", role: u.role, id: u.id } : { kind: "merchant", orgId: u.org_id!, role: u.role, id: u.id }, id); if (!r) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(r.data), { headers: { "content-type": r.mime, "content-disposition": `attachment; filename="${r.filename}"`, "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}
