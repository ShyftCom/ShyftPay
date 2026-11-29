import { getUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { q } from "@/lib/db";
import { exportSubjectData } from "@/lib/privacy";
export const dynamic = "force-dynamic";
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params; const u = await getUser();
  if (!u || u.kind !== "staff" || !can(u.role, "privacy:handle") || !/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  if (!u.mfa_at || Date.now() - new Date(u.mfa_at).getTime() > 10 * 60_000) return new Response(null, { status: 303, headers: { location: "/security/stepup?next=/admin/compliance" } });
  const r = (await q<{ type: string; subject_email: string }>("select type,subject_email from data_requests where id=$1", [id]))[0];
  if (!r || r.type !== "access") return new Response("Not found", { status: 404 });
  const data = await exportSubjectData(u, r.subject_email);
  return new Response(JSON.stringify(data, null, 2), { headers: { "content-type": "application/json", "content-disposition": `attachment; filename="data-access-${id.slice(0, 8)}.json"`, "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}
