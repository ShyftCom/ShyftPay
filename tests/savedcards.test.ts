import { describe, it, expect, beforeAll, vi } from "vitest";
const redirects: string[] = []; const me = { current: null as unknown };
vi.mock("next/navigation", () => ({ redirect: (u: string) => { redirects.push(u); throw new Error("REDIRECT"); } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }), headers: async () => new Headers({ "x-forwarded-for": "7.7.7.7" }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), getUser: async () => me.current, createSession: async () => undefined }));
import { q } from "@/lib/db";
import { createPayment, confirmPayment, confirmSaved } from "@/lib/payments";
import { createCustomer, saveCardFromPayment, listMethods, removeMethod, customerPayments, CustomerError, MAX_SAVED } from "@/lib/customer";
import { pay } from "@/app/actions";

let org: string;
const mk = (desc = "Commande") => createPayment(org, { amount: 100000, description: desc });
const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries({ pan: "4242 4242 4242 4242", exp: "12 / 34", cvc: "737", name: "Sara Customer", scheme: "visa", email: "sara@cust.dz", country: "DZ", ...o })) f.set(k, v); return f; };
const run = async (id: string, f: FormData) => { redirects.length = 0; await pay(id, f).catch(() => undefined); return decodeURIComponent(redirects[0] ?? ""); };
const err = (p: Promise<unknown>) => p.then(() => null, (e) => e as Error);
const user = (id: string, email: string) => ({ id, email, name: "C", kind: "customer", role: "customer", org_id: null, totp_enabled: false, mfa_at: null, sid: "s" });
const uid = async (email: string) => (await q<{ id: string }>("select id from users where email=$1", [email]))[0]?.id;
beforeAll(async () => { org = (await q<{ id: string }>("insert into organizations(name,status) values('Boutique Save','verified') returning id"))[0].id; });

describe("customer accounts", () => {
  it("creates a customer (kind customer, hashed password, verification email) and rejects bad/duplicate input", async () => {
    const id = await createCustomer({ email: "New@Cust.dz ", name: "New Cust", password: "long-enough-password" });
    const u = (await q<{ kind: string; role: string; org_id: string | null; ph: string; v: string | null }>("select kind,role,org_id,password_hash ph,email_verified_at v from users where id=$1", [id]))[0];
    expect(u).toMatchObject({ kind: "customer", role: "customer", org_id: null, v: null }); expect(u.ph).toMatch(/^\$argon2id\$/); expect(u.ph).not.toContain("long-enough");
    expect((await q("select 1 from email_messages where to_email='new@cust.dz' and template='verify_email'")).length).toBe(1);
    for (const bad of [{ email: "new@cust.dz" }, { password: "short" }, { email: "nope" }, { name: "x" }]) expect(await err(createCustomer({ email: "z@cust.dz", name: "Zed Zed", password: "long-enough-password", ...bad }))).toBeInstanceOf(CustomerError);
  });
});

describe("saving a card at checkout (guest -> account)", () => {
  it("charges, creates the account, stores only masked data + a token, emails a notice", async () => {
    me.current = null; const id = await mk(); const r = await run(id, fd({ save: "on", consent: "on", password: "a-long-password-1" }));
    expect(r).toBe(`/pay/${id}?s=succeeded&saved=1`);
    const u = await uid("sara@cust.dz"); expect(u).toBeTruthy(); const [m] = await q<Record<string, unknown>>("select * from payment_methods where user_id=$1", [u]);
    expect(m).toMatchObject({ brand: "visa", last4: "4242", exp_month: 12, exp_year: 2034, provider: "sandbox" }); expect(String(m.provider_token)).toMatch(/^pm_sbx_[0-9a-f]{48}$/); expect(m.consent_at).toBeTruthy();
    expect(JSON.stringify(m)).not.toContain("4242424242424242"); expect(JSON.stringify(await q("select * from payment_methods"))).not.toMatch(/\b737\b|Sara Customer/);
    expect((await q<{ c: string }>("select customer_user_id c from payments where id=$1", [id]))[0].c).toBe(u);
    expect((await q("select 1 from email_messages where to_email='sara@cust.dz' and template='payment_method_saved' and html like '%Visa •••• 4242%'")).length).toBe(1);
  });
  it("refuses before charging: missing consent, weak password, email already registered", async () => {
    me.current = null; for (const [o, re] of [[{ save: "on", password: "a-long-password-1" }, /Consentement/], [{ save: "on", consent: "on", password: "short", email: "fresh@cust.dz" }, /10 caractères/], [{ save: "on", consent: "on", password: "a-long-password-1" }, /existe déjà/]] as const) {
      const id = await mk(); expect(await run(id, fd(o as Record<string, string>))).toMatch(re); expect((await q<{ s: string }>("select status s from payments where id=$1", [id]))[0].s).toBe("requires_payment_method");
    }
  });
  it("a declined card creates no account and saves nothing", async () => {
    me.current = null; const id = await mk(); const r = await run(id, fd({ pan: "4000 0000 0000 0002", email: "decl@cust.dz", save: "on", consent: "on", password: "a-long-password-1" }));
    expect(r).toContain("s=failed"); expect(await uid("decl@cust.dz")).toBeUndefined();
  });
  it("without the save option no account or token is created", async () => { me.current = null; const id = await mk(); await run(id, fd({ email: "plain@cust.dz" })); expect(await uid("plain@cust.dz")).toBeUndefined(); });
});

describe("using saved cards", () => {
  let u1: string, u2: string, pmId: string;
  beforeAll(async () => { u1 = (await uid("sara@cust.dz"))!; u2 = await createCustomer({ email: "other@cust.dz", name: "Other Person", password: "long-enough-password" }); pmId = (await listMethods(u1))[0].id; });
  it("a signed-in verified customer pays with the saved card (no card data), payment is linked and masked", async () => {
    await q("update users set email_verified_at=now() where id=$1", [u1]); me.current = user(u1, "sara@cust.dz");
    const id = await mk("Avec carte enregistrée"); expect(await run(id, fd({ pm: pmId }))).toBe(`/pay/${id}?s=succeeded`);
    expect((await q<Record<string, unknown>>("select card_brand,card_last4,customer_user_id,status from payments where id=$1", [id]))[0]).toMatchObject({ card_brand: "visa", card_last4: "4242", customer_user_id: u1, status: "succeeded" });
    expect((await q("select 1 from audit_logs where action='payment_method.used' and actor_id=$1", [u1])).length).toBe(1);
  });
  it("unverified email, other users, removed or expired methods cannot be used", async () => {
    await q("update users set email_verified_at=null where id=$1", [u1]); me.current = user(u1, "sara@cust.dz"); let id = await mk(); expect(await run(id, fd({ pm: pmId }))).toMatch(/Vérifiez votre email/);
    await q("update users set email_verified_at=now() where id=$1", [u1]); me.current = user(u2, "other@cust.dz"); await q("update users set email_verified_at=now() where id=$1", [u2]);
    id = await mk(); expect(await run(id, fd({ pm: pmId }))).toMatch(/introuvable/); expect(await err(confirmSaved(id, u2, pmId))).toBeTruthy();
    me.current = null; id = await mk(); expect(await run(id, fd({ pm: pmId }))).toMatch(/Connectez-vous/);
    await q("update payment_methods set exp_year=2020 where id=$1", [pmId]); expect(await err(confirmSaved(id, u1, pmId))).toBeTruthy(); await q("update payment_methods set exp_year=2034 where id=$1", [pmId]);
    await removeMethod(u1, pmId); expect(await err(confirmSaved(id, u1, pmId))).toBeTruthy(); expect((await listMethods(u1)).length).toBe(0); expect(await err(removeMethod(u1, pmId))).toBeInstanceOf(CustomerError);
  });
  it("signed-in customer can save a new card after paying; duplicates are ignored; max cards enforced; only succeeded payments of the owner", async () => {
    await q("update users set email_verified_at=now() where id=$1", [u1]); me.current = user(u1, "sara@cust.dz");
    const id = await mk(); await run(id, fd({ pan: "5555 5555 5555 4444", scheme: "mastercard", save: "on", consent: "on" })); expect((await listMethods(u1)).map((m) => m.last4)).toEqual(["4444"]);
    const again = await mk(); await run(again, fd({ pan: "5555 5555 5555 4444", scheme: "mastercard", save: "on", consent: "on" })); expect((await listMethods(u1)).length).toBe(1);
    const other = await mk(); await confirmPayment(other, { pan: "4242 4242 4242 4242", expMonth: 12, expYear: 2034, cvc: "737", scheme: "visa" }); // guest payment, not linked to u1
    expect(await err(saveCardFromPayment(u1, other, true))).toBeInstanceOf(CustomerError); expect(await err(saveCardFromPayment(u1, id, false))).toBeInstanceOf(CustomerError);
    for (let i = 0; i < MAX_SAVED - 1; i++) await q("insert into payment_methods(user_id,provider_token,brand,last4,exp_month,exp_year,fingerprint,sandbox_outcome,consent_at) values($1,$2,'visa','1111',12,2034,$3,'succeeded',now())", [u1, `pm_x_${i}`, `fp${i}`]).catch(() => undefined);
    const full = await mk(); await run(full, fd({ pan: "6280 0000 0000 0008", scheme: "cib", save: "on", consent: "on" })); expect((await listMethods(u1)).length).toBe(MAX_SAVED); expect((await listMethods(u1)).some((m) => m.brand === "cib")).toBe(false);
  });
});

describe("account history", () => {
  it("guest payments with the same email appear only after the email is verified", async () => {
    const id = (await q<{ id: string }>("insert into users(email,name,password_hash,kind,role) values('hist@cust.dz','H','x','customer','customer') returning id"))[0].id;
    const p = await mk("Achat invité"); await confirmPayment(p, { pan: "4242 4242 4242 4242", expMonth: 12, expYear: 2034, cvc: "123", scheme: "visa", email: "hist@cust.dz" });
    expect((await customerPayments(id, "hist@cust.dz", false)).length).toBe(0); expect((await customerPayments(id, "hist@cust.dz", true)).map((x) => x.id)).toContain(p);
  });
});
