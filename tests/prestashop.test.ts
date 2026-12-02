import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { q } from "@/lib/db";
import { createPayment, confirmPayment } from "@/lib/payments";
import { connectPrestaShop, syncPrestaShop, prestaBase, trackingFrom, __setPrestaFetch } from "@/lib/prestashop";
import { IntegrationError } from "@/lib/integrations";
import { safeGetJson } from "@/lib/webhooks";

const KEY = "ABCDEF0123456789ABCDEF0123456789"; const BASE = "https://boutique.example.dz/shop";
let org: string, org2: string, owner: { id: string; role: string; org_id: string }; const calls: { url: string; headers: Record<string, string> }[] = [];
type Reply = { status: number; json: unknown };
let handler: (url: string) => Reply = () => ({ status: 200, json: {} });
const err = (p: Promise<unknown>) => p.then(() => null, (e) => e as Error);
const paid = async (o: string, ref: string) => { const p = await createPayment(o, { amount: 150000, externalRef: ref }); await confirmPayment(p, "4242424242424242"); return (await q<{ id: string }>("select id from orders where payment_id=$1", [p]))[0].id; };
const shipments = (orderId: string) => q<{ carrier: string; tracking: string }>("select carrier,tracking from shipments where order_id=$1", [orderId]);
const hr = (h: number, m = 10) => { const d = new Date(); d.setUTCMinutes(m, 0, 0); d.setUTCHours(d.getUTCHours() + h); return d; };
const root = { api: { order_carriers: {}, carriers: {}, orders: {} } };
beforeAll(async () => {
  __setPrestaFetch(async (url, headers) => { calls.push({ url, headers }); return handler(url); });
  org = (await q<{ id: string }>("insert into organizations(name,status) values('Presta A','verified') returning id"))[0].id; org2 = (await q<{ id: string }>("insert into organizations(name,status) values('Presta B','verified') returning id"))[0].id;
  owner = { id: (await q<{ id: string }>("insert into users(email,name,password_hash,kind,role,org_id) values('own@presta.dz','O','x','merchant','owner',$1) returning id", [org]))[0].id, role: "owner", org_id: org };
});
afterAll(() => __setPrestaFetch(null));

describe("connecting", () => {
  it("normalises the base URL (keeps a sub-directory), requires https and rejects odd paths", () => {
    expect(prestaBase("https://Boutique.Example.dz/shop/")).toBe(BASE); expect(prestaBase("https://boutique.example.dz")).toBe("https://boutique.example.dz"); expect(prestaBase("http://boutique.example.dz")).toBeNull(); expect(prestaBase("https://x.example.dz/a?b=1")).toBeNull(); expect(prestaBase("https://x.example.dz/a b")).toBeNull(); expect(prestaBase("nope")).toBeNull();
  });
  it("verifies the key against the Webservice (Basic auth, JSON) and gives clear errors", async () => {
    handler = () => ({ status: 200, json: root }); const id = await connectPrestaShop(owner, "https://Boutique.Example.dz/shop/", KEY); expect(id).toBeTruthy();
    expect(calls.at(-1)!.url).toBe(`${BASE}/api/?output_format=JSON`); expect(calls.at(-1)!.headers.authorization).toBe(`Basic ${Buffer.from(`${KEY}:`).toString("base64")}`);
    expect((await q<{ s: string }>("select secret_enc s from integrations where kind='prestashop'"))[0].s).not.toContain(KEY);
    handler = () => ({ status: 401, json: null }); expect((await err(connectPrestaShop(owner, "https://other.example.dz", KEY)))!.message).toMatch(/refusée/);
    handler = () => ({ status: 200, json: { api: { orders: {} } } }); expect((await err(connectPrestaShop(owner, "https://other.example.dz", KEY)))!.message).toMatch(/order_carriers/);
    handler = () => { throw new Error("ECONNREFUSED"); }; expect((await err(connectPrestaShop(owner, "https://other.example.dz", KEY)))!.message).toMatch(/injoignable/);
    handler = () => ({ status: 500, json: null }); expect((await err(connectPrestaShop(owner, "https://other.example.dz", KEY)))!.message).toMatch(/500/);
    for (const bad of [["not a url", KEY], ["https://other.example.dz", "short"], ["https://other.example.dz", "bad key with spaces!!!!!!!!"]]) expect(await err(connectPrestaShop(owner, bad[0], bad[1]))).toBeInstanceOf(IntegrationError);
    expect(await err(connectPrestaShop({ ...owner, role: "read_only" }, "https://third.example.dz", KEY))).toBeInstanceOf(IntegrationError);
  });
  it("a shop cannot be hijacked by another business", async () => {
    handler = () => ({ status: 200, json: root }); const u2 = { id: (await q<{ id: string }>("insert into users(email,name,password_hash,kind,role,org_id) values('own2@presta.dz','O','x','merchant','owner',$1) returning id", [org2]))[0].id, role: "owner", org_id: org2 };
    expect(await err(connectPrestaShop(u2, BASE, "ZZZZZZ0123456789ZZZZZZ0123456789"))).toBeInstanceOf(IntegrationError);
  });
});

describe("tracking sync", () => {
  it("parses PrestaShop JSON leniently (latest non-empty tracking wins; junk ignored)", () => {
    expect(trackingFrom({ order_carriers: [{ id_carrier: "3", tracking_number: "" }, { id_carrier: "5", tracking_number: "YAL-1234" }] })).toEqual({ tracking: "YAL-1234", carrierId: "5" }); expect(trackingFrom([])).toBeNull(); expect(trackingFrom({})).toBeNull(); expect(trackingFrom({ order_carriers: [{ tracking_number: "x" }] })).toBeNull(); expect(trackingFrom(null)).toBeNull();
    expect(trackingFrom({ order_carriers: [{ id_carrier: "../../x", tracking_number: "ABC-123" }] })).toEqual({ tracking: "ABC-123", carrierId: null });
  });
  it("attaches tracking (carrier name looked up and mapped), polls each order once per hour, and only touches this business's orders", async () => {
    const o1 = await paid(org, "501"), o2 = await paid(org, "502"), other = await paid(org2, "501"), bad = await paid(org, "abc-1"); calls.length = 0;
    handler = (url) => url.includes("filter[id_order]=[501]") ? { status: 200, json: { order_carriers: [{ id_order: "501", id_carrier: "7", tracking_number: "ZR-445566" }] } } : url.includes("/api/carriers/7") ? { status: 200, json: { carrier: { name: "ZR Express" } } } : { status: 200, json: { order_carriers: [{ id_order: "502", id_carrier: "1", tracking_number: "" }] } };
    const r = await syncPrestaShop(hr(0, 10)); expect(r).toMatchObject({ attached: 1, failed: 0 });
    expect(await shipments(o1)).toEqual([{ carrier: "ZR Express", tracking: "ZR-445566" }]); expect(await shipments(o2)).toEqual([]); expect(await shipments(other)).toEqual([]); expect(await shipments(bad)).toEqual([]);
    const urls = calls.map((c) => c.url); expect(urls.every((u) => u.startsWith(`${BASE}/api/`))).toBe(true); expect(urls.some((u) => /abc/.test(u))).toBe(false); expect(urls.every((u) => /output_format=JSON/.test(u))).toBe(true);
    calls.length = 0; await syncPrestaShop(hr(0, 40)); expect(calls.length).toBe(0); // same hour: no re-poll
    await syncPrestaShop(hr(1, 10)); expect(calls.some((c) => c.url.includes("filter[id_order]=[502]"))).toBe(true); expect(calls.some((c) => c.url.includes("[501]"))).toBe(false); // shipped order no longer polled
  });
  it("auth failures disable the connection and notify the merchant once; other errors are recorded but keep it active", async () => {
    const o = await paid(org, "601"); handler = () => ({ status: 500, json: null }); await syncPrestaShop(hr(10, 5));
    expect((await q<{ active: boolean; last_error: string }>("select active,last_error from integrations where kind='prestashop' and org_id=$1", [org]))[0]).toEqual({ active: true, last_error: "http_500" });
    handler = () => ({ status: 401, json: null }); await syncPrestaShop(hr(11, 5)); expect((await q<{ active: boolean }>("select active from integrations where kind='prestashop' and org_id=$1", [org]))[0].active).toBe(false);
    expect((await q("select 1 from email_messages where to_email='own@presta.dz' and html like '%clé API refusée%'")).length).toBe(1); expect(await shipments(o)).toEqual([]);
    handler = () => ({ status: 200, json: root }); await connectPrestaShop(owner, BASE, KEY); expect((await q<{ active: boolean; last_error: string | null }>("select active,last_error from integrations where kind='prestashop' and org_id=$1", [org]))[0]).toEqual({ active: true, last_error: null });
  });
  it("stops polling orders older than 14 days", async () => {
    const o = await paid(org, "701"); await q("update payments set created_at=now()-interval '20 days' where external_ref='701' and org_id=$1", [org]); calls.length = 0; handler = () => ({ status: 200, json: { order_carriers: [{ id_carrier: "1", tracking_number: "OLD-0001" }] } });
    await syncPrestaShop(hr(30, 5)); expect(calls.some((c) => c.url.includes("[701]"))).toBe(false); expect(await shipments(o)).toEqual([]);
  });
});

describe("SSRF-safe client", () => {
  it("refuses private/loopback targets, plain http and credentials in URLs (no network needed)", async () => {
    for (const u of ["http://example.dz/api", "https://127.0.0.1/api", "https://10.0.0.5/api", "https://169.254.169.254/latest", "https://user:pw@example.dz/", "https://[::1]/api", "not a url"]) await expect(safeGetJson(u, {})).rejects.toThrow();
  });
});
