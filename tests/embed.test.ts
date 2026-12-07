import { describe, it, expect, vi, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { q } from "@/lib/db";
import { createPayment } from "@/lib/payments";
import { normalizeOrigin, addOrigin, removeOrigin, listOrigins, originsForPayment, MAX_ORIGINS } from "@/lib/embed";
import { middleware } from "@/middleware";
import { GET as lookup } from "@/app/api/embed-origins/[id]/route";

describe("embed origin validation", () => {
  it("accepts clean https origins (and localhost in dev)", () => {
    expect(normalizeOrigin("https://shop.example.dz", false)).toBe("https://shop.example.dz"); expect(normalizeOrigin(" https://Shop.Example.dz:8443/ ", false)).toBe("https://shop.example.dz:8443");
    expect(normalizeOrigin("http://localhost:3200", true)).toBe("http://localhost:3200");
  });
  it("rejects wildcards, paths, http, IPs, credentials, bare hosts and junk", () => {
    for (const bad of ["*", "https://*.example.dz", "https://shop.example.dz/checkout", "http://shop.example.dz", "https://1.2.3.4", "https://user:pw@shop.example.dz", "https://shop.example.dz?x=1", "https://intranet", "javascript:alert(1)", "", "https://a b.dz", "https://" + "a".repeat(200) + ".dz"])
      expect(() => normalizeOrigin(bad, false), bad).toThrow();
    expect(() => normalizeOrigin("http://localhost:3200", false)).toThrow(); // http localhost only in development
  });
});
describe("per-merchant allowlist drives frame-ancestors", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("stores, de-duplicates, caps and removes origins", async () => {
    const org = (await q<{ id: string }>("insert into organizations(name,status) values('Embed Org','verified') returning id"))[0].id;
    expect(await addOrigin(org, "https://shop.example.dz")).toBe("https://shop.example.dz"); await addOrigin(org, "https://shop.example.dz/");
    expect(await listOrigins(org)).toEqual(["https://shop.example.dz"]);
    for (let i = 0; i < MAX_ORIGINS - 1; i++) await addOrigin(org, `https://s${i}.example.dz`);
    await expect(addOrigin(org, "https://one-too-many.example.dz")).rejects.toThrow(/Maximum/);
    await removeOrigin(org, "https://shop.example.dz"); expect(await listOrigins(org)).not.toContain("https://shop.example.dz");
  });
  it("lookup endpoint returns only the paying merchant's origins; unknown ids look empty", async () => {
    const org = (await q<{ id: string }>("insert into organizations(name,status) values('Embed Org 2','verified') returning id"))[0].id; await addOrigin(org, "https://boutique.example.dz");
    const pid = await createPayment(org, { amount: 100000, description: "t", email: "a@b.dz", idem: "embed-lookup" });
    expect(await originsForPayment(pid)).toEqual(["https://boutique.example.dz"]);
    const r = await lookup(new Request("http://x"), { params: Promise.resolve({ id: pid }) }); expect(await r.json()).toEqual({ origins: ["https://boutique.example.dz"] });
    expect(await (await lookup(new Request("http://x"), { params: Promise.resolve({ id: "00000000-0000-0000-0000-000000000000" }) })).json()).toEqual({ origins: [] });
    expect(await (await lookup(new Request("http://x"), { params: Promise.resolve({ id: "not-a-uuid" }) })).json()).toEqual({ origins: [] });
  });
  const id = "11111111-1111-1111-1111-111111111111";
  const fa = (res: Response) => res.headers.get("content-security-policy")!.split("; ").find((d) => d.startsWith("frame-ancestors"))!;
  it("middleware: embed page may be framed by the allowlist plus self", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ origins: ["https://boutique.example.dz", "*", "https://evil.dz/x"] }))));
    expect(fa(await middleware(new NextRequest(`http://localhost/embed/pay/${id}`)))).toBe("frame-ancestors 'self' https://boutique.example.dz");
  });
  it("middleware fails closed: no origins, lookup error or bad id => self only; other pages untouched", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ origins: [] }))));
    expect(fa(await middleware(new NextRequest(`http://localhost/embed/pay/${id}`)))).toBe("frame-ancestors 'self'");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    expect(fa(await middleware(new NextRequest(`http://localhost/embed/pay/${id}`)))).toBe("frame-ancestors 'self'");
    expect(fa(await middleware(new NextRequest("http://localhost/embed/pay/not-an-id")))).toBe("frame-ancestors 'self'");
    expect(fa(await middleware(new NextRequest("http://localhost/pricing")))).toBe("frame-ancestors 'self'");
  });
});
