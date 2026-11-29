import { unsubscribe } from "@/lib/marketing";
export const dynamic = "force-dynamic";
/** RFC 8058 one-click unsubscribe target (List-Unsubscribe-Post). The token is a signed, non-guessable value. */
export async function POST(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  try { await unsubscribe(token); return new Response("ok"); } catch { return new Response("Invalid", { status: 400 }); }
}
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) { const { token } = await ctx.params; return new Response(null, { status: 303, headers: { location: `/unsubscribe/${encodeURIComponent(token)}` } }); }
