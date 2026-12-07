import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { buildCsp, THEME_SCRIPT_HASH } from "@/lib/csp";
import { middleware, config } from "@/middleware";

describe("CSP nonces", () => {
  it("production policy: nonce + strict-dynamic, no unsafe-inline/eval for scripts", () => {
    const c = buildCsp("abc123", true), script = c.split("; ").find((d) => d.startsWith("script-src"))!;
    expect(script).toContain("'nonce-abc123'"); expect(script).toContain("'strict-dynamic'"); expect(script).not.toContain("unsafe-inline"); expect(script).not.toContain("unsafe-eval");
    for (const d of ["object-src 'none'", "frame-ancestors 'self'", "base-uri 'self'", "form-action 'self'", "upgrade-insecure-requests"]) expect(c).toContain(d);
    expect(buildCsp("x", false)).toContain("'unsafe-eval'"); // dev only (React refresh)
  });
  it("the allowed inline theme script hash matches src/app/layout.tsx exactly (no drift)", () => {
    const m = /const themeInit = `([^`]*)`;/.exec(readFileSync("src/app/layout.tsx", "utf8")); expect(m).toBeTruthy();
    expect(THEME_SCRIPT_HASH).toBe("sha256-" + createHash("sha256").update(m![1]).digest("base64"));
  });
  it("middleware issues a fresh nonce per request and forwards the same policy to the app", async () => {
    const a = await middleware(new NextRequest("http://localhost/pricing")), b = await middleware(new NextRequest("http://localhost/pricing"));
    const na = /'nonce-([^']+)'/.exec(a.headers.get("content-security-policy")!)![1], nb = /'nonce-([^']+)'/.exec(b.headers.get("content-security-policy")!)![1];
    expect(na).not.toBe(nb); expect(na.length).toBeGreaterThan(20);
    expect(a.headers.get("x-middleware-request-content-security-policy")).toBe(a.headers.get("content-security-policy")); expect(a.headers.get("x-middleware-request-x-nonce")).toBe(na);
  });
  it("matcher skips static assets and API routes", () => {
    const re = new RegExp("^" + (config.matcher[0].source as string) + "$"); for (const p of ["/", "/pricing", "/dashboard/team", "/invite/abc"]) expect(re.test(p), p).toBe(true);
    for (const p of ["/api/health", "/_next/static/x.js", "/_next/image", "/favicon.ico"]) expect(re.test(p), p).toBe(false);
  });
});
