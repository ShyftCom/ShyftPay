import { describe, it, expect, beforeAll } from "vitest";
import { q } from "@/lib/db";
import { hashPassword } from "@/lib/auth-hash";
import { encrypt } from "@/lib/crypto";
import { hotp, newSecret, b32decode, step } from "@/lib/totp";
import { createPayment, confirmPayment } from "@/lib/payments";
import { POST as login } from "@/app/api/mobile/v1/auth/login/route";
import { POST as mfa } from "@/app/api/mobile/v1/auth/mfa/route";
import { POST as logout } from "@/app/api/mobile/v1/auth/logout/route";
import { GET as me } from "@/app/api/mobile/v1/me/route";
import { GET as summary } from "@/app/api/mobile/v1/summary/route";
import { GET as payments } from "@/app/api/mobile/v1/payments/route";
import { GET as payment } from "@/app/api/mobile/v1/payments/[id]/route";
import { GET as links, POST as newLink } from "@/app/api/mobile/v1/payment-links/route";

const P = { params: Promise.resolve({}) };
const req = (method: string, url: string, token?: string | null, body?: unknown) =>
  new Request(`http://localhost${url}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), "x-forwarded-for": "10.9.9.9" } });
let orgA: string, orgB: string, secret: string, payB: string;
const code = (offset = 0) => hotp(b32decode(secret), step() + offset);

beforeAll(async () => {
  orgA = (await q<{ id: string }>("insert into organizations(name,status) values('Mobile A','verified') returning id"))[0].id;
  orgB = (await q<{ id: string }>("insert into organizations(name,status) values('Mobile B','verified') returning id"))[0].id;
  await q("insert into protection_policies(category,version,days) values('physical',1,7) on conflict do nothing");
  secret = newSecret(); const h = await hashPassword("correct horse battery");
  await q("insert into users(email,name,password_hash,kind,role,org_id,totp_enabled,totp_secret,totp_last_step) values('m@a.dz','Mona',$1,'merchant','owner',$2,true,$3,0)", [h, orgA, encrypt(secret)]);
  await q("insert into users(email,name,password_hash,kind,role,org_id,totp_enabled) values('nomfa@a.dz','No MFA',$1,'merchant','owner',$2,false)", [h, orgA]);
  await q("insert into users(email,name,password_hash,kind,role,totp_enabled,totp_secret,totp_last_step) values('staff@sp.dz','Staff',$1,'staff','super_admin',true,$2,0)", [h, encrypt(secret)]);
  const a = await createPayment(orgA, { amount: 1245000, description: "Oud Royal", email: "buyer@x.dz" }); await confirmPayment(a, "4242424242424242");
  payB = await createPayment(orgB, { amount: 5000, description: "Other org" }); await confirmPayment(payB, "4242424242424242");
});

describe("mobile API", () => {
  it("rejects bad passwords, non-merchants and accounts without MFA", async () => {
    expect((await login(req("POST", "/api/mobile/v1/auth/login", null, { email: "m@a.dz", password: "nope" }))).status).toBe(401);
    expect((await login(req("POST", "/api/mobile/v1/auth/login", null, { email: "staff@sp.dz", password: "correct horse battery" }))).status).toBe(403);
    const r = await login(req("POST", "/api/mobile/v1/auth/login", null, { email: "nomfa@a.dz", password: "correct horse battery" }));
    expect(r.status).toBe(403); expect((await r.json()).error.code).toBe("mfa_setup_required");
  });
  let token = "";
  it("password -> pending token -> TOTP -> full token; pending token cannot read data", async () => {
    const r = await login(req("POST", "/api/mobile/v1/auth/login", null, { email: "M@A.dz", password: "correct horse battery" }));
    expect(r.status).toBe(200); const pending = (await r.json()).token as string;
    expect((await summary(req("GET", "/api/mobile/v1/summary", pending), P)).status).toBe(401);
    expect((await mfa(req("POST", "/api/mobile/v1/auth/mfa", pending, { code: "000000" }))).status).toBe(401);
    const ok = await mfa(req("POST", "/api/mobile/v1/auth/mfa", pending, { code: code() }));
    expect(ok.status).toBe(200); token = (await ok.json()).token;
    expect((await mfa(req("POST", "/api/mobile/v1/auth/mfa", pending, { code: code(1) }))).status).toBe(401); // pending token is single-use
  });
  it("returns the merchant's own data only", async () => {
    const m = await (await me(req("GET", "/api/mobile/v1/me", token), P)).json();
    expect(m.organization.name).toBe("Mobile A"); expect(m.sandbox).toBe(true);
    const s = await (await summary(req("GET", "/api/mobile/v1/summary", token), P)).json();
    expect(s.volume_30d).toBe(1245000); expect(s.currency).toBe("DZD");
    const list = await (await payments(req("GET", "/api/mobile/v1/payments?limit=10", token), P)).json();
    expect(list.data).toHaveLength(1); expect(list.data[0].amount).toBe(1245000);
    expect((await payment(req("GET", `/api/mobile/v1/payments/${payB}`, token), { params: Promise.resolve({ id: payB }) })).status).toBe(404);
    const own = await (await payment(req("GET", `/api/mobile/v1/payments/${list.data[0].id}`, token), { params: Promise.resolve({ id: list.data[0].id }) })).json();
    expect(own.id).toBe(list.data[0].id);
  });
  it("creates payment links with strict validation", async () => {
    expect((await newLink(req("POST", "/api/mobile/v1/payment-links", token, { amount: 690000, description: "Musk", org_id: orgB }), P)).status).toBe(400);
    const r = await newLink(req("POST", "/api/mobile/v1/payment-links", token, { amount: 690000, description: "Musk Blanc 50 ml" }), P);
    expect(r.status).toBe(200); const l = await r.json(); expect(l.url).toMatch(/\/l\//);
    const all = await (await links(req("GET", "/api/mobile/v1/payment-links", token), P)).json();
    expect(all.data.some((x: { id: string }) => x.id === l.id)).toBe(true);
  });
  it("logout revokes the token", async () => {
    await logout(req("POST", "/api/mobile/v1/auth/logout", token));
    expect((await me(req("GET", "/api/mobile/v1/me", token), P)).status).toBe(401);
  });
});
