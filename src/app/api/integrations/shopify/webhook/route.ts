import { handleShopifyWebhook, MAX_WEBHOOK_BYTES } from "@/lib/integrations";
export const dynamic = "force-dynamic";
/** Shopify webhook receiver (server-to-server: no cookies, no CORS). Signature is the only authentication. */
export async function POST(req: Request) {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_WEBHOOK_BYTES) return Response.json({ error: "too_large" }, { status: 413 });
  const raw = await req.text(); const r = await handleShopifyWebhook(raw, req.headers);
  return Response.json({ ok: r.status < 300, code: r.code }, { status: r.status, headers: { "cache-control": "no-store" } });
}
