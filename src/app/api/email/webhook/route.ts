import { checkWebhookAuth, ingestProviderEvent, mapProviderPayload } from "@/lib/mail";
export const dynamic = "force-dynamic";
/** Provider callbacks (bounce / complaint / unsubscribe / open / click). Authenticated with a shared secret (EMAIL_WEBHOOK_SECRET). */
export async function POST(req: Request) {
  if (!checkWebhookAuth(req.headers.get("authorization") ?? req.headers.get("x-webhook-secret"))) return new Response("Unauthorized", { status: 401 });
  const text = await req.text(); if (text.length > 65_536) return new Response("Too large", { status: 413 });
  let body: unknown; try { body = JSON.parse(text); } catch { return new Response("Bad request", { status: 400 }); }
  let n = 0; for (const ev of mapProviderPayload(body)) { if ((await ingestProviderEvent(ev)) === "ok") n++; }
  return Response.json({ processed: n });
}
