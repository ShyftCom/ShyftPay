import { getUser } from "@/lib/auth";
import { readDocument } from "@/lib/kyb";
export const dynamic = "force-dynamic";
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params; const u = await getUser();
  if (!u || !/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  // Reviewers must have completed MFA within the last 10 minutes to open sensitive documents.
  if (u.kind === "staff" && (!u.mfa_at || Date.now() - new Date(u.mfa_at).getTime() > 10 * 60_000)) return new Response(null, { status: 303, headers: { location: "/security/stepup?next=/admin/kyb" } });
  try {
    const r = await readDocument(u, id); if (!r) return new Response("Not found", { status: 404 });
    return new Response(new Uint8Array(r.data), { headers: { "content-type": r.doc.mime, "content-disposition": `attachment; filename="${r.doc.original_name}"`, "x-content-type-options": "nosniff", "cache-control": "no-store", "content-security-policy": "sandbox; default-src 'none'" } });
  } catch { return new Response("Unavailable", { status: 409 }); }
}
