import { getUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { renderCampaign } from "@/lib/marketing";
export const dynamic = "force-dynamic";
/** HTML preview of a campaign for its own merchant (sample contact, inert unsubscribe link). */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params; const u = await getUser();
  if (!u || u.kind !== "merchant" || !/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const c = (await q<{ subject: string; body: string; postal_address: string; org: string }>("select c.subject,c.body,c.postal_address,o.name org from campaigns c join organizations o on o.id=c.org_id where c.id=$1 and c.org_id=$2", [id, u.org_id]))[0]; if (!c) return new Response("Not found", { status: 404 });
  return new Response(renderCampaign(c, { email: "exemple@client.dz", name: "Amine" }, "#").html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
