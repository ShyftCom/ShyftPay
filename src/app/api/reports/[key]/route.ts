import { getUser } from "@/lib/auth";
import { parseRange } from "@/lib/analytics";
import { exportReport, type Format } from "@/lib/reports";
export const dynamic = "force-dynamic";
/** On-demand export (GET, same-origin session). Authorization, PII rules and auditing live in exportReport. */
export async function GET(req: Request, ctx: { params: Promise<{ key: string }> }) {
  const { key } = await ctx.params; const u = await getUser(); if (!u || u.kind === "customer") return new Response("Not found", { status: 404 });
  if (req.headers.get("sec-fetch-site") === "cross-site") return new Response("Forbidden", { status: 403 }); // links clicked from other sites must not trigger exports
  const sp = Object.fromEntries(new URL(req.url).searchParams); const format = (["csv", "xlsx", "pdf"].includes(sp.format) ? sp.format : "csv") as Format;
  try {
    const { range } = parseRange(sp);
    if (u.kind === "staff" && (!u.mfa_at || Date.now() - new Date(u.mfa_at).getTime() > 10 * 60_000)) return new Response(null, { status: 303, headers: { location: "/security/stepup?next=/admin/analytics" } });
    const out = await exportReport({ id: u.id, role: u.role, orgId: u.org_id, kind: u.kind === "staff" ? "staff" : "merchant" }, key, range, format, { q: sp.q, includePii: sp.pii === "1" });
    return new Response(new Uint8Array(out.data), { headers: { "content-type": out.mime, "content-disposition": `attachment; filename="${out.filename}"`, "cache-control": "no-store", "x-content-type-options": "nosniff", "x-report-rows": String(out.rows), ...(out.truncated ? { "x-report-truncated": "1" } : {}) } });
  } catch (e) { return new Response((e as Error).message, { status: 400, headers: { "content-type": "text/plain; charset=utf-8" } }); }
}
