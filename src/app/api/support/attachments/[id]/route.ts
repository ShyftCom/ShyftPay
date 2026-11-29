import { getUser } from "@/lib/auth";
import { readAttachment, type Viewer } from "@/lib/support";
import { can } from "@/lib/rbac";
export const dynamic = "force-dynamic";
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params; if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const token = new URL(req.url).searchParams.get("token"); const u = await getUser(); let v: Viewer | null = null;
  if (token && /^[0-9a-f]{64}$/.test(token)) v = { kind: "token", token };
  else if (u?.kind === "staff") {
    // sensitive staff downloads need a fresh MFA, like KYB documents
    if (!can(u.role, "support:handle")) return new Response("Not found", { status: 404 });
    if (!u.mfa_at || Date.now() - new Date(u.mfa_at).getTime() > 10 * 60_000) return new Response(null, { status: 303, headers: { location: "/security/stepup?next=/admin/support" } });
    v = { kind: "staff", id: u.id, role: u.role };
  } else if (u?.kind === "merchant" && u.org_id) v = { kind: "merchant", id: u.id, role: u.role, orgId: u.org_id };
  if (!v) return new Response("Not found", { status: 404 });
  const a = await readAttachment(v, id); if (!a) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(a.data), { headers: { "content-type": a.mime, "content-disposition": `attachment; filename="${a.name}"`, "cache-control": "no-store", "x-content-type-options": "nosniff", "content-security-policy": "sandbox; default-src 'none'" } });
}
