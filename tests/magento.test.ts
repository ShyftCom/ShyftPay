import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { q } from "@/lib/db";
import { createPayment, confirmPayment } from "@/lib/payments";
import { connectMagento, syncMagento, magentoTracking } from "@/lib/magento";
import { connectPrestaShop } from "@/lib/prestashop";
import { __setPullFetch } from "@/lib/pull-sync";
import { IntegrationError } from "@/lib/integrations";

const TOKEN = "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6"; const BASE = "https://boutique.example.dz";
let org: string, org2: string, owner: { id: string; role: string; org_id: string }; const calls: { url: string; headers: Record<string, string> }[] = [];
let handler: (url: string) => { status: number; json: unknown } = () => ({ status: 200, json: { items: [] } });
const err = (p: Promise<unknown>) => p.then(() => null, (e) => e as Error);
const hr = (h: number, m = 10) => { const d = new Date(); d.setUTCMinutes(m, 0, 0); d.setUTCHours(d.getUTCHours() + h); return d; };
const paid = async (o: string, ref: string) => { const p = await createPayment(o, { amount: 150000, externalRef: ref }); await confirmPayment(p, "4242424242424242"); return (await q<{ id: string }>("select id from orders where payment_id=$1", [p]))[0].id; };
const shipments = (orderId: string) => q<{ carrier: string; tracking: string }>("select carrier,tracking from shipments where order_id=$1", [orderId]);
beforeAll(async () => {
  __setPullFetch(async (url, headers) => { calls.push({ url, headers }); return handler(url); });
  org = (await q<{ id: string }>("insert into organizations(name,status) values('Mage A','verified') returning id"))[0].id; org2 = (await q<{ id: string }>("insert into organizations(name,status) values('Mage B','verified') returning id"))[0].id;
  owner = { id: (await q<{ id: string }>("insert into users(email,name,password_hash,kind,role,org_id) values('own@mage.dz','O','x','merchant','owner',$1) returning id", [org]))[0].id, role: "owner", org_id: org };
});
afterAll(() => __setPullFetch(null));

describe("Magento connection", () => {
  it("verifies the token and permission with a Bearer request, stores it encrypted, and explains failures", async () => {
    handler = () => ({ status: 200, json: { items: [], total_count: 0 } }); const id = await connectMagento(owner, "https://Boutique.Example.dz/", TOKEN); expect(id).toBeTruthy();
    expect(calls.at(-1)!.url).toBe(`${BASE}/rest/V1/shipments?searchCriteria[pageSize]=1`); expect(calls.at(-1)!.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect((await q<{ s: string }>("select secret_enc s from integrations where kind='magento'"))[0].s).not.toContain(TOKEN);
    for (const [status, json, re] of [[401, null, /refusé/], [403, null, /permission/], [500, null, /500/], [200, { nope: 1 }, /format/]] as const) { handler = () => ({ status, json }); expect((await err(connectMagento(owner, "https://other.example.dz", TOKEN)))!.message).toMatch(re); }
    handler = () => { throw new Error("ECONNREFUSED"); }; expect((await err(connectMagento(owner, "https://other.example.dz", TOKEN)))!.message).toMatch(/injoignable/);
    for (const bad of [["http://other.example.dz", TOKEN], ["https://other.example.dz", "short"], ["https://other.example.dz", "bad token with spaces!!!"], ["nope", TOKEN]]) expect(await err(connectMagento(owner, bad[0], bad[1]))).toBeInstanceOf(IntegrationError);
    expect(await err(connectMagento({ ...owner, role: "read_only" }, "https://third.example.dz", TOKEN))).toBeInstanceOf(IntegrationError);
  });
  it("kinds are separate: the same site can be connected as PrestaShop and Magento, but not by another business", async () => {
    handler = () => ({ status: 200, json: { items: [], api: { order_carriers: {} } } }); await connectPrestaShop(owner, "https://boutique.example.dz", "ABCDEF0123456789ABCDEF0123456789");
    const u2 = { id: (await q<{ id: string }>("insert into users(email,name,password_hash,kind,role,org_id) values('own2@mage.dz','O','x','merchant','owner',$1) returning id", [org2]))[0].id, role: "owner", org_id: org2 };
    expect(await err(connectMagento(u2, BASE, "ffffffffffffffffffffffffffffffff"))).toBeInstanceOf(IntegrationError);
  });
});

describe("Magento tracking sync", () => {
  it("parses shipments leniently (newest first; custom carriers use the title; junk ignored)", () => {
    expect(magentoTracking({ items: [{ tracks: [{ track_number: "OLD-111", title: "Yalidine" }] }, { tracks: [{ track_number: "", title: "x" }, { track_number: "NEW-222", title: "ZR Express", carrier_code: "custom" }] }] })).toEqual({ tracking: "NEW-222", company: "ZR Express" });
    expect(magentoTracking({ items: [{ tracks: [{ track_number: "1Z999AA10", carrier_code: "ups", title: "" }] }] })).toEqual({ tracking: "1Z999AA10", company: "ups" }); expect(magentoTracking({ items: [] })).toBeNull(); expect(magentoTracking({})).toBeNull(); expect(magentoTracking(null)).toBeNull(); expect(magentoTracking({ items: [{ tracks: [{ track_number: "x" }] }] })).toBeNull();
  });
  it("attaches tracking by order entity id with the right filter, polls hourly, and stays inside this business", async () => {
    const o1 = await paid(org, "801"), o2 = await paid(org, "802"), other = await paid(org2, "801"), bad = await paid(org, "000123-x"); calls.length = 0;
    handler = (url) => url.includes("[value]=801&") ? { status: 200, json: { items: [{ tracks: [{ track_number: "YAL-909090", title: "Yalidine Express" }] }] } } : { status: 200, json: { items: [{ tracks: [] }] } };
    const r = await syncMagento(hr(0, 10)); expect(r).toMatchObject({ attached: 1, failed: 0 });
    expect(await shipments(o1)).toEqual([{ carrier: "Yalidine", tracking: "YAL-909090" }]); expect(await shipments(o2)).toEqual([]); expect(await shipments(other)).toEqual([]); expect(await shipments(bad)).toEqual([]);
    const u = calls.map((c) => c.url); expect(u.every((x) => x.startsWith(`${BASE}/rest/V1/shipments?`))).toBe(true); expect(u[0]).toContain("[field]=order_id"); expect(u[0]).toContain("[condition_type]=eq"); expect(u.some((x) => x.includes("000123"))).toBe(false);
    calls.length = 0; await syncMagento(hr(0, 40)); expect(calls.length).toBe(0); await syncMagento(hr(1, 10)); expect(calls.some((c) => c.url.includes("[value]=802&"))).toBe(true); expect(calls.some((c) => c.url.includes("[value]=801&"))).toBe(false);
  });
  it("a rejected token disables the connection and notifies once; server errors are recorded; the 14-day horizon applies", async () => {
    await paid(org, "901"); handler = () => ({ status: 500, json: null }); await syncMagento(hr(10, 5));
    expect((await q<{ active: boolean; last_error: string }>("select active,last_error from integrations where kind='magento' and org_id=$1", [org]))[0]).toEqual({ active: true, last_error: "http_500" });
    handler = () => ({ status: 401, json: null }); await syncMagento(hr(11, 5)); expect((await q<{ active: boolean }>("select active from integrations where kind='magento' and org_id=$1", [org]))[0].active).toBe(false); expect((await q("select 1 from email_messages where to_email='own@mage.dz' and html like '%Magento%accès refusé%'")).length).toBe(1);
    handler = () => ({ status: 200, json: { items: [] } }); await connectMagento(owner, BASE, TOKEN); const o = await paid(org, "902"); await q("update payments set created_at=now()-interval '20 days' where external_ref='902' and org_id=$1", [org]); calls.length = 0;
    handler = () => ({ status: 200, json: { items: [{ tracks: [{ track_number: "OLD-0001" }] }] } }); await syncMagento(hr(30, 5)); expect(calls.some((c) => c.url.includes("[value]=902&"))).toBe(false); expect(await shipments(o)).toEqual([]);
  });
});
