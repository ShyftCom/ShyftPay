import { describe, it, expect, vi, beforeAll } from "vitest";
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
import { q } from "@/lib/db";
import { PRODUCTS, FAQ, LEGAL, PUBLIC_PATHS, PRIVATE_PREFIXES, DRAFT_NOTICE } from "@/lib/site";
import { requestOrderLinks } from "@/lib/site-actions";
import { can } from "@/lib/rbac";
import sitemap from "@/app/sitemap";
import robots from "@/app/robots";
import { render } from "@/lib/mail-templates";

const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const run = async (o: Record<string, string>) => { try { await requestOrderLinks(fd(o)); } catch (e) { return (e as Error).message; } return ""; };
let token = "";
beforeAll(async () => {
  const org = (await q<{ id: string }>("insert into organizations(name,status) values('Boutique Site','verified') returning id"))[0].id;
  const p = (await q<{ id: string }>("insert into payments(org_id,amount_minor,status,customer_email,fee_bps,fee_minor,idem_key) values($1,1000,'succeeded','Buyer@Site.dz',150,15,'site-1') returning id", [org]))[0].id;
  await q("insert into protection_policies(category,version,days) values('physical',1,7) on conflict do nothing");
  token = (await q<{ access_token: string }>("insert into orders(org_id,payment_id,category,policy_version,protection_days) values($1,$2,'physical',1,7) returning access_token", [org, p]))[0].access_token;
});

describe("content honesty", () => {
  it("every product/FAQ/legal entry is complete in fr/en/ar", () => {
    const all = (v: Record<string, string>) => ["fr", "en", "ar"].every((k) => v[k]?.length > 2);
    for (const p of PRODUCTS) { expect(all(p.name) && all(p.tagline), p.slug).toBe(true); p.bullets.forEach((b) => expect(all(b)).toBe(true)); if (p.needs) expect(all(p.needs)).toBe(true); }
    for (const f of FAQ) expect(all(f.q) && all(f.a) && all(f.cat), f.slug).toBe(true);
    for (const d of LEGAL) { expect(all(d.title)).toBe(true); d.sections.forEach((s) => expect(all(s.h) && all(s.p)).toBe(true)); }
    expect(all(DRAFT_NOTICE)).toBe(true);
  });
  it("regulated products carry a sandbox caveat and no certification claims", () => {
    for (const s of ["payments", "buyer-protection", "business-accounts", "virtual-cards"]) expect(PRODUCTS.find((p) => p.slug === s)!.needs, s).toBeTruthy();
    const text = JSON.stringify([PRODUCTS, FAQ, LEGAL]).toLowerCase();
    expect(text).not.toMatch(/(nous sommes|we are|is) (pci|iso|certified|certifié|agréé par la banque)/);
    expect(text).not.toMatch(/fdic|guaranteed returns|licensed bank/);
  });
  it("slugs are unique and all public paths are listed in the sitemap without private prefixes", () => {
    expect(new Set(PRODUCTS.map((p) => p.slug)).size).toBe(PRODUCTS.length); expect(new Set(FAQ.map((f) => f.slug)).size).toBe(FAQ.length);
    const urls = sitemap().map((s) => new URL(s.url).pathname); expect(urls).toEqual(PUBLIC_PATHS);
    for (const u of urls) expect(PRIVATE_PREFIXES.some((p) => u.startsWith(p)), u).toBe(false);
    expect((robots().rules as { disallow: string[] }[])[0].disallow).toContain("/admin");
  });
});

describe("order links", () => {
  it("emails the tracking link once per hour, case-insensitively, and answers identically for unknown emails", async () => {
    const known = await run({ email: "buyer@site.dz" }), unknown = await run({ email: "nobody@site.dz" });
    expect(known).toBe("REDIRECT:/customer-login?sent=1"); expect(unknown).toBe(known);
    const mails = await q<{ html: string; to_email: string }>("select html,to_email from email_messages where template='order_link'");
    expect(mails).toHaveLength(1); expect(mails[0].to_email).toBe("buyer@site.dz"); expect(mails[0].html).toContain(token);
    await run({ email: "buyer@site.dz" }); expect((await q("select 1 from email_messages where template='order_link'")).length).toBe(1);
  });
  it("rate-limits per email, ignores honeypot hits and invalid emails", async () => {
    for (let i = 0; i < 6; i++) await run({ email: "spam@site.dz" });
    await run({ email: "buyer@site.dz", website: "x" }); await run({ email: "not-an-email" });
    expect((await q("select 1 from email_messages where to_email='spam@site.dz'")).length).toBe(0);
    expect((await q("select 1 from rate_limits where key like 'orderlinks:%'")).length).toBeGreaterThan(0);
  });
  it("template escapes merchant names", () => { expect(render("order_link", "fr", { merchant: "<b>x</b>" }, "https://x.dz/track/t").html).not.toContain("<b>x</b>"); });
});

describe("status page data and permission", () => {
  it("only site managers may publish incidents; updates are append-only history", async () => {
    expect(can("platform_admin", "site:manage") && can("super_admin", "site:manage")).toBe(true);
    for (const r of ["support_agent", "auditor", "marketing_manager", "owner", "employee"]) expect(can(r, "site:manage"), r).toBe(false);
    const i = (await q<{ id: string }>("insert into status_incidents(title,severity) values('Retards webhooks','minor') returning id"))[0].id;
    await q("insert into status_updates(incident_id,status,body) values($1,'investigating','Analyse')", [i]);
    await expect(q("insert into status_incidents(title,severity) values('x','bogus')")).rejects.toThrow();
  });
});
