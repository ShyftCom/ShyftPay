import { describe, it, expect, beforeAll, vi } from "vitest";
const redirects: string[] = [];
vi.mock("next/navigation", () => ({ redirect: (u: string) => { redirects.push(u); throw new Error("REDIRECT"); } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }), headers: async () => new Headers({ "x-forwarded-for": "9.9.9.9" }) }));
import { q } from "@/lib/db";
import { createPayment, confirmPayment } from "@/lib/payments";
import { luhn, detectScheme, validateCard, CardError, maskedLabel, type CardInput } from "@/lib/cardmeta";
import { loadPaymentDetail } from "@/lib/paymentview";
import { redact } from "@/lib/log";
import { paymentObject } from "@/lib/serialize";
import { pay } from "@/app/actions";

let org: string, org2: string;
const card = (o: Partial<CardInput> & { email?: string } = {}) => ({ pan: "4242 4242 4242 4242", expMonth: 12, expYear: 2034, cvc: "737", scheme: "visa" as const, name: "Amine Benali", email: "buyer@card.dz", country: "DZ", postal: "16000", ...o });
const mk = async (o = org) => createPayment(o, { amount: 250000, description: "Commande #1" });
beforeAll(async () => {
  org = (await q<{ id: string }>("insert into organizations(name,status) values('Boutique Carte','verified') returning id"))[0].id; org2 = (await q<{ id: string }>("insert into organizations(name,status) values('Autre','verified') returning id"))[0].id;
});

describe("card validation", () => {
  it("Luhn, scheme detection and expiry/CVC rules", () => {
    expect(luhn("4242424242424242") && luhn("5555555555554444") && luhn("6280000000000008")).toBe(true); expect(luhn("4242424242424241")).toBe(false); expect(luhn("abcd")).toBe(false);
    expect(detectScheme("4242424242424242")).toBe("visa"); expect(detectScheme("5555555555554444")).toBe("mastercard"); expect(detectScheme("2223000048400011")).toBe("mastercard"); expect(detectScheme("6280000000000008")).toBeNull();
    expect(validateCard(card()).brand).toBe("visa"); expect(validateCard(card({ pan: "6280 0000 0000 0008", scheme: "cib" })).brand).toBe("cib");
    const bad = (o: Partial<CardInput>) => expect(() => validateCard(card(o), new Date("2026-06-01"))).toThrow(CardError);
    bad({ pan: "4242424242424241" }); bad({ scheme: "mastercard" }); bad({ expMonth: 13 }); bad({ expMonth: 5, expYear: 2026 }); bad({ expYear: 2099 }); bad({ cvc: "12" }); bad({ cvc: "12a" });
    expect(() => validateCard(card({ expMonth: 6, expYear: 26 }), new Date("2026-06-15"))).not.toThrow(); // current month is still valid; 2-digit years accepted
    for (const m of ["Numéro de carte invalide", "Carte expirée"]) expect(m).not.toMatch(/\d{4}/);
  });
});

describe("checkout stores only masked data", () => {
  it("keeps brand, last4, expiry and a keyed fingerprint; never the PAN, CVC or name — in any table", async () => {
    const id = await mk(); expect(await confirmPayment(id, card())).toBe("succeeded");
    const p = (await q<Record<string, unknown>>("select * from payments where id=$1", [id]))[0];
    expect(p).toMatchObject({ card_brand: "visa", card_last4: "4242", card_exp_month: 12, card_exp_year: 2034, billing_country: "DZ", billing_postal: "16000", customer_email: "buyer@card.dz" });
    expect(String(p.card_fingerprint)).toMatch(/^[0-9a-f]{32}$/);
    for (const [tbl] of [["payments"], ["audit_logs"], ["email_messages"], ["webhook_events"], ["journal_entries"], ["journal_lines"], ["orders"]]) {
      const rows = await q<{ t: string }>(`select t::text from ${tbl} t`).catch(() => []);
      for (const r of rows) { expect(r.t, tbl).not.toContain("4242424242424242"); expect(r.t, tbl).not.toContain("4242 4242 4242 4242"); expect(r.t, tbl).not.toContain("Amine Benali"); expect(r.t, `${tbl} cvc`).not.toMatch(/\b737\b/); }
    }
  });
  it("fingerprint is stable per card and distinct across cards; receipt shows brand and last 4", async () => {
    const a = await mk(), b = await mk(), c = await mk(); await confirmPayment(a, card({ email: "r@card.dz" })); await confirmPayment(b, card()); await confirmPayment(c, card({ pan: "5555 5555 5555 4444", scheme: "mastercard" }));
    const fp = async (i: string) => (await q<{ f: string }>("select card_fingerprint f from payments where id=$1", [i]))[0].f;
    expect(await fp(a)).toBe(await fp(b)); expect(await fp(a)).not.toBe(await fp(c));
    expect((await q("select 1 from email_messages where template='payment_receipt' and html like '%Visa •••• 4242%'")).length).toBeGreaterThan(0);
    expect((await q<{ b: string; l: string }>("select card_brand b, card_last4 l from payments where id=$1", [c]))[0]).toEqual({ b: "mastercard", l: "4444" });
  });
  it("sandbox rejects real-looking numbers without storing anything; declined card is recorded and can be retried", async () => {
    const id = await mk(); await expect(confirmPayment(id, card({ pan: "4111 1111 1111 1111" }))).rejects.toThrow(/Sandbox/);
    expect((await q<{ l: string | null }>("select card_last4 l from payments where id=$1", [id]))[0].l).toBeNull();
    expect(await confirmPayment(id, card({ pan: "4000 0000 0000 0002" }))).toBe("failed"); expect((await q<{ l: string }>("select card_last4 l from payments where id=$1", [id]))[0].l).toBe("0002");
    expect(await confirmPayment(id, card())).toBe("succeeded"); expect((await q<{ l: string }>("select card_last4 l from payments where id=$1", [id]))[0].l).toBe("4242");
  });
  it("CIB sandbox card is stored as CIB; legacy bare test numbers still work", async () => {
    const id = await mk(); await confirmPayment(id, card({ pan: "6280 0000 0000 0008", scheme: "cib" })); expect((await q<{ b: string }>("select card_brand b from payments where id=$1", [id]))[0].b).toBe("cib");
    const id2 = await mk(); expect(await confirmPayment(id2, "0000000000000001")).toBe("succeeded");
  });
  it("API/webhook payment object exposes payment_method (brand/last4/exp) only", async () => {
    const id = await mk(); await confirmPayment(id, card()); const row = (await q<never>("select * from payments where id=$1", [id]))[0];
    const o = paymentObject(row); expect(o.payment_method).toEqual({ type: "card", brand: "visa", last4: "4242", exp_month: 12, exp_year: 2034 }); expect(JSON.stringify(o)).not.toContain("fingerprint"); expect(JSON.stringify(o)).not.toContain("4242424242");
  });
});

describe("form action and logs", () => {
  it("pay() never puts card data in the redirect URL; shows safe messages; rate-limits card guessing", async () => {
    const id = await mk(); const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries({ pan: "4242 4242 4242 4241", exp: "12 / 34", cvc: "737", name: "Amine Benali", scheme: "visa", email: "x@y.dz", country: "DZ", ...o })) f.set(k, v); return f; };
    redirects.length = 0; await pay(id, fd({})).catch(() => undefined); expect(redirects[0]).toContain("err="); for (const s of ["4242", "737", "Amine", "Benali"]) expect(decodeURIComponent(redirects[0])).not.toContain(s);
    redirects.length = 0; await pay(id, fd({ pan: "4111 1111 1111 1111" })).catch(() => undefined); expect(decodeURIComponent(redirects[0])).toMatch(/Sandbox/); expect(redirects[0]).not.toContain("4111");
    for (let i = 0; i < 6; i++) await pay(id, fd({})).catch(() => undefined); redirects.length = 0; await pay(id, fd({ pan: "4242 4242 4242 4242" })).catch(() => undefined); expect(decodeURIComponent(redirects[0])).toMatch(/Trop de tentatives/);
    redirects.length = 0; const ok = await mk(); await pay(ok, fd({ pan: "4242 4242 4242 4242" })).catch(() => undefined); expect(redirects[0]).toBe(`/pay/${ok}?s=succeeded`);
  });
  it("logger redacts spaced and unspaced card numbers", () => { expect(redact("pan=4242 4242 4242 4242 x")).not.toContain("4242 4242"); expect(redact("pan=4242-4242-4242-4242")).not.toContain("4242-4242"); expect(redact("4242424242424242")).not.toContain("4242424242"); expect(redact("order 12345")).toBe("order 12345"); });
});

describe("lists and detail", () => {
  it("detail is org-scoped; staff see the fingerprint and same-card count", async () => {
    const id = await mk(); await confirmPayment(id, card());
    expect(await loadPaymentDetail(id, org2)).toBeNull(); expect(await loadPaymentDetail("not-a-uuid", null)).toBeNull();
    const m = await loadPaymentDetail(id, org); expect(m!.p.card_last4).toBe("4242"); expect(m!.sameCard).toBeNull();
    const s = await loadPaymentDetail(id, null); expect(s!.sameCard).toBeGreaterThan(0); expect(maskedLabel(s!.p.card_brand, s!.p.card_last4)).toBe("Visa •••• 4242"); expect(maskedLabel(null, null)).toBe("—");
  });
});
