import { describe, it, expect, beforeAll } from "vitest";
import { createHmac } from "node:crypto";
import { q } from "@/lib/db";
import { createPayment, confirmPayment } from "@/lib/payments";
import { connectShopify, handleShopifyWebhook, verifyShopifyHmac, mapCarrier, disconnectIntegration, IntegrationError } from "@/lib/integrations";
import { makeOpenSanctions } from "@/lib/screening-opensanctions";
import { screenOrg } from "@/lib/screening";
import { checkEnv } from "@/lib/env";

const SECRET = "shpss_test_secret_0123456789"; let org: string, org2: string, owner: { id: string; role: string; org_id: string }, orderId: string;
const sign = (raw: string, s = SECRET) => createHmac("sha256", s).update(raw).digest("base64");
const hdr = (raw: string, o: Record<string, string> = {}) => { const m: Record<string, string> = { "x-shopify-shop-domain": "boutique-a.myshopify.com", "x-shopify-hmac-sha256": sign(raw), "x-shopify-topic": "fulfillments/create", "x-shopify-webhook-id": `wh-${Math.random()}`, ...o }; return { get: (n: string) => m[n.toLowerCase()] ?? null }; };
const ful = (o: Record<string, unknown> = {}) => JSON.stringify({ order_id: 9001, status: "success", tracking_company: "Yalidine Express", tracking_number: "YAL-123456", ...o });
beforeAll(async () => {
  org = (await q<{ id: string }>("insert into organizations(name,status) values('Shop A','verified') returning id"))[0].id; org2 = (await q<{ id: string }>("insert into organizations(name,status) values('Shop B','verified') returning id"))[0].id;
  const uid = (await q<{ id: string }>("insert into users(email,name,password_hash,kind,role,org_id) values('own@a.dz','O','x','merchant','owner',$1) returning id", [org]))[0].id; owner = { id: uid, role: "owner", org_id: org };
  await connectShopify(owner, "boutique-a.myshopify.com", SECRET);
  const pid = await createPayment(org, { amount: 150000, externalRef: "9001" }); await confirmPayment(pid, "4242424242424242"); orderId = (await q<{ id: string }>("select id from orders where payment_id=$1", [pid]))[0].id;
});

describe("Shopify fulfillment connector", () => {
  it("verifies the raw-body HMAC (base64) in constant time and rejects tampering", () => {
    const raw = ful(); expect(verifyShopifyHmac(raw, sign(raw), SECRET)).toBe(true); expect(verifyShopifyHmac(raw + " ", sign(raw), SECRET)).toBe(false); expect(verifyShopifyHmac(raw, sign(raw, "other"), SECRET)).toBe(false); expect(verifyShopifyHmac(raw, null, SECRET)).toBe(false); expect(verifyShopifyHmac(raw, "!!", SECRET)).toBe(false);
  });
  it("attaches tracking to the matching order, maps the carrier, and is idempotent per webhook id and tracking", async () => {
    const raw = ful(), id = "wh-fixed-1"; const r = await handleShopifyWebhook(raw, hdr(raw, { "x-shopify-webhook-id": id })); expect(r).toEqual({ status: 200, code: "shipment_created" });
    const s = await q<{ carrier: string; tracking: string; status: string }>("select carrier,tracking,status from shipments where order_id=$1", [orderId]); expect(s).toEqual([{ carrier: "Yalidine", tracking: "YAL-123456", status: "preparing" }]);
    expect((await q<{ status: string }>("select status from orders where id=$1", [orderId]))[0].status).toBe("shipped");
    expect(await handleShopifyWebhook(raw, hdr(raw, { "x-shopify-webhook-id": id }))).toEqual({ status: 200, code: "duplicate" });
    expect((await handleShopifyWebhook(raw, hdr(raw))).code).toBe("already_attached"); expect((await q("select 1 from shipments where order_id=$1", [orderId])).length).toBe(1);
    expect(mapCarrier("ZR Express")).toBe("ZR Express"); expect(mapCarrier("DHL")).toBe("Autre"); expect(mapCarrier(undefined)).toBe("Autre");
  });
  it("rejects bad signatures, unknown/invalid shops (indistinguishable), oversized bodies; ignores other topics and unmatched orders", async () => {
    const raw = ful({ tracking_number: "NEW-999" });
    expect((await handleShopifyWebhook(raw, hdr(raw, { "x-shopify-hmac-sha256": sign(raw, "wrong") }))).status).toBe(401);
    expect((await handleShopifyWebhook(raw, hdr(raw, { "x-shopify-shop-domain": "inconnue.myshopify.com" }))).status).toBe(401); expect((await handleShopifyWebhook(raw, hdr(raw, { "x-shopify-shop-domain": "evil.example.com" }))).status).toBe(401);
    expect((await handleShopifyWebhook("x".repeat(300_000), hdr("x"))).status).toBe(413);
    expect((await handleShopifyWebhook(raw, hdr(raw, { "x-shopify-topic": "orders/create" }))).code).toBe("ignored"); expect((await handleShopifyWebhook(ful({ order_id: 424242 }), hdr(ful({ order_id: 424242 })))).code).toBe("unmatched_order");
    expect((await handleShopifyWebhook(raw, hdr(raw, { "x-shopify-webhook-id": "" }))).status).toBe(400); expect((await q("select 1 from shipments where tracking='NEW-999'")).length).toBe(0);
  });
  it("never crosses organisations: a shop connected to org A cannot ship org B's order, and shops cannot be hijacked", async () => {
    const pid = await createPayment(org2, { amount: 150000, externalRef: "9001" }); await confirmPayment(pid, "4242424242424242"); const raw = ful({ tracking_number: "CROSS-001" });
    await handleShopifyWebhook(raw, hdr(raw)); expect((await q("select 1 from shipments s join orders o on o.id=s.order_id where o.payment_id=$1", [pid])).length).toBe(0);
    const u2 = { id: (await q<{ id: string }>("insert into users(email,name,password_hash,kind,role,org_id) values('own@b.dz','O','x','merchant','owner',$1) returning id", [org2]))[0].id, role: "owner", org_id: org2 };
    await expect(connectShopify(u2, "boutique-a.myshopify.com", "another-secret-0123456789")).rejects.toBeInstanceOf(IntegrationError);
    await expect(connectShopify({ ...u2, role: "read_only" }, "boutique-b.myshopify.com", SECRET)).rejects.toBeInstanceOf(IntegrationError); await expect(connectShopify(u2, "not a domain", SECRET)).rejects.toBeInstanceOf(IntegrationError);
  });
  it("secrets are stored encrypted; disconnecting stops processing", async () => {
    expect((await q<{ s: string }>("select secret_enc s from integrations limit 1"))[0].s).not.toContain(SECRET);
    const id = (await q<{ id: string }>("select id from integrations where external_id='boutique-a.myshopify.com'"))[0].id; await disconnectIntegration(owner, id);
    const raw = ful({ tracking_number: "AFTER-001" }); expect((await handleShopifyWebhook(raw, hdr(raw))).status).toBe(401);
  });
  it("external_ref is exposed on the API payment object path (stored on the payment)", async () => { expect((await q<{ r: string }>("select external_ref r from payments where org_id=$1 and external_ref='9001'", [org]))[0].r).toBe("9001"); });
});

describe("OpenSanctions screening adapter", () => {
  const mkFetch = (body: unknown, status = 200) => { const calls: { url: string; init: RequestInit }[] = []; const f = (async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response(JSON.stringify(body), { status }); }) as unknown as typeof fetch; return { f, calls }; };
  it("sends a /match request with ApiKey auth and maps results above the threshold to potential matches", async () => {
    const { f, calls } = mkFetch({ responses: { q1: { results: [{ caption: "ACME SHELL TRADING", score: 0.93, match: true, datasets: ["us_ofac_sdn", "eu_fsf"] }, { caption: "Weak Hit", score: 0.3, match: false, datasets: ["x"] }] } } });
    const r = await makeOpenSanctions({ apiKey: "k-123", fetch: f }).screen("Acme Shell Trading LLC"); expect(r.status).toBe("potential_match"); expect(r.matches).toEqual([{ list: "us_ofac_sdn,eu_fsf", name: "ACME SHELL TRADING", score: 0.93 }]);
    expect(calls[0].url).toContain("https://api.opensanctions.org/match/default"); expect((calls[0].init.headers as Record<string, string>).authorization).toBe("ApiKey k-123"); expect(JSON.parse(String(calls[0].init.body)).queries.q1.properties.name).toEqual(["Acme Shell Trading LLC"]);
    expect((await makeOpenSanctions({ apiKey: "k", fetch: mkFetch({ responses: { q1: { results: [] } } }).f }).screen("Clean Name")).status).toBe("clear");
  });
  it("errors, bad shapes and timeouts throw (never 'clear'); screenOrg then records not_configured, a KYB blocker", async () => {
    await expect(makeOpenSanctions({ apiKey: "k", fetch: mkFetch({}, 500).f }).screen("X")).rejects.toThrow(); await expect(makeOpenSanctions({ apiKey: "k", fetch: mkFetch({ nope: 1 }).f }).screen("X")).rejects.toThrow();
    const hang = (async (_u: string, init: RequestInit) => new Promise((_, rej) => init.signal!.addEventListener("abort", () => rej(new Error("aborted"))))) as unknown as typeof fetch; await expect(makeOpenSanctions({ apiKey: "k", fetch: hang, timeoutMs: 30 }).screen("X")).rejects.toThrow();
    process.env.SCREENING_PROVIDER = "opensanctions"; process.env.OPENSANCTIONS_API_KEY = "k"; const real = globalThis.fetch; globalThis.fetch = (async () => new Response("{}", { status: 503 })) as typeof fetch;
    try { await screenOrg(org, { legal_name: "Outage Corp" }, { id: owner.id, role: "owner" }); } finally { globalThis.fetch = real; delete process.env.SCREENING_PROVIDER; delete process.env.OPENSANCTIONS_API_KEY; }
    expect((await q<{ status: string; provider: string }>("select status,provider from screenings where org_id=$1 and subject_name='Outage Corp'", [org]))[0]).toEqual({ status: "not_configured", provider: "opensanctions" });
  });
  it("production env check requires the API key and https, and warns it is unverified", () => {
    const base = { NODE_ENV: "production", DATABASE_URL: "postgres://x@db/x?sslmode=require", APP_ENC_KEY: Buffer.alloc(32, 1).toString("base64"), APP_ORIGIN: "https://p.example.dz", SCREENING_PROVIDER: "opensanctions" };
    expect(checkEnv(base).ok).toBe(false); const ok = checkEnv({ ...base, OPENSANCTIONS_API_KEY: "k" }); expect(ok.ok).toBe(true); expect(ok.warnings.join()).toMatch(/UNVERIFIED/); expect(checkEnv({ ...base, OPENSANCTIONS_API_KEY: "k", OPENSANCTIONS_URL: "http://x" }).ok).toBe(false);
  });
});

import { connectWooCommerce, handleWooWebhook, wooOrigin } from "@/lib/integrations";
describe("WooCommerce tracking connector", () => {
  const WS = "woo_webhook_secret_0123456789"; const SITE = "https://boutique.example.dz"; let wOrg: string, wOwner: { id: string; role: string; org_id: string }, wOrder: string;
  const wsign = (raw: string, s = WS) => createHmac("sha256", s).update(raw).digest("base64");
  const wh = (raw: string, o: Record<string, string> = {}) => { const m: Record<string, string> = { "x-wc-webhook-source": `${SITE}/`, "x-wc-webhook-signature": wsign(raw), "x-wc-webhook-topic": "order.updated", "x-wc-webhook-delivery-id": `d-${Math.random()}`, ...o }; return { get: (n: string) => m[n.toLowerCase()] ?? null }; };
  const order = (o: Record<string, unknown> = {}) => JSON.stringify({ id: 7001, status: "processing", meta_data: [{ key: "shyftpay_carrier", value: "ZR Express" }, { key: "shyftpay_tracking_number", value: "ZR-778899" }], ...o });
  beforeAll(async () => {
    wOrg = (await q<{ id: string }>("insert into organizations(name,status) values('Woo Shop','verified') returning id"))[0].id; wOwner = { id: (await q<{ id: string }>("insert into users(email,name,password_hash,kind,role,org_id) values('own@woo.dz','O','x','merchant','owner',$1) returning id", [wOrg]))[0].id, role: "owner", org_id: wOrg };
    await connectWooCommerce(wOwner, "https://Boutique.Example.dz/some/path/", WS);
    const pid = await createPayment(wOrg, { amount: 150000, externalRef: "7001" }); await confirmPayment(pid, "4242424242424242"); wOrder = (await q<{ id: string }>("select id from orders where payment_id=$1", [pid]))[0].id;
  });
  it("normalises and validates the site origin (https only, except localhost)", () => {
    expect(wooOrigin("https://Boutique.Example.dz/x/?a=1")).toBe(SITE); expect(wooOrigin("http://boutique.example.dz")).toBeNull(); expect(wooOrigin("http://localhost:8080/shop")).toBe("http://localhost:8080"); expect(wooOrigin("ftp://x.dz")).toBeNull(); expect(wooOrigin("https://nodot")).toBeNull(); expect(wooOrigin("garbage")).toBeNull();
  });
  it("answers the creation ping only when signed, and attaches tracking from the custom fields", async () => {
    const ping = "webhook_id=12"; expect(await handleWooWebhook(ping, wh(ping))).toEqual({ status: 200, code: "pong" }); expect((await handleWooWebhook(ping, wh(ping, { "x-wc-webhook-signature": wsign(ping, "bad") }))).status).toBe(401);
    const raw = order(); const h = wh(raw, { "x-wc-webhook-delivery-id": "dlv-1" }); expect(await handleWooWebhook(raw, h)).toEqual({ status: 200, code: "shipment_created" });
    expect(await q("select carrier,tracking from shipments where order_id=$1", [wOrder])).toEqual([{ carrier: "ZR Express", tracking: "ZR-778899" }]); expect((await q<{ status: string }>("select status from orders where id=$1", [wOrder]))[0].status).toBe("shipped");
    expect((await handleWooWebhook(raw, wh(raw, { "x-wc-webhook-delivery-id": "dlv-1" }))).code).toBe("duplicate"); expect((await handleWooWebhook(raw, wh(raw))).code).toBe("already_attached"); expect((await q("select 1 from shipments where order_id=$1", [wOrder])).length).toBe(1);
  });
  it("reads the Shipment Tracking extension as a fallback, and ignores cancelled orders, other topics and orders without tracking", async () => {
    const pid = await createPayment(wOrg, { amount: 150000, externalRef: "7002" }); await confirmPayment(pid, "4242424242424242"); const oid = (await q<{ id: string }>("select id from orders where payment_id=$1", [pid]))[0].id;
    const ext = JSON.stringify({ id: 7002, status: "completed", meta_data: [{ key: "_wc_shipment_tracking_items", value: [{ tracking_provider: "", custom_tracking_provider: "Yalidine", tracking_number: "YAL-555444" }] }] }); expect((await handleWooWebhook(ext, wh(ext))).code).toBe("shipment_created"); expect((await q<{ carrier: string }>("select carrier from shipments where order_id=$1", [oid]))[0].carrier).toBe("Yalidine");
    for (const [raw, over, code] of [[order({ id: 7003, status: "cancelled" }), {}, "order_not_shippable"], [order({ id: 7003 }), { "x-wc-webhook-topic": "order.deleted" }, "ignored"], [JSON.stringify({ id: 7003, status: "processing", meta_data: [] }), {}, "no_tracking"], [order({ id: 999999 }), {}, "unmatched_order"]] as const) expect((await handleWooWebhook(raw, wh(raw, over as Record<string, string>))).code).toBe(code);
  });
  it("authenticates by signature AND registered site; unknown/mismatched sources are indistinguishable; no cross-org shipping; secrets encrypted", async () => {
    const raw = order({ id: 7001 }); for (const over of [{ "x-wc-webhook-source": "https://evil.example.dz" }, { "x-wc-webhook-source": "http://boutique.example.dz" }, { "x-wc-webhook-source": "" }]) expect((await handleWooWebhook(raw, wh(raw, over))).status).toBe(401);
    expect((await handleWooWebhook("x".repeat(300_000), wh("x"))).status).toBe(413); expect((await handleWooWebhook(raw, wh(raw, { "x-wc-webhook-delivery-id": "" }))).status).toBe(400);
    const other = await createPayment(org2, { amount: 150000, externalRef: "7001" }); await confirmPayment(other, "4242424242424242"); const r2 = order({ id: 7001, meta_data: [{ key: "shyftpay_tracking_number", value: "CROSS-WOO-1" }] }); await handleWooWebhook(r2, wh(r2));
    expect((await q("select 1 from shipments s join orders o on o.id=s.order_id where o.payment_id=$1", [other])).length).toBe(0);
    const u2 = { id: (await q<{ id: string }>("select id from users where email='own@b.dz'"))[0].id, role: "owner", org_id: org2 }; await expect(connectWooCommerce(u2, SITE, "another-secret-0123456789")).rejects.toBeInstanceOf(IntegrationError); await expect(connectWooCommerce(u2, "http://x.example.dz", WS)).rejects.toBeInstanceOf(IntegrationError);
    expect((await q<{ s: string }>("select secret_enc s from integrations where kind='woocommerce'"))[0].s).not.toContain(WS);
  });
});
