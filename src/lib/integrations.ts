import { createHmac, timingSafeEqual } from "node:crypto";
import { q } from "./db";
import { audit } from "./audit";
import { encrypt, decrypt } from "./crypto";
import { can } from "./rbac";
import { addShipment, CARRIERS } from "./protection";

/**
 * E-commerce connectors (inbound webhooks). UNVERIFIED AGAINST A LIVE SHOP: implemented from Shopify's public webhook contract
 * (raw-body HMAC-SHA256, base64, header X-Shopify-Hmac-Sha256; X-Shopify-Shop-Domain; X-Shopify-Webhook-Id; topic fulfillments/create|update) and covered by signature/fixture tests only.
 * Mapping: a Shopify order is matched to a ShyftPay payment through `payments.external_ref` (the merchant sets `external_ref` = Shopify order id when creating the payment via the API).
 */
export class IntegrationError extends Error {}
const SHOP = /^[a-z0-9][a-z0-9-]{0,60}\.myshopify\.com$/;
export const MAX_WEBHOOK_BYTES = 256 * 1024;
type Actor = { id: string; role: string; org_id: string | null };

export async function connectShopify(a: Actor, shopDomain: string, secret: string) {
  if (!a.org_id || !can(a.role, "developers:manage")) throw new IntegrationError("Action non autorisée");
  const shop = shopDomain.trim().toLowerCase(); if (!SHOP.test(shop)) throw new IntegrationError("Domaine invalide (exemple : ma-boutique.myshopify.com)");
  if (secret.length < 16 || secret.length > 200) throw new IntegrationError("Secret de webhook invalide");
  const r = await q<{ id: string }>("insert into integrations(org_id,kind,external_id,secret_enc,created_by) values($1,'shopify',$2,$3,$4) on conflict (kind,external_id) do update set secret_enc=excluded.secret_enc, active=true where integrations.org_id=excluded.org_id returning id", [a.org_id, shop, encrypt(secret), a.id]);
  if (!r[0]) throw new IntegrationError("Cette boutique est déjà connectée à un autre compte");
  await audit({ actorId: a.id, role: a.role, action: "integration.connected", resource: "integration", resourceId: r[0].id, meta: { kind: "shopify" } }); return r[0].id;
}
export const listIntegrations = (orgId: string) => q<{ id: string; kind: string; external_id: string; active: boolean; created_at: string; last_event_at: string | null }>("select id,kind,external_id,active,created_at,last_event_at from integrations where org_id=$1 order by created_at", [orgId]);
export async function disconnectIntegration(a: Actor, id: string) {
  if (!a.org_id || !can(a.role, "developers:manage")) throw new IntegrationError("Action non autorisée");
  const r = await q("update integrations set active=false where id=$1 and org_id=$2 and active returning id", [id, a.org_id]); if (!r.length) throw new IntegrationError("Connexion introuvable");
  await audit({ actorId: a.id, role: a.role, action: "integration.disconnected", resource: "integration", resourceId: id });
}
export function verifyShopifyHmac(raw: string, header: string | null, secret: string) {
  if (!header) return false; const exp = createHmac("sha256", secret).update(raw, "utf8").digest(), got = Buffer.from(header, "base64");
  return got.length === exp.length && timingSafeEqual(got, exp);
}
export const mapCarrier = (company: unknown) => { const c = String(company ?? "").toLowerCase(); return CARRIERS.find((k) => k !== "Autre" && c.includes(k.toLowerCase().split(" ")[0])) ?? "Autre"; };

/** Returns an HTTP status + code. Never throws for bad input; never reveals whether a shop exists (unknown shop and bad signature are both 401). */
export async function handleShopifyWebhook(raw: string, h: { get(n: string): string | null }): Promise<{ status: number; code: string }> {
  if (Buffer.byteLength(raw) > MAX_WEBHOOK_BYTES) return { status: 413, code: "too_large" };
  const shop = (h.get("x-shopify-shop-domain") ?? "").toLowerCase(); if (!SHOP.test(shop)) return { status: 401, code: "unauthorized" };
  const ig = (await q<{ id: string; org_id: string; secret_enc: string; created_by: string | null }>("select id,org_id,secret_enc,created_by from integrations where kind='shopify' and external_id=$1 and active", [shop]))[0];
  let secret = ""; try { secret = ig ? decrypt(ig.secret_enc) : ""; } catch { /* treated as unauthorized */ }
  if (!ig || !secret || !verifyShopifyHmac(raw, h.get("x-shopify-hmac-sha256"), secret)) return { status: 401, code: "unauthorized" };
  const topic = h.get("x-shopify-topic") ?? "", eventId = (h.get("x-shopify-webhook-id") ?? "").slice(0, 100); if (!eventId) return { status: 400, code: "missing_event_id" };
  const dedupe = await q("insert into integration_events(integration_id,event_id,topic,outcome) values($1,$2,$3,'received') on conflict do nothing returning id", [ig.id, eventId, topic.slice(0, 60)]);
  if (!dedupe.length) return { status: 200, code: "duplicate" };
  await q("update integrations set last_event_at=now() where id=$1", [ig.id]);
  const done = async (outcome: string, code: string) => { await q("update integration_events set outcome=$3 where integration_id=$1 and event_id=$2", [ig.id, eventId, outcome]); return { status: 200, code }; };
  if (!/^fulfillments\/(create|update)$/.test(topic)) return done("ignored", "ignored");
  let b: { order_id?: unknown; status?: unknown; tracking_company?: unknown; tracking_number?: unknown; tracking_numbers?: unknown }; try { b = JSON.parse(raw); } catch { return done("invalid", "invalid_json"); }
  const tracking = String(b.tracking_number ?? (Array.isArray(b.tracking_numbers) ? b.tracking_numbers[0] : "") ?? "").trim(), ref = String(b.order_id ?? "");
  if (!/^[A-Za-z0-9_.:#-]{1,64}$/.test(ref) || !/^[\w\-./ ]{3,60}$/.test(tracking) || b.status === "cancelled") return done("ignored", "no_tracking");
  const o = (await q<{ id: string }>("select o.id from orders o join payments p on p.id=o.payment_id where p.org_id=$1 and p.external_ref=$2 and p.status in ('succeeded','partially_refunded') order by p.created_at desc limit 1", [ig.org_id, ref]))[0];
  if (!o) return done("unmatched", "unmatched_order"); // retried by Shopify only on non-2xx: an unmatched order is a merchant-side mapping issue, not a delivery failure
  if ((await q("select 1 from shipments where order_id=$1 and tracking=$2", [o.id, tracking])).length) return done("duplicate_shipment", "already_attached");
  try { await addShipment({ id: ig.created_by ?? "00000000-0000-0000-0000-000000000000", role: "integration", org_id: ig.org_id }, o.id, mapCarrier(b.tracking_company), tracking); } catch { return done("rejected", "rejected"); }
  return done("shipment_created", "shipment_created");
}
