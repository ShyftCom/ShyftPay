import { describe, it, expect, beforeAll, afterAll } from "vitest";
import http from "node:http";
import { q } from "@/lib/db";
import { createApiKey, revokeApiKey, rollApiKey } from "@/lib/apikeys";
import { isPrivateIp, validateWebhookUrl, signatureHeader, verifySignature, createEndpoint, rotateEndpointSecret, attempt, emitEvent, MAX_ATTEMPTS } from "@/lib/webhooks";
import { decrypt } from "@/lib/crypto";
import { confirmPayment } from "@/lib/payments";
import { POST as createPay, GET as listPay } from "@/app/api/v1/payments/route";
import { GET as getPay } from "@/app/api/v1/payments/[id]/route";
import { POST as refundPay } from "@/app/api/v1/payments/[id]/refunds/route";

let orgA: string, orgB: string; const U = "00000000-0000-0000-0000-0000000000aa";
const P = { params: Promise.resolve({}) };
const req = (key: string | null, method: string, url: string, body?: unknown, h: Record<string, string> = {}) =>
  new Request(`http://localhost${url}`, { method, body: body ? JSON.stringify(body) : undefined, headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...h } });
beforeAll(async () => {
  orgA = (await q<{ id: string }>("insert into organizations(name,status) values('A','verified') returning id"))[0].id;
  orgB = (await q<{ id: string }>("insert into organizations(name,status) values('B','verified') returning id"))[0].id;
  await q("insert into protection_policies(category,version,days) values('physical',1,7) on conflict do nothing");
});

describe("SSRF policy", () => {
  it("classifies private/special addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fe80::1", "fc00::1", "fd12::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "64:ff9b::1"]) expect(isPrivateIp(ip), ip).toBe(true);
    for (const ip of ["8.8.8.8", "1.1.1.1", "172.32.0.1", "2606:4700:4700::1111"]) expect(isPrivateIp(ip), ip).toBe(false);
  });
  it("rejects dangerous webhook URLs", async () => {
    for (const u of ["http://example.com/x", "https://user:pw@example.com/", "ftp://example.com", "https://169.254.169.254/latest", "https://10.0.0.5/", "https://[::1]/", "https://127.0.0.1/", "http://localhost:3000/x", "not a url"]) await expect(validateWebhookUrl(u), u).rejects.toThrow();
  });
});
describe("signatures", () => {
  it("verifies, rejects tamper/replay/wrong secret, supports rotation overlap", () => {
    const body = '{"id":"evt_1"}', now = 1_700_000_000_000, h = signatureHeader(["whsec_new", "whsec_old"], body, 1_700_000_000);
    expect(verifySignature(h, body, "whsec_new", 300, now)).toBe(true);
    expect(verifySignature(h, body, "whsec_old", 300, now)).toBe(true);
    expect(verifySignature(h, body + " ", "whsec_new", 300, now)).toBe(false);
    expect(verifySignature(h, body, "whsec_other", 300, now)).toBe(false);
    expect(verifySignature(h, body, "whsec_new", 300, now + 301_000)).toBe(false);
  });
});
describe("api keys", () => {
  it("stores only a hash, enforces scopes, revoke, expiry and roll", async () => {
    const k = await createApiKey({ orgId: orgA, userId: U, name: "main", kind: "secret" });
    expect(k.secret).toMatch(/^sk_test_/);
    const row = (await q<Record<string, unknown>>("select * from api_keys where id=$1", [k.id]))[0];
    expect(JSON.stringify(row)).not.toContain(k.secret.slice(10));
    const ro = await createApiKey({ orgId: orgA, userId: U, name: "ro", kind: "restricted", scopes: ["payments:read"] });
    expect((await createPay(req(ro.secret, "POST", "/api/v1/payments", { amount: 5000 }), P)).status).toBe(403);
    expect((await listPay(req(ro.secret, "GET", "/api/v1/payments"), P)).status).toBe(200);
    expect((await listPay(req(null, "GET", "/api/v1/payments"), P)).status).toBe(401);
    expect((await listPay(req("sk_test_" + "x".repeat(32), "GET", "/api/v1/payments"), P)).status).toBe(401);
    await revokeApiKey(orgA, ro.id);
    expect((await listPay(req(ro.secret, "GET", "/api/v1/payments"), P)).status).toBe(401);
    const rolled = await rollApiKey(orgA, U, k.id);
    expect((await listPay(req(k.secret, "GET", "/api/v1/payments"), P)).status).toBe(200); // grace period
    expect((await listPay(req(rolled.secret, "GET", "/api/v1/payments"), P)).status).toBe(200);
    await q("update api_keys set expires_at=now()-interval '1 second' where id=$1", [k.id]);
    expect((await listPay(req(k.secret, "GET", "/api/v1/payments"), P)).status).toBe(401);
  });
});
describe("payments API", () => {
  let keyA: string, keyB: string;
  beforeAll(async () => { keyA = (await createApiKey({ orgId: orgA, userId: U, name: "key-a", kind: "secret" })).secret; keyB = (await createApiKey({ orgId: orgB, userId: U, name: "key-b", kind: "secret" })).secret; });
  it("creates, is idempotent, rejects reuse with different params, validates input", async () => {
    const r1 = await createPay(req(keyA, "POST", "/api/v1/payments", { amount: 12345, description: "x" }, { "idempotency-key": "k-1" }), P);
    expect(r1.status).toBe(201); const p1 = await r1.json(); expect(p1.checkout_url).toContain(p1.id); expect(p1.amount).toBe(12345);
    const r2 = await createPay(req(keyA, "POST", "/api/v1/payments", { amount: 12345, description: "x" }, { "idempotency-key": "k-1" }), P);
    expect(r2.status).toBe(200); expect((await r2.json()).id).toBe(p1.id);
    expect((await createPay(req(keyA, "POST", "/api/v1/payments", { amount: 999 }, { "idempotency-key": "k-1" }), P)).status).toBe(409);
    expect((await createPay(req(keyA, "POST", "/api/v1/payments", { amount: 1.5 }), P)).status).toBe(400);
    expect((await createPay(req(keyA, "POST", "/api/v1/payments", { amount: 5000, org_id: "x" }), P)).status).toBe(400); // mass assignment blocked (strict)
    expect((await createPay(new Request("http://localhost/api/v1/payments", { method: "POST", body: "{bad", headers: { authorization: `Bearer ${keyA}` } }), P)).status).toBe(400);
  });
  it("isolates tenants (404, not 403)", async () => {
    const p = await (await createPay(req(keyA, "POST", "/api/v1/payments", { amount: 7000 }), P)).json();
    expect((await getPay(req(keyB, "GET", `/api/v1/payments/${p.id}`), { params: Promise.resolve({ id: p.id }) })).status).toBe(404);
    expect((await getPay(req(keyA, "GET", `/api/v1/payments/${p.id}`), { params: Promise.resolve({ id: p.id }) })).status).toBe(200);
    const bList = await (await listPay(req(keyB, "GET", "/api/v1/payments"), P)).json(); expect(bList.data.find((x: { id: string }) => x.id === p.id)).toBeUndefined();
  });
  it("refunds require idempotency key and respect limits", async () => {
    const p = await (await createPay(req(keyA, "POST", "/api/v1/payments", { amount: 10000 }), P)).json();
    await confirmPayment(p.id, "0000000000000001");
    const call = (b: unknown, idem?: string) => refundPay(req(keyA, "POST", `/api/v1/payments/${p.id}/refunds`, b, idem ? { "idempotency-key": idem } : {}), { params: Promise.resolve({ id: p.id }) });
    expect((await call({ amount: 100 })).status).toBe(400);
    expect((await call({ amount: 4000 }, "r1")).status).toBe(201);
    expect((await call({ amount: 4000 }, "r1")).status).toBe(201); // replay, no double refund
    expect((await call({ amount: 7000 }, "r2")).status).toBe(422);
    expect(Number((await q<{ r: string }>("select refunded_minor r from payments where id=$1", [p.id]))[0].r)).toBe(4000);
  });
  it("logs requests without secrets", async () => {
    const rows = await q<{ path: string; status: number }>("select path,status from api_requests where org_id=$1", [orgA]);
    expect(rows.length).toBeGreaterThan(3); expect(JSON.stringify(rows)).not.toContain("sk_test_");
  });
});
describe("webhook delivery", () => {
  let srv: http.Server, port: number; const got: { sig: string; body: string }[] = []; let mode: "ok" | "fail" = "ok";
  beforeAll(async () => {
    process.env.WEBHOOK_ALLOW_LOOPBACK = "1";
    srv = http.createServer((rq, rs) => { let b = ""; rq.on("data", (c) => (b += c)); rq.on("end", () => { got.push({ sig: String(rq.headers["shyftpay-signature"]), body: b }); rs.statusCode = mode === "ok" ? 200 : 500; rs.end(); }); });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r)); port = (srv.address() as { port: number }).port;
  });
  afterAll(() => { srv.close(); delete process.env.WEBHOOK_ALLOW_LOOPBACK; });
  it("outbox creates deliveries on payment success; signed delivery verifies; retries then dead-letters; manual retry", async () => {
    const ep = await createEndpoint(orgA, `http://127.0.0.1:${port}/hook`, ["payment.succeeded"]);
    const other = await createEndpoint(orgA, `http://127.0.0.1:${port}/other`, ["refund.created"]);
    const pid = (await q<{ id: string }>("insert into payments(org_id,amount_minor,status,fee_bps,fee_minor) values($1,5000,'requires_payment_method',150,75) returning id", [orgA]))[0].id;
    await confirmPayment(pid, "0000000000000001");
    const dels = await q<{ id: string; endpoint_id: string }>("select d.id,d.endpoint_id from webhook_deliveries d join webhook_events e on e.id=d.event_id where e.type='payment.succeeded' and e.payload->'data'->'object'->>'id'=$1", [pid]);
    expect(dels.map((d) => d.endpoint_id)).toContain(ep.id); expect(dels.map((d) => d.endpoint_id)).not.toContain(other.id);
    const d = dels.find((x) => x.endpoint_id === ep.id)!;
    expect(await attempt(d.id)).toBe("succeeded");
    const last = got[got.length - 1]; expect(verifySignature(last.sig, last.body, ep.secret)).toBe(true);
    expect(JSON.parse(last.body).data.object.status).toBe("succeeded");
    // failure path
    mode = "fail"; const evt = await emitEvent(orgA, "ping", {}, undefined, ep.id);
    const fd = (await q<{ id: string }>("select id from webhook_deliveries where event_id=$1", [evt]))[0].id;
    for (let i = 1; i < MAX_ATTEMPTS; i++) { expect(await attempt(fd)).toBe("retry"); }
    const st = (await q<{ next_attempt_at: string; attempts: number }>("select next_attempt_at,attempts from webhook_deliveries where id=$1", [fd]))[0];
    expect(st.attempts).toBe(MAX_ATTEMPTS - 1); expect(new Date(st.next_attempt_at).getTime()).toBeGreaterThan(Date.now() + 3600_000); // exponential backoff
    expect(await attempt(fd)).toBe("dead");
    expect(await attempt(fd)).toBeNull(); // dead-letter is terminal
    mode = "ok"; const { retryDelivery } = await import("@/lib/webhooks"); await retryDelivery(orgA, fd);
    expect(await attempt(fd)).toBe("succeeded");
  });
  it("rotation signs with both secrets during overlap", async () => {
    const ep = await createEndpoint(orgA, `http://127.0.0.1:${port}/rot`, ["ping"]);
    const ns = await rotateEndpointSecret(orgA, ep.id);
    const evt = await emitEvent(orgA, "ping", {}, undefined, ep.id);
    const id = (await q<{ id: string }>("select id from webhook_deliveries where event_id=$1", [evt]))[0].id;
    await attempt(id); const last = got[got.length - 1];
    expect(verifySignature(last.sig, last.body, ns)).toBe(true); expect(verifySignature(last.sig, last.body, ep.secret)).toBe(true);
    const row = (await q<{ secret_enc: string }>("select secret_enc from webhook_endpoints where id=$1", [ep.id]))[0]; expect(row.secret_enc).not.toContain(ns); expect(decrypt(row.secret_enc)).toBe(ns);
  });
  it("blocks delivery to private addresses at send time even if loopback flag is off", async () => {
    delete process.env.WEBHOOK_ALLOW_LOOPBACK;
    const ep = await q<{ id: string }>("insert into webhook_endpoints(org_id,url,events,secret_enc) values($1,$2,'{*}',$3) returning id", [orgA, `http://127.0.0.1:${port}/x`, (await import("@/lib/crypto")).encrypt("whsec_x")]);
    const evt = await emitEvent(orgA, "ping", {}, undefined, ep[0].id);
    const id = (await q<{ id: string }>("select id from webhook_deliveries where event_id=$1", [evt]))[0].id;
    const before = got.length; expect(await attempt(id)).toBe("retry"); expect(got.length).toBe(before);
    expect((await q<{ error: string }>("select error from webhook_deliveries where id=$1", [id]))[0].error).toMatch(/blocked|HTTP|ECONN/i);
  });
});
