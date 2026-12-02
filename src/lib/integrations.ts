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

async function connectStore(kind: "shopify" | "woocommerce", a: Actor, externalId: string, secret: string) {
  if (!a.org_id || !can(a.role, "developers:manage")) throw new IntegrationError("Action non autorisée");
  if (secret.length < 16 || secret.length > 200) throw new IntegrationError("Secret de webhook invalide");
  const r = await q<{ id: string }>("insert into integrations(org_id,kind,external_id,secret_enc,created_by) values($1,$2,$3,$4,$5) on conflict (kind,external_id) do update set secret_enc=excluded.secret_enc, active=true where integrations.org_id=excluded.org_id returning id", [a.org_id, kind, externalId, encrypt(secret), a.id]);
  if (!r[0]) throw new IntegrationError("Cette boutique est déjà connectée à un autre compte");
  await audit({ actorId: a.id, role: a.role, action: "integration.connected", resource: "integration", resourceId: r[0].id, meta: { kind } }); return r[0].id;
}
export async function connectShopify(a: Actor, shopDomain: string, secret: string) {
  const shop = shopDomain.trim().toLowerCase(); if (!SHOP.test(shop)) throw new IntegrationError("Domaine invalide (exemple : ma-boutique.myshopify.com)");
  return connectStore("shopify", a, shop, secret);
}
/** WooCommerce sites are identified by their origin (scheme + host[:port]); https is required except for localhost. */
export function wooOrigin(input: string): string | null {
  try { const u = new URL(input.trim()); const local = /^(localhost|127\.0\.0\.1)$/.test(u.hostname); if (!(u.protocol === "https:" || (local && u.protocol === "http:"))) return null; if (!local && !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname)) return null; return u.origin.toLowerCase(); } catch { return null; }
}
export async function connectWooCommerce(a: Actor, siteUrl: string, secret: string) {
  const origin = wooOrigin(siteUrl); if (!origin) throw new IntegrationError("URL du site invalide (https requis, exemple : https://boutique.example.dz)");
  return connectStore("woocommerce", a, origin, secret);
}
export const listIntegrations = (orgId: string) => q<{ id: string; kind: string; external_id: string; active: boolean; created_at: string; last_event_at: string | null; last_error: string | null }>("select id,kind,external_id,active,created_at,last_event_at,last_error from integrations where org_id=$1 order by created_at", [orgId]);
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
  const r = await attachShipment(ig, ref, b.tracking_company, tracking); return done(r.outcome, r.code);
}

export type Ig = { id: string; org_id: string; created_by: string | null };
/** Shared by all store connectors: finds the paid ShyftPay order by external_ref (scoped to the connected business) and attaches the tracking number once. */
export async function attachShipment(ig: Ig, ref: string, company: unknown, tracking: string): Promise<{ outcome: string; code: string }> {
  const o = (await q<{ id: string }>("select o.id from orders o join payments p on p.id=o.payment_id where p.org_id=$1 and p.external_ref=$2 and p.status in ('succeeded','partially_refunded') order by p.created_at desc limit 1", [ig.org_id, ref]))[0];
  if (!o) return { outcome: "unmatched", code: "unmatched_order" }; // a merchant-side mapping issue, not a delivery failure: still 2xx so the shop does not retry forever
  if ((await q("select 1 from shipments where order_id=$1 and tracking=$2", [o.id, tracking])).length) return { outcome: "duplicate_shipment", code: "already_attached" };
  try { await addShipment({ id: ig.created_by ?? "00000000-0000-0000-0000-000000000000", role: "integration", org_id: ig.org_id }, o.id, mapCarrier(company), tracking); } catch { return { outcome: "rejected", code: "rejected" }; }
  return { outcome: "shipment_created", code: "shipment_created" };
}

/**
 * WooCommerce webhook receiver. UNVERIFIED AGAINST A LIVE SITE (built from WooCommerce's documented webhook contract: base64 HMAC-SHA256 of the raw body in X-WC-Webhook-Signature,
 * X-WC-Webhook-Source/Topic/Delivery-ID headers; the creation "ping" is a form-encoded `webhook_id=N`). WooCommerce core has no tracking-number field, so the contract is explicit:
 * the merchant adds order custom fields `shyftpay_carrier` + `shyftpay_tracking_number` (public meta, therefore present in `meta_data`); the common "Shipment Tracking" extension's
 * `_wc_shipment_tracking_items` is read best-effort. Order `id` must equal the payment's `external_ref`.
 */
export async function handleWooWebhook(raw: string, h: { get(n: string): string | null }): Promise<{ status: number; code: string }> {
  if (Buffer.byteLength(raw) > MAX_WEBHOOK_BYTES) return { status: 413, code: "too_large" };
  const site = wooOrigin(h.get("x-wc-webhook-source") ?? ""); if (!site) return { status: 401, code: "unauthorized" };
  const ig = (await q<{ id: string; org_id: string; secret_enc: string; created_by: string | null }>("select id,org_id,secret_enc,created_by from integrations where kind='woocommerce' and external_id=$1 and active", [site]))[0];
  let secret = ""; try { secret = ig ? decrypt(ig.secret_enc) : ""; } catch { /* treated as unauthorized */ }
  if (!ig || !secret || !verifyShopifyHmac(raw, h.get("x-wc-webhook-signature"), secret)) return { status: 401, code: "unauthorized" }; // same HMAC-SHA256/base64 scheme
  if (/^webhook_id=\d+$/.test(raw.trim())) return { status: 200, code: "pong" };
  const topic = h.get("x-wc-webhook-topic") ?? "", delivery = (h.get("x-wc-webhook-delivery-id") ?? h.get("x-wc-webhook-id") ?? "").slice(0, 80); if (!delivery) return { status: 400, code: "missing_event_id" };
  let b: { id?: unknown; status?: unknown; meta_data?: { key?: string; value?: unknown }[] }; try { b = JSON.parse(raw); } catch { return { status: 200, code: "invalid_json" }; }
  const eventId = `${String(b.id ?? "")}:${delivery}`;
  const dedupe = await q("insert into integration_events(integration_id,event_id,topic,outcome) values($1,$2,$3,'received') on conflict do nothing returning id", [ig.id, eventId, topic.slice(0, 60)]);
  if (!dedupe.length) return { status: 200, code: "duplicate" };
  await q("update integrations set last_event_at=now() where id=$1", [ig.id]);
  const done = async (outcome: string, code: string) => { await q("update integration_events set outcome=$3 where integration_id=$1 and event_id=$2", [ig.id, eventId, outcome]); return { status: 200, code }; };
  if (!/^order\.(created|updated)$/.test(topic)) return done("ignored", "ignored");
  if (["cancelled", "refunded", "failed", "trash"].includes(String(b.status))) return done("ignored", "order_not_shippable");
  const meta = Array.isArray(b.meta_data) ? b.meta_data : []; const get = (k: string) => meta.find((m) => m?.key === k)?.value;
  let company: unknown = get("shyftpay_carrier"), tracking = String(get("shyftpay_tracking_number") ?? "").trim();
  if (!tracking) { let items = get("_wc_shipment_tracking_items"); if (typeof items === "string") { try { items = JSON.parse(items); } catch { items = null; } } const first = Array.isArray(items) ? (items[0] as { tracking_number?: unknown; tracking_provider?: unknown; custom_tracking_provider?: unknown } | undefined) : undefined; if (first?.tracking_number) { tracking = String(first.tracking_number).trim(); company = first.custom_tracking_provider || first.tracking_provider; } }
  const ref = String(b.id ?? ""); if (!/^[A-Za-z0-9_.:#-]{1,64}$/.test(ref) || !/^[\w\-./ ]{3,60}$/.test(tracking)) return done("ignored", "no_tracking");
  const r = await attachShipment(ig, ref, company, tracking); return done(r.outcome, r.code);
}

