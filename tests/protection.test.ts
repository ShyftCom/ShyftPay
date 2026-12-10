import { describe, it, expect, beforeAll } from "vitest";
import { q, num } from "@/lib/db";
import { seed } from "@/lib/seed";
import { createPayment, confirmPayment, FEE_BPS } from "@/lib/payments";
import { addShipment, recordShipmentEvent, openDispute, resolveDispute, requestSettlement, confirmSettlement, accelerateProtection, eligibility } from "@/lib/protection";
import { trialBalance } from "@/lib/ledger";

let org: string; const A = () => ({ id: "00000000-0000-0000-0000-0000000000a1", role: "owner", org_id: org });
const FIN = { id: "00000000-0000-0000-0000-0000000000f1", role: "finance_admin", org_id: null };
const AG = { id: "00000000-0000-0000-0000-0000000000d1", role: "dispute_agent", org_id: null };
beforeAll(async () => {
  org = (await q<{ id: string }>("insert into organizations(name,status) values('T','verified') returning id"))[0].id;
  await q("insert into feature_flags(key,enabled,locked) values('sandbox_provider',true,false) on conflict do nothing");
  await q("insert into protection_policies(category,version,days) values('physical',1,7),('electronics',1,14) on conflict do nothing");
  void seed;
});
async function paidOrder(amount = 100000, category = "physical") {
  const pid = await createPayment(org, { amount, category }); await confirmPayment(pid, "0000000000000001");
  return (await q<{ id: string; access_token: string }>("select id,access_token from orders where payment_id=$1", [pid]))[0];
}
async function shipped(o: { id: string }) {
  const sid = await addShipment(A(), o.id, "Yalidine", "YAL-12345");
  return sid;
}
const balanced = async () => { const t = await trialBalance(); return t.reduce((s, a) => s + num(a.debit), 0) === t.reduce((s, a) => s + num(a.credit), 0); };

describe("buyer protection", () => {
  it("snapshots policy days per category", async () => {
    const o = await paidOrder(50000, "electronics");
    expect(num((await q<{ d: number }>("select protection_days d from orders where id=$1", [o.id]))[0].d)).toBe(14);
  });
  it("duplicate and stale carrier events never regress state", async () => {
    const o = await paidOrder(); const s = await shipped(o); const t = Date.now();
    expect(await recordShipmentEvent(s, "e1", "in_transit", "sbx", new Date(t))).toBe("applied");
    expect(await recordShipmentEvent(s, "e1", "in_transit", "sbx", new Date(t))).toBe("duplicate");
    expect(await recordShipmentEvent(s, "e2", "delivered", "sbx", new Date(t + 1000))).toBe("applied");
    expect(await recordShipmentEvent(s, "e0", "picked_up", "sbx", new Date(t - 5000))).toBe("stale");
    expect((await q<{ status: string }>("select status from orders where id=$1", [o.id]))[0].status).toBe("delivered");
  });
  it("settlement blocked before delivery/during protection, allowed after, with maker-checker", async () => {
    const o = await paidOrder(); const s = await shipped(o);
    await expect(requestSettlement(A(), o.id)).rejects.toThrow(/Livraison/);
    await recordShipmentEvent(s, "d", "delivered", "sbx");
    await expect(requestSettlement(A(), o.id)).rejects.toThrow(/Protection acheteur en cours/);
    await accelerateProtection(FIN, o.id);
    const sid = await requestSettlement(A(), o.id);
    await expect(requestSettlement(A(), o.id)).rejects.toThrow();
    await expect(confirmSettlement({ ...FIN, id: A().id }, sid)).rejects.toThrow(/Séparation/);
    await confirmSettlement(FIN, sid);
    await expect(confirmSettlement(FIN, sid)).rejects.toThrow(/déjà traité/);
    expect(await balanced()).toBe(true);
  });
  it("active dispute blocks settlement; resolution refunds; no settlement after full refund", async () => {
    const o = await paidOrder(); const s = await shipped(o);
    await recordShipmentEvent(s, "d", "delivered", "sbx");
    const d = await openDispute(o.access_token, "damaged", "Le produit est arrivé cassé");
    await expect(openDispute(o.access_token, "damaged", "Second litige identique")).rejects.toThrow(/déjà ouvert/);
    await accelerateProtection(FIN, o.id); // window elapses while dispute is still active
    await expect(requestSettlement(A(), o.id)).rejects.toThrow(/Litige actif/);
    await resolveDispute(AG, d, "full_refund");
    await expect(resolveDispute(AG, d, "full_refund")).rejects.toThrow(/déjà résolu/);
    await expect(requestSettlement(A(), o.id)).rejects.toThrow(/Non éligible/);
    expect(await balanced()).toBe(true);
  });
  it("partial dispute refund leaves reduced net settlement; refund blocked after settlement", async () => {
    const o = await paidOrder(200000); const s = await shipped(o);
    await recordShipmentEvent(s, "d", "delivered", "sbx");
    const d = await openDispute(o.access_token, "not_as_described", "Description non conforme au produit");
    await resolveDispute(AG, d, "partial_refund", 50000);
    await accelerateProtection(FIN, o.id);
    const sid = await requestSettlement(A(), o.id);
    const amt = num((await q<{ a: string }>("select amount_minor a from settlements where id=$1", [sid]))[0].a);
    expect(amt).toBe((200000 - (200000 * FEE_BPS) / 10_000) - (50000 - (50000 * FEE_BPS) / 10_000)); // fee follows FEE_BPS (2.5 %: 5000 and 1250)
    await confirmSettlement(FIN, sid);
    await expect(openDispute(o.access_token, "damaged", "Trop tard pour ouvrir un litige")).rejects.toThrow(/expirée|réglé/);
  });
  it("eligibility is pure and lists reasons", () => {
    const e = eligibility({ paymentStatus: "succeeded", orderStatus: "delivered", protectionEndsAt: new Date(Date.now() + 1e6), activeDispute: true, orgStatus: "draft", settlement: null, net: 10 });
    expect(e.ok).toBe(false); expect(e.reasons.length).toBe(3);
  });
});
