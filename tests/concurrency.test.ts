import { describe, it, expect, beforeAll } from "vitest";
import { q, num, pg, withTx } from "@/lib/db";
import { createPayment, confirmPayment, refundPayment } from "@/lib/payments";
import { createCoupon, redeemCoupon } from "@/lib/commerce";
import { createInvoice, finalizeInvoice } from "@/lib/billing";
import { hit } from "@/lib/ratelimit";
import { audit, verifyAuditChain } from "@/lib/audit";
import { trialBalance } from "@/lib/ledger";
import { linkAccount, verifyAccount, createBeneficiary, approveBeneficiary } from "@/lib/banking";
import { createTransfer, approveTransfer } from "@/lib/transfers";
import { requestSettlement } from "@/lib/protection";

/** Race conditions only show on a real multi-connection database. Run with `npm run test:pg` (skipped on embedded PGlite). */
const REAL = !!process.env.TEST_DATABASE_URL;
const OK = "0000000000000001";
let org: string; const A = { id: "00000000-0000-0000-0000-0000000000a1", role: "owner" };
const settle = <T>(ps: Promise<T>[]) => Promise.allSettled(ps);
const balanced = async () => { const t = await trialBalance(); return t.reduce((s, a) => s + num(a.debit), 0) === t.reduce((s, a) => s + num(a.credit), 0); };

describe.skipIf(!REAL)("concurrency on real PostgreSQL", () => {
  beforeAll(async () => {
    expect((await pg()).kind).toBe("postgres");
    org = (await q<{ id: string }>("insert into organizations(name,status) values('C1','verified') returning id"))[0].id;
    await q("insert into protection_policies(category,version,days) values('physical',1,7) on conflict do nothing");
    await q("insert into institutions(code,name,type,capabilities,integration_status) values('BEA','BEA','public','{\"linking\":true,\"transfers\":true}','sandbox') on conflict (code) do update set capabilities=excluded.capabilities, integration_status='sandbox'");
  });
  it("one payment confirmed 8× in parallel: exactly one capture and one ledger entry", async () => {
    const id = await createPayment(org, { amount: 100000, email: "c@x.dz" }); const r = await settle(Array.from({ length: 8 }, () => confirmPayment(id, OK)));
    expect(r.filter((x) => x.status === "fulfilled" && x.value === "succeeded")).toHaveLength(1); expect((await q("select 1 from journal_entries where ref=$1", [`pay:${id}`])).length).toBe(1); expect(await balanced()).toBe(true);
  });
  it("parallel refunds never exceed the captured amount; same idempotency key refunds once", async () => {
    const id = await createPayment(org, { amount: 100000 }); await confirmPayment(id, OK);
    const r = await settle(Array.from({ length: 6 }, (_, i) => refundPayment({ ...A, org_id: org }, id, 30000, "t", `par-${i}`)));
    const p = (await q<{ r: string }>("select refunded_minor r from payments where id=$1", [id]))[0]; expect(num(p.r)).toBeLessThanOrEqual(100000); expect(num(p.r) % 30000).toBe(0); expect(r.filter((x) => x.status === "fulfilled").length).toBe(num(p.r) / 30000);
    const id2 = await createPayment(org, { amount: 100000 }); await confirmPayment(id2, OK); await settle(Array.from({ length: 5 }, () => refundPayment({ ...A, org_id: org }, id2, 10000, "t", "same-key")));
    expect(num((await q<{ n: string }>("select count(*) n from refunds where payment_id=$1", [id2]))[0].n)).toBe(1); expect(await balanced()).toBe(true);
  });
  it("coupon limit holds under 12 parallel redemptions", async () => {
    await createCoupon(org, A, { code: "RACE3", percent: 10, max: 3 });
    const r = await settle(Array.from({ length: 12 }, () => withTx((tx) => redeemCoupon(org, "RACE3", 10000, tx)))); expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(3);
    expect(num((await q<{ r: number }>("select redeemed r from coupons where code='RACE3'"))[0].r)).toBe(3);
  });
  it("invoice numbers stay unique and gapless when finalised in parallel", async () => {
    const o = (await q<{ id: string }>("insert into organizations(name) values('Inv') returning id"))[0].id; const ids: string[] = [];
    for (let i = 0; i < 10; i++) ids.push((await createInvoice(o, A, { customerName: "Client", customerEmail: "c@x.dz", lines: [{ description: "x", quantity: 1, unit_amount_minor: 10000 }] }))!);
    const r = await settle(ids.map((id) => finalizeInvoice(o, A, id))); expect(r.every((x) => x.status === "fulfilled")).toBe(true);
    const nums = (await q<{ number: string }>("select number from invoices where org_id=$1 order by number", [o])).map((x) => Number(x.number.slice(-6))); expect(nums).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
  it("rate limiter admits exactly `max` of 40 parallel calls", async () => { const r = await Promise.all(Array.from({ length: 40 }, () => hit("race:key", 10, 60_000))); expect(r.filter(Boolean)).toHaveLength(10); });
  it("audit chain stays intact under 150 parallel writes (also inside transactions)", async () => {
    await Promise.all(Array.from({ length: 100 }, (_, i) => audit({ action: "race.plain", resource: "x", resourceId: String(i), meta: { i } })));
    const r = await settle(Array.from({ length: 50 }, (_, i) => withTx(async (tx) => { await q("select 1", [], tx); await audit({ action: "race.tx", meta: { i } }, tx); })));
    expect(r.filter((x) => x.status === "rejected").map((x) => (x as PromiseRejectedResult).reason?.message)).toEqual([]); const v = await verifyAuditChain(); expect(v).toMatchObject({ ok: true, firstBroken: null }); expect(v.checked).toBeGreaterThanOrEqual(150);
  });
  it("a transfer approved 5× in parallel is submitted exactly once and debited once", async () => {
    const m = (await q<{ id: string }>("insert into users(email,name,password_hash,kind,role,org_id) values('m@c1.dz','m','x','merchant','finance_manager',$1) returning id", [org]))[0].id; const c = (await q<{ id: string }>("insert into users(email,name,password_hash,kind,role,org_id) values('c@c1.dz','c','x','merchant','owner',$1) returning id", [org]))[0].id;
    const M = { id: m, role: "finance_manager" }, C = { id: c, role: "owner" }; const l = await linkAccount(org, M, { institution: "BEA", kind: "bank", holder: "Org Race", number: "00000000000000070001" }); await verifyAccount(org, M, l.id, l.sandboxCode!);
    const b = await createBeneficiary(org, M, { name: "Bénéf Race", institution: "BEA", number: "00000000000000070002" }); await approveBeneficiary(org, C, b);
    const t = await createTransfer(org, M, { accountId: l.id, beneficiaryId: b, amountMinor: 123400, purpose: "other", reference: "Course", idemKey: "race-transfer-key-1" });
    const before = num((await q<{ b: string }>("select balance_minor b from sandbox_partner_accounts where ref=(select provider_ref from bank_accounts where id=$1)", [l.id]))[0].b);
    await settle(Array.from({ length: 5 }, () => approveTransfer(org, C, t)));
    expect((await q<{ status: string }>("select status from transfers where id=$1", [t]))[0].status).toBe("completed"); expect((await q("select 1 from sandbox_bank_ops where idem_key=$1", [`shyft-${t}`])).length).toBe(1);
    expect(num((await q<{ b: string }>("select balance_minor b from sandbox_partner_accounts where ref=(select provider_ref from bank_accounts where id=$1)", [l.id]))[0].b)).toBe(before - 123400);
  });
  it("settlement requested twice in parallel creates one settlement", async () => {
    const pid = await createPayment(org, { amount: 100000, email: "s@x.dz" }); await confirmPayment(pid, OK);
    const o = (await q<{ id: string }>("select id from orders where payment_id=$1", [pid]))[0].id; await q("update orders set status='delivered', delivered_at=now()-interval '10 days', protection_ends_at=now()-interval '1 day' where id=$1", [o]);
    const r = await settle([requestSettlement({ ...A, org_id: org }, o), requestSettlement({ ...A, org_id: org }, o), requestSettlement({ ...A, org_id: org }, o)]); expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1); expect((await q("select 1 from settlements where order_id=$1", [o])).length).toBe(1);
  });
});
