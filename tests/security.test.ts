import { describe, it, expect, vi, beforeAll } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { q } from "@/lib/db";
import { safeNext } from "@/lib/redirect";
import { checkEnv } from "@/lib/env";
import { redact } from "@/lib/log";
import { hit, resetLimit } from "@/lib/ratelimit";
import { audit, verifyAuditChain } from "@/lib/audit";
import { inbox } from "@/lib/support";
import { exportReport } from "@/lib/reports";
import { parseRange } from "@/lib/analytics";
import { can, PLATFORM_ROLES, MERCHANT_ROLES } from "@/lib/rbac";
import { POST as ticketPost } from "@/app/api/support/ticket/route";
import { POST as replyPost } from "@/app/api/support/reply/route";
import { POST as kybUpload } from "@/app/api/kyb/upload/route";

const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const SRC = walk("src").filter((f) => /\.(ts|tsx)$/.test(f)); const read = (f: string) => readFileSync(f, "utf8");

describe("HTTP hardening", () => {
  it("production headers: strict CSP (no eval), HSTS preload, framing, isolation", async () => {
    const prev = process.env.NODE_ENV; vi.stubEnv("NODE_ENV", "production"); vi.resetModules();
    // @ts-expect-error plain-JS config module has no type declarations
    const { default: cfg } = await import("../next.config.mjs"); const h = Object.fromEntries((await cfg.headers!())[0].headers.map((x: { key: string; value: string }) => [x.key, x.value]));
    expect(h["Content-Security-Policy"]).not.toContain("unsafe-eval"); expect(h["Content-Security-Policy"]).toContain("object-src 'none'"); expect(h["Content-Security-Policy"]).toContain("upgrade-insecure-requests"); expect(h["Content-Security-Policy"]).toContain("frame-ancestors 'self'"); expect(h["Content-Security-Policy"]).not.toContain("ws:");
    expect(h["Strict-Transport-Security"]).toMatch(/max-age=63072000.*includeSubDomains.*preload/); expect(h["X-Frame-Options"]).toBe("SAMEORIGIN"); expect(h["X-Content-Type-Options"]).toBe("nosniff"); expect(h["Cross-Origin-Opener-Policy"]).toBe("same-origin"); expect(h["Referrer-Policy"]).toBeTruthy(); expect(cfg.poweredByHeader).toBe(false); expect(cfg.output).toBe("standalone");
    vi.unstubAllEnvs(); vi.resetModules(); void prev;
  });
  it("session cookie is HttpOnly, SameSite=Lax, Secure in production, __Host- prefixed", () => {
    const a = read("src/lib/auth.ts"); expect(a).toMatch(/httpOnly: true/); expect(a).toMatch(/sameSite: "lax"/); expect(a).toMatch(/secure: process\.env\.NODE_ENV === "production"/); expect(a).toContain("__Host-sp_session");
  });
  it("open redirects are impossible for post-action destinations", () => {
    for (const bad of ["https://evil.com", "//evil.com", "/\\evil.com", "javascript:alert(1)", "/admin/../../x", "/unknown/path", "/admin\n/x", "/" + "a".repeat(300), "", null, undefined, 5]) expect(safeNext(bad), String(bad)).toBe("/security");
    expect(safeNext("/admin/support/abc-123")).toBe("/admin/support/abc-123"); expect(safeNext("/dashboard")).toBe("/dashboard"); expect(safeNext("/dashboard/cards/x", "/", ["admin"])).toBe("/");
  });
  it("state-changing route handlers refuse requests without a same-origin Origin header (CSRF)", async () => {
    const mk = (origin?: string) => new Request("http://localhost:3000/api/x", { method: "POST", headers: { host: "localhost:3000", ...(origin ? { origin } : {}) }, body: new FormData() });
    for (const h of [ticketPost, replyPost, kybUpload]) { expect((await h(mk())).status).toBe(403); expect((await h(mk("https://evil.example"))).status).toBe(403); expect((await h(mk("http://localhost:3001"))).status).toBe(403); }
  });
  it("dev-only endpoints 404 in production", () => {
    for (const f of ["src/app/dev/mail/page.tsx", "src/app/dev/mail/[id]/page.tsx", "src/app/dev/mail/[id]/raw/route.ts", "src/app/api/sandbox/webhook-sink/route.ts", "src/app/api/sandbox-issuer/reveal/[token]/route.ts"]) expect(read(f), f).toMatch(/NODE_ENV === "production"/);
  });
});

describe("injection & data handling", () => {
  it("search and filter inputs are parameterised (classic payloads change nothing)", async () => {
    const org = (await q<{ id: string }>("insert into organizations(name) values('Inj') returning id"))[0].id;
    for (const payload of ["'; drop table tickets; --", "\" OR 1=1 --", "x' UNION SELECT password_hash FROM users --", "%' OR ''='", "\\"]) {
      await expect(inbox({ q: payload })).resolves.toBeDefined(); await expect(exportReport({ id: "00000000-0000-0000-0000-0000000000aa", role: "owner", orgId: org, kind: "merchant" }, "sales", parseRange({}).range, "csv", { q: payload })).resolves.toBeDefined();
    }
    expect((await q("select 1 from tickets limit 1")).length).toBeGreaterThanOrEqual(0); expect((await q("select to_regclass('users') t"))[0]).toBeTruthy();
  });
  it("source tree has no dangerous sinks or hard-coded secrets", () => {
    const allowInner = new Set(["src/app/security/setup/page.tsx", "src/app/dashboard/links/page.tsx", "src/app/layout.tsx"]); // server-generated QR SVG, and the layout's constant theme-init script (no user data)
    for (const f of SRC) { const c = read(f); const rel = f.replace(/\\/g, "/");
      if (c.includes("dangerouslySetInnerHTML")) expect(allowInner.has(rel), `${rel} uses dangerouslySetInnerHTML`).toBe(true);
      expect(/\beval\(|new Function\(|child_process|\.innerHTML\s*=/.test(c), `${rel} dangerous sink`).toBe(false);
      expect(/-----BEGIN (RSA |EC )?PRIVATE KEY-----|sk_live_|AKIA[0-9A-Z]{16}|xox[baprs]-/.test(c), `${rel} secret-like literal`).toBe(false);
      if (rel.startsWith("src/lib/")) expect(/Math\.random\(\)/.test(c), `${rel} Math.random in security-sensitive lib`).toBe(false); }
  });
  it("logger redacts keys, tokens, emails, long numbers", () => {
    const s = redact("key sk_test_abcDEF123_-xyz whsec_ABC123 Bearer eyJhbGci.o.p mail a.b@c.dz card 1234567890123456 password=hunter2 " + "a".repeat(64));
    expect(s).not.toMatch(/sk_test_abc|whsec_ABC|eyJhbGci|a\.b@c\.dz|1234567890123456|hunter2/); expect(s).toContain("sk_***"); expect(s).toContain("***@***");
  });
});

describe("rate limiting (database-backed)", () => {
  it("admits `max` calls per window, isolates keys, can be reset", async () => {
    const k = `t:${Math.random()}`; const r: boolean[] = []; for (let i = 0; i < 7; i++) r.push(await hit(k, 5, 60_000)); expect(r).toEqual([true, true, true, true, true, false, false]);
    expect(await hit(`${k}:other`, 5, 60_000)).toBe(true); await resetLimit(k); expect(await hit(k, 5, 60_000)).toBe(true);
  });
});

describe("tamper-evident audit log", () => {
  it("detects edited and removed rows; chain is verifiable end to end", async () => {
    for (let i = 0; i < 5; i++) await audit({ action: "sec.test", resource: "t", resourceId: String(i), meta: { i } }); expect((await verifyAuditChain()).ok).toBe(true);
    await expect(q("update audit_logs set action='x'")).rejects.toThrow(/immutable/); await expect(q("delete from audit_logs")).rejects.toThrow(/immutable/);
    await q("alter table audit_logs disable trigger al_immutable"); // simulate a privileged attacker bypassing the guard
    const id = (await q<{ id: string }>("select id from audit_logs where action='sec.test' order by id desc limit 1 offset 2"))[0].id;
    await q("update audit_logs set resource_id='tampered' where id=$1", [id]); const v1 = await verifyAuditChain(); expect(v1.ok).toBe(false); expect(v1.firstBroken?.why).toBe("bad hash"); await q("update audit_logs set resource_id=$2 where id=$1", [id, "2"]);
    const mid = (await q<{ id: string }>("select id from audit_logs where action='sec.test' order by id desc limit 1 offset 1"))[0].id; await q("delete from audit_logs where id=$1", [mid]); const v2 = await verifyAuditChain(); expect(v2.ok).toBe(false); expect(v2.firstBroken?.why).toBe("broken link");
    await q("alter table audit_logs enable trigger al_immutable");
  });
});

describe("production configuration is fail-fast", () => {
  const good = { NODE_ENV: "production", DATABASE_URL: "postgres://app@db.internal:5432/shyftpay?sslmode=require", APP_ENC_KEY: Buffer.alloc(32, 9).toString("base64"), APP_ORIGIN: "https://pay.example.dz", EMAIL_PROVIDER: "brevo", EMAIL_WEBHOOK_SECRET: "s" };
  it("accepts a sound production config", () => { const r = checkEnv(good); expect(r.errors).toEqual([]); expect(r.ok).toBe(true); expect(r.warnings.length).toBeGreaterThan(0); });
  it("rejects missing/weak/dangerous settings", () => {
    const bad = (o: Record<string, string | undefined>) => checkEnv({ ...good, ...o }).errors.join("|");
    expect(bad({ DATABASE_URL: undefined })).toMatch(/DATABASE_URL/); expect(bad({ APP_ENC_KEY: undefined })).toMatch(/APP_ENC_KEY/); expect(bad({ APP_ENC_KEY: Buffer.alloc(16).toString("base64") })).toMatch(/32-byte/); expect(bad({ APP_ORIGIN: "http://pay.example.dz" })).toMatch(/https/); expect(bad({ APP_ORIGIN: "https://localhost:3000" })).toMatch(/APP_ORIGIN/);
    for (const k of ["SEED_PASSWORD", "WEBHOOK_ALLOW_LOOPBACK", "PG_PATH"]) expect(bad({ [k]: "1" })).toContain(k); for (const [k, v] of [["BANKING_PROVIDER", "sandbox"], ["CARD_ISSUER", "sandbox"], ["EMAIL_PROVIDER", "sandbox"], ["SCREENING_PROVIDER", "sandbox"]]) expect(bad({ [k]: v })).toMatch(/sandbox/);
    expect(checkEnv({ NODE_ENV: "development" }).ok).toBe(true);
  });
});

describe("authorization model invariants", () => {
  it("merchant roles never reach staff capabilities; no single role can bypass financial maker-checker", () => {
    for (const r of MERCHANT_ROLES.filter((x) => x !== "marketing_manager")) for (const p of ["admin:access", "flags:manage", "audit:read", "risk:configure", "banking:admin", "analytics:export", "support:handle", "kyb:review"] as const) expect(can(r, p), `${r} must not have ${p}`).toBe(false);
    for (const r of PLATFORM_ROLES) for (const p of ["payments:refund", "settlements:request", "transfers:create", "transfers:approve", "cards:approve", "reports:pii"] as const) expect(can(r, p), `${r} must not have merchant-side ${p}`).toBe(false);
    expect(can("support_agent", "support:sensitive")).toBe(false); expect(can("support_agent", "support:manage")).toBe(false); expect(can("auditor", "settlements:confirm")).toBe(false); expect(can("finance_admin", "flags:manage")).toBe(false);
  });
});
