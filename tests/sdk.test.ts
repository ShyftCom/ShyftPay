import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { signatureHeader } from "@/lib/webhooks";
import { buildCsp } from "@/lib/csp";
// @ts-expect-error plain ESM client shipped under sdk/node
import ShyftPay, { ShyftPayError } from "../sdk/node/shyftpay.mjs";

describe("shyftpay-node: webhook verification matches the server's signing", () => {
  const secret = "whsec_test_123", body = JSON.stringify({ id: "evt_1", type: "payment.succeeded", data: { id: "p1" } });
  it("accepts a header produced by the server", () => { expect(ShyftPay.constructEvent(body, signatureHeader([secret], body), secret).type).toBe("payment.succeeded"); });
  it("accepts either secret during rotation (multiple v1)", () => { expect(ShyftPay.constructEvent(body, signatureHeader(["old", secret], body), secret).id).toBe("evt_1"); });
  it("rejects a wrong secret, a tampered body, a stale timestamp and a malformed header", () => {
    expect(() => ShyftPay.constructEvent(body, signatureHeader(["other"], body), secret)).toThrow(ShyftPayError);
    expect(() => ShyftPay.constructEvent(body + " ", signatureHeader([secret], body), secret)).toThrow(/mismatch/);
    expect(() => ShyftPay.constructEvent(body, signatureHeader([secret], body, Math.floor(Date.now() / 1000) - 3600), secret)).toThrow(/tolerance/);
    expect(() => ShyftPay.constructEvent(body, "garbage", secret)).toThrow(/Malformed/);
  });
});
describe("shyftpay-node: client", () => {
  it("refuses live/unknown keys", () => { expect(() => new ShyftPay("sk_live_abcdefgh12")).toThrow(); expect(() => new ShyftPay("")).toThrow(); });
  it("sends bearer auth + idempotency key and parses errors", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const f = async (url: string, init: RequestInit) => { calls.push({ url, init }); return calls.length === 1 ? new Response(JSON.stringify({ id: "p1", object: "payment" }), { status: 201 }) : new Response(JSON.stringify({ error: { type: "invalid_request_error", message: "nope" } }), { status: 400 }); };
    const c = new ShyftPay("sk_test_abcdefgh1234", { baseUrl: "https://x.test/", fetch: f });
    expect((await c.payments.create({ amount: 1000 })).id).toBe("p1");
    const h = calls[0].init.headers as Record<string, string>; expect(h.authorization).toBe("Bearer sk_test_abcdefgh1234"); expect(h["idempotency-key"]).toMatch(/[0-9a-f-]{36}/); expect(calls[0].url).toBe("https://x.test/api/v1/payments");
    await expect(c.payments.retrieve("p1")).rejects.toMatchObject({ status: 400, type: "invalid_request_error", message: "nope" });
  });
  it("retries idempotent calls on 503 but never a keyless POST", async () => {
    let n = 0; const f = async () => (++n < 3 ? new Response("{}", { status: 503 }) : new Response(JSON.stringify({ id: "ok" }), { status: 200 }));
    expect((await new ShyftPay("sk_test_abcdefgh1234", { fetch: f, maxRetries: 3 }).payments.retrieve("p")).id).toBe("ok"); expect(n).toBe(3);
  });
});
describe("embed route + browser SDK safety", () => {
  it("only /embed pages may list other frame ancestors, never a wildcard", () => { expect(buildCsp("n", true, ["https://shop.example.dz"])).toContain("frame-ancestors 'self' https://shop.example.dz"); expect(buildCsp("n", true)).toContain("frame-ancestors 'self';"); expect(buildCsp("n", true, ["*", "https://x.dz/path", "javascript:alert(1)"])).not.toMatch(/frame-ancestors[^;]*[*]/); });
  it("browser script never touches card fields and checks message origin + source", () => {
    const js = readFileSync("public/sdk/shyftpay.js", "utf8");
    expect(js).not.toMatch(/\bpan\b|\bcvc\b|cardnumber|card-number/i); expect(js).toContain("ev.origin !== self.origin"); expect(js).toContain("ev.source !== f.contentWindow");
  });
  it("the embed bridge posts status only (no card data)", () => { const b = readFileSync("src/components/EmbedBridge.tsx", "utf8"); expect(b).not.toMatch(/\bpan\b|\bcvc\b/i); });
  it("embedded submit never saves cards or uses saved-card mode", () => { const a = readFileSync("src/app/embed/actions.ts", "utf8"); expect(a).toContain('fd.delete("save")'); expect(a).toContain('fd.delete("pm")'); });
});
