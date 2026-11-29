import { q } from "@/lib/db";
export const dynamic = "force-dynamic";
/** Dev-only raw HTML of a stored email, for the preview iframe. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (process.env.NODE_ENV === "production") return new Response("Not found", { status: 404 });
  const { id } = await ctx.params; if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const m = (await q<{ html: string }>("select html from email_messages where id=$1", [id]))[0]; if (!m) return new Response("Not found", { status: 404 });
  return new Response(m.html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
