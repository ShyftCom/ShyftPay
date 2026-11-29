import { describe, it, expect, beforeAll } from "vitest";
import { q, num } from "@/lib/db";
import { createPayment, confirmPayment, completeAuth, refundPayment } from "@/lib/payments";
import { trialBalance } from "@/lib/ledger";

let org: string; const actor = () => ({ id: "00000000-0000-0000-0000-000000000001", role: "owner", org_id: org });
beforeAll(async () => { org = (await q<{ id: string }>("insert into organizations(name) values('T') returning id"))[0].id; });
const ok = "0000000000000001";
const balanced = async () => { const t = await trialBalance(); return t.reduce((s, a) => s + num(a.debit), 0) === t.reduce((s, a) => s + num(a.credit), 0); };

describe("payments & ledger", () => {
  it("captures success and keeps ledger balanced", async () => {
    const id = await createPayment(org, { amount: 100000 });
    expect(await confirmPayment(id, ok)).toBe("succeeded");
    expect(await balanced()).toBe(true);
  });
  it("idempotent create", async () => {
    const a = await createPayment(org, { amount: 5000, idem: "k1" }), b = await createPayment(org, { amount: 5000, idem: "k1" });
    expect(a).toBe(b);
  });
  it("rejects double confirmation (invalid transition)", async () => {
    const id = await createPayment(org, { amount: 20000 });
    await confirmPayment(id, ok);
    await expect(confirmPayment(id, ok)).rejects.toThrow(/Invalid transition/);
  });
  it("declined then retry succeeds; 3DS flow", async () => {
    const id = await createPayment(org, { amount: 30000 });
    expect(await confirmPayment(id, "0000000000000002")).toBe("failed");
    expect(await confirmPayment(id, ok)).toBe("succeeded");
    const id2 = await createPayment(org, { amount: 30000 });
    expect(await confirmPayment(id2, "0000000000000003")).toBe("requires_authentication");
    expect(await completeAuth(id2, true)).toBe("succeeded");
  });
  it("prevents over-refund, replays idempotently, handles partials", async () => {
    const id = await createPayment(org, { amount: 100000 }); await confirmPayment(id, ok);
    expect(await refundPayment(actor(), id, 40000, "t", "r1")).toBe("partially_refunded");
    expect(await refundPayment(actor(), id, 40000, "t", "r1")).toBe("partially_refunded"); // replay
    await expect(refundPayment(actor(), id, 70000, "t", "r2")).rejects.toThrow(/dépasse/);
    expect(await refundPayment(actor(), id, 60000, "t", "r3")).toBe("refunded");
    const p = (await q<{ refunded_minor: string }>("select refunded_minor from payments where id=$1", [id]))[0];
    expect(num(p.refunded_minor)).toBe(100000);
    expect(await balanced()).toBe(true);
  });
  it("blocks cross-tenant refund", async () => {
    const id = await createPayment(org, { amount: 10000 }); await confirmPayment(id, ok);
    await expect(refundPayment({ ...actor(), org_id: "11111111-1111-1111-1111-111111111111" }, id, 100, "x", "r9")).rejects.toThrow(/refusé/);
  });
  it("ledger lines and audit logs are immutable; unbalanced entries rejected by DB", async () => {
    await expect(q("update journal_lines set debit=1")).rejects.toThrow();
    await expect(q("delete from audit_logs")).rejects.toThrow();
    await expect(q("with e as (insert into journal_entries(ref) values('bad') returning id) insert into journal_lines(entry_id,account_id,debit) select e.id,(select id from ledger_accounts limit 1),5 from e")).rejects.toThrow();
  });
});
