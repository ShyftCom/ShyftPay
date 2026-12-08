import { describe, it, expect, beforeAll } from "vitest";
import { q, num } from "@/lib/db";
import { confirmPayment } from "@/lib/payments";
import { createProduct, createPrice, createCoupon, createLink, startLinkCheckout, getLink, linkState, archive, toMinor } from "@/lib/commerce";
import { computeTotals, createInvoice, finalizeInvoice, voidInvoice, payInvoice, createCreditNote, createSubscription, cancelSubscription, runBilling, addInterval, invoicePdf, creditNotePdf } from "@/lib/billing";
import { buildPdf } from "@/lib/pdf";
import { trialBalance } from "@/lib/ledger";

const A = { id: "00000000-0000-0000-0000-0000000000a1", role: "owner" };
let org: string, org2: string, price: string, recurring: string, trialPrice: string;
const OK = "0000000000000001";
const balanced = async () => { const t = await trialBalance(); return t.reduce((s, a) => s + num(a.debit), 0) === t.reduce((s, a) => s + num(a.credit), 0); };
const line = (d: string, q = 1, u = 100000) => ({ description: d, quantity: q, unit_amount_minor: u });
const cust = { customerName: "Client Test", customerEmail: "client@example.com" };
async function paidInvoice(total = 100000) {
  const id = (await createInvoice(org, A, { ...cust, lines: [line("Service", 1, total)] }))!; await finalizeInvoice(org, A, id);
  const tok = (await q<{ token: string }>("select token from invoices where id=$1", [id]))[0].token;
  await confirmPayment(await payInvoice(tok), OK); return id;
}
beforeAll(async () => {
  org = (await q<{ id: string }>("insert into organizations(name,status) values('C1','verified') returning id"))[0].id;
  org2 = (await q<{ id: string }>("insert into organizations(name,status) values('C2','verified') returning id"))[0].id;
  await q("insert into protection_policies(category,version,days) values('physical',1,7),('service',1,7),('digital',1,5) on conflict do nothing");
  const pr = await createProduct(org, A, { name: "T-shirt", category: "physical" });
  price = await createPrice(org, A, { productId: pr, amountMinor: 250000, type: "one_time", nickname: "Taille M" });
  const sp = await createProduct(org, A, { name: "Plan Pro", category: "service" });
  recurring = await createPrice(org, A, { productId: sp, amountMinor: 500000, type: "recurring", interval: "month" });
  trialPrice = await createPrice(org, A, { productId: sp, amountMinor: 300000, type: "recurring", interval: "month", trialDays: 14, nickname: "Essai" });
});

describe("pricing & links", () => {
  it("validates prices and parses amounts safely", async () => {
    await expect(createPrice(org, A, { productId: (await q<{ id: string }>("select id from products limit 1"))[0].id, amountMinor: 50, type: "one_time" })).rejects.toThrow(/invalide/);
    await expect(createPrice(org2, A, { productId: (await q<{ id: string }>("select id from products where org_id=$1 limit 1", [org]))[0].id, amountMinor: 1000, type: "one_time" })).rejects.toThrow(/introuvable/);
    expect(toMinor("12,50")).toBe(1250); expect(() => toMinor("0")).toThrow(); expect(() => toMinor("abc")).toThrow();
  });
  it("derives amount server-side (price × qty) and applies a percentage coupon", async () => {
    await createCoupon(org, A, { code: "welcome10", percent: 10 });
    const l = await createLink(org, A, { type: "product", priceId: price, quantity: 2, category: "physical" });
    const pid = await startLinkCheckout(l.slug, { email: "a@b.co", coupon: "WELCOME10" });
    const p = (await q<{ amount_minor: string; link_id: string }>("select amount_minor,link_id from payments where id=$1", [pid]))[0];
    expect(num(p.amount_minor)).toBe(450000); expect(p.link_id).toBe(l.id); // 2×2500 DZD − 10%
    await expect(startLinkCheckout(l.slug, { email: "bad" })).rejects.toThrow(/Email/);
  });
  it("coupon limits are enforced atomically", async () => {
    await createCoupon(org, A, { code: "ONCE", amountMinor: 50000, max: 1 });
    const l = await createLink(org, A, { type: "fixed", amountMinor: 200000 });
    await startLinkCheckout(l.slug, { email: "a@b.co", coupon: "once" });
    await expect(startLinkCheckout(l.slug, { email: "a@b.co", coupon: "ONCE" })).rejects.toThrow(/épuisé|invalide/);
    await expect(startLinkCheckout(l.slug, { email: "a@b.co", coupon: "NOPE" })).rejects.toThrow(/invalide/);
    await createCoupon(org, A, { code: "BIG", amountMinor: 999999999 });
    await expect(startLinkCheckout((await createLink(org, A, { type: "fixed", amountMinor: 5000 })).slug, { email: "a@b.co", coupon: "BIG" })).rejects.toThrow(/trop faible/);
  });
  it("single-use link accepts only one successful payment", async () => {
    const l = await createLink(org, A, { type: "fixed", amountMinor: 100000, reusable: false });
    const p1 = await startLinkCheckout(l.slug, { email: "a@b.co" }), p2 = await startLinkCheckout(l.slug, { email: "c@d.co" });
    expect(await confirmPayment(p1, OK)).toBe("succeeded");
    await expect(confirmPayment(p2, OK)).rejects.toThrow(/plus valide/);
    expect(linkState((await getLink(l.slug))!)).toBe("inactive");
    await expect(startLinkCheckout(l.slug, { email: "a@b.co" })).rejects.toThrow(/plus actif|déjà utilisé/);
  });
  it("link theme defaults to auto and only accepts light or dark", async () => {
    for (const [input, stored] of [[undefined, "auto"], ["dark", "dark"], ["light", "light"], ["<script>", "auto"]] as const) {
      const l = await createLink(org, A, { type: "fixed", amountMinor: 100000, theme: input });
      expect((await getLink(l.slug))!.theme).toBe(stored);
    }
  });
  it("max uses, expiry and archiving are respected; cross-org archive denied", async () => {
    const l = await createLink(org, A, { type: "fixed", amountMinor: 100000, maxUses: 2 });
    for (const e of ["a@b.co", "c@d.co"]) await confirmPayment(await startLinkCheckout(l.slug, { email: e }), OK);
    expect(linkState((await getLink(l.slug))!)).toBe("inactive");
    const ex = await createLink(org, A, { type: "fixed", amountMinor: 100000 }); await q("update payment_links set expires_at=now()-interval '1 minute' where id=$1", [ex.id]);
    await expect(startLinkCheckout(ex.slug, { email: "a@b.co" })).rejects.toThrow(/expiré/);
    await expect(archive(org2, A, "payment_links", ex.id)).rejects.toThrow(/Introuvable/);
    await expect(createLink(org, A, { type: "product", priceId: recurring })).rejects.toThrow(/ponctuels/);
  });
});

describe("invoices", () => {
  it("computes totals with floor tax; rejects bad input", () => {
    expect(computeTotals([line("a", 3, 33333)], 1000, 1900)).toEqual({ subtotal: 99999, tax: Math.floor((98999 * 1900) / 10000), total: 98999 + Math.floor((98999 * 1900) / 10000) });
    expect(() => computeTotals([], 0, 0)).toThrow(); expect(() => computeTotals([line("a")], 999999999, 0)).toThrow(/Remise/); expect(() => computeTotals([line("a", 1.5)], 0, 0)).toThrow(); expect(() => computeTotals([line("a", 1, 50)], 0, 0)).toThrow(/faible/);
  });
  it("numbers are sequential and gapless per org; voided drafts consume no number", async () => {
    const ids: string[] = []; for (let i = 0; i < 3; i++) ids.push((await createInvoice(org2, A, { ...cust, lines: [line("x")] }))!);
    const draftToVoid = (await createInvoice(org2, A, { ...cust, lines: [line("y")] }))!; await voidInvoice(org2, A, draftToVoid);
    const nums = []; for (const id of ids) nums.push(await finalizeInvoice(org2, A, id));
    const y = new Date().getUTCFullYear(); expect(nums).toEqual([1, 2, 3].map((n) => `INV-${y}-00000${n}`));
    await expect(finalizeInvoice(org2, A, ids[0])).rejects.toThrow(/déjà émise/);
    await expect(finalizeInvoice(org, A, ids[1])).rejects.toThrow(/introuvable/); // other tenant
  });
  it("issued invoices are immutable at the database level", async () => {
    const id = (await createInvoice(org, A, { ...cust, lines: [line("x")] }))!;
    await q("update invoices set notes='ok' where id=$1", [id]); await finalizeInvoice(org, A, id);
    await expect(q("update invoices set total_minor=100 where id=$1", [id])).rejects.toThrow(/immutable/);
    await expect(q("insert into invoice_lines(invoice_id,description,quantity,unit_amount_minor) values($1,'z',1,1000)", [id])).rejects.toThrow(/immutable/);
    await expect(q("delete from invoice_lines where invoice_id=$1", [id])).rejects.toThrow(/immutable/);
  });
  it("one payment per invoice; paying marks paid; paid cannot be voided or re-paid", async () => {
    const id = (await createInvoice(org, A, { ...cust, lines: [line("Conseil", 2, 150000)], taxBps: 1900 }))!; await finalizeInvoice(org, A, id);
    const tok = (await q<{ token: string }>("select token from invoices where id=$1", [id]))[0].token;
    const p1 = await payInvoice(tok), p2 = await payInvoice(tok); expect(p1).toBe(p2);
    expect(num((await q<{ a: string }>("select amount_minor a from payments where id=$1", [p1]))[0].a)).toBe(357000);
    expect(await confirmPayment(p1, "0000000000000002")).toBe("failed"); expect(await confirmPayment(p1, OK)).toBe("succeeded");
    const inv = (await q<{ status: string; payment_id: string }>("select status,payment_id from invoices where id=$1", [id]))[0]; expect(inv.status).toBe("paid"); expect(inv.payment_id).toBe(p1);
    await expect(payInvoice(tok)).rejects.toThrow(/déjà payée/); await expect(voidInvoice(org, A, id)).rejects.toThrow(/brouillon ou ouvertes/);
    await expect(payInvoice("x".repeat(64))).rejects.toThrow();
  });
  it("voided invoice can no longer be paid even with a pending payment", async () => {
    const id = (await createInvoice(org, A, { ...cust, lines: [line("x")] }))!; await finalizeInvoice(org, A, id);
    const tok = (await q<{ token: string }>("select token from invoices where id=$1", [id]))[0].token; const p = await payInvoice(tok);
    await voidInvoice(org, A, id); await expect(confirmPayment(p, OK)).rejects.toThrow(/plus payable/);
  });
  it("credit notes refund, respect the invoice total, and keep the ledger balanced", async () => {
    const id = await paidInvoice(100000);
    const n1 = await createCreditNote(A, org, id, 30000, "Retour partiel"); expect(n1).toMatch(/^CN-/);
    await expect(createCreditNote(A, org, id, 80000, "Trop")).rejects.toThrow(/dépasse/);
    await createCreditNote(A, org, id, 70000, "Solde");
    const pay = (await q<{ s: string; r: string }>("select p.status s, p.refunded_minor r from payments p join invoices i on i.payment_id=p.id where i.id=$1", [id]))[0]; expect(pay.s).toBe("refunded"); expect(num(pay.r)).toBe(100000);
    await expect(createCreditNote(A, org, id, 100, "encore")).rejects.toThrow(/dépasse/);
    await expect(createCreditNote(A, org2, id, 100, "autre org")).rejects.toThrow(/introuvable/);
    const open = (await createInvoice(org, A, { ...cust, lines: [line("x")] }))!; await finalizeInvoice(org, A, open);
    await expect(createCreditNote(A, org, open, 100, "pas payée")).rejects.toThrow(/payée/);
    expect(await balanced()).toBe(true);
  });
});

describe("subscriptions & billing", () => {
  const sub = async (price: string, now: Date) => createSubscription(org, A, { priceId: price, email: "s@x.co", name: "Sub Client" }, now);
  const invoices = (id: string) => q<{ id: string; status: string; period_start: string; token: string; total_minor: string }>("select id,status,period_start,token,total_minor from invoices where subscription_id=$1 order by period_start", [id]);
  it("month arithmetic clamps to month end", () => {
    expect(addInterval(new Date("2026-01-31T00:00:00Z"), "month", 1).toISOString().slice(0, 10)).toBe("2026-02-28");
    expect(addInterval(new Date("2026-03-31T00:00:00Z"), "month", 1).toISOString().slice(0, 10)).toBe("2026-04-30");
    expect(addInterval(new Date("2024-02-29T00:00:00Z"), "year", 1).toISOString().slice(0, 10)).toBe("2025-02-28");
    expect(addInterval(new Date("2026-01-01T00:00:00Z"), "week", 2).toISOString().slice(0, 10)).toBe("2026-01-15");
  });
  it("first invoice, activation on payment, next-cycle invoice generated exactly once", async () => {
    const t0 = new Date(); const id = await sub(recurring, t0);
    let inv = await invoices(id); expect(inv).toHaveLength(1); expect(inv[0].status).toBe("open");
    expect((await q<{ status: string }>("select status from subscriptions where id=$1", [id]))[0].status).toBe("incomplete");
    await confirmPayment(await payInvoice(inv[0].token), OK);
    const s = (await q<{ status: string; current_period_end: string }>("select status,current_period_end from subscriptions where id=$1", [id]))[0]; expect(s.status).toBe("active");
    const soon = new Date(new Date(s.current_period_end).getTime() - 2 * 864e5);
    const r1 = await runBilling(soon), r2 = await runBilling(soon); expect(r1.invoices).toBeGreaterThanOrEqual(1); expect(r2.invoices).toBe(0);
    inv = await invoices(id); expect(inv).toHaveLength(2); expect(new Date(inv[1].period_start).toISOString()).toBe(new Date(s.current_period_end).toISOString());
    await confirmPayment(await payInvoice(inv[1].token), OK);
    expect(new Date((await q<{ e: string }>("select current_period_end e from subscriptions where id=$1", [id]))[0].e).getTime()).toBeGreaterThan(new Date(s.current_period_end).getTime());
  });
  it("trial defers the first invoice until near trial end", async () => {
    const id = await sub(trialPrice, new Date()); expect(await invoices(id)).toHaveLength(0);
    expect((await q<{ status: string }>("select status from subscriptions where id=$1", [id]))[0].status).toBe("trialing");
    await runBilling(new Date(Date.now() + 12 * 864e5)); expect(await invoices(id)).toHaveLength(1);
  });
  it("overdue marks past_due, reminders follow the schedule, >14 days cancels; paying recovers", async () => {
    const id = await sub(recurring, new Date()); const [inv] = await invoices(id); const due = new Date((await q<{ d: string }>("select due_date d from invoices where id=$1", [inv.id]))[0].d);
    await confirmPayment(await payInvoice(inv.token), OK); // activate first
    const id2 = await sub(recurring, new Date()); const [i2] = await invoices(id2); const due2 = new Date((await q<{ d: string }>("select due_date d from invoices where id=$1", [i2.id]))[0].d);
    await runBilling(new Date(due2.getTime() - 4 * 864e5)); expect(num((await q<{ c: number }>("select reminder_count c from invoices where id=$1", [i2.id]))[0].c)).toBe(0);
    await runBilling(new Date(due2.getTime() - 2 * 864e5)); expect(num((await q<{ c: number }>("select reminder_count c from invoices where id=$1", [i2.id]))[0].c)).toBe(1);
    const r = await runBilling(new Date(due2.getTime() + 4 * 864e5)); expect(r.reminders).toBeGreaterThan(0);
    await q("update subscriptions set status='active' where id=$1", [id2]); await runBilling(new Date(due2.getTime() + 1 * 864e5));
    expect((await q<{ status: string }>("select status from subscriptions where id=$1", [id2]))[0].status).toBe("past_due");
    await confirmPayment(await payInvoice(i2.token), OK); expect((await q<{ status: string }>("select status from subscriptions where id=$1", [id2]))[0].status).toBe("active");
    const id3 = await sub(recurring, new Date()); const [i3] = await invoices(id3); await q("update subscriptions set status='active' where id=$1", [id3]);
    await runBilling(new Date(new Date((await q<{ d: string }>("select due_date d from invoices where id=$1", [i3.id]))[0].d).getTime() + 15 * 864e5));
    expect((await q<{ status: string }>("select status from subscriptions where id=$1", [id3]))[0].status).toBe("canceled"); expect((await q<{ status: string }>("select status from invoices where id=$1", [i3.id]))[0].status).toBe("uncollectible");
    void due;
  });
  it("cancel at period end stops billing; immediate cancel voids open invoices; tenant isolation", async () => {
    const id = await sub(recurring, new Date()); const [i] = await invoices(id); await confirmPayment(await payInvoice(i.token), OK);
    await expect(cancelSubscription(org2, A, id, true)).rejects.toThrow(/introuvable/);
    await cancelSubscription(org, A, id, true);
    const end = new Date((await q<{ e: string }>("select current_period_end e from subscriptions where id=$1", [id]))[0].e);
    await runBilling(new Date(end.getTime() - 864e5)); expect(await invoices(id)).toHaveLength(1);
    await runBilling(new Date(end.getTime() + 1000)); expect((await q<{ status: string }>("select status from subscriptions where id=$1", [id]))[0].status).toBe("canceled");
    const id2 = await sub(recurring, new Date()); await cancelSubscription(org, A, id2, false);
    expect((await invoices(id2))[0].status).toBe("void"); await expect(cancelSubscription(org, A, id2, false)).rejects.toThrow();
  });
});

describe("pdf", () => {
  it("produces a structurally valid PDF with escaped text", async () => {
    const b = buildPdf([[{ x: 50, y: 700, text: "Facture (test) \\ é", size: 12 }]]); const s = b.toString("latin1");
    expect(s.startsWith("%PDF-1.4")).toBe(true); expect(s.trimEnd().endsWith("%%EOF")).toBe(true); expect(s).toContain("\\(test\\)"); expect(s).toMatch(/startxref\n\d+\n%%EOF/);
    const id = await paidInvoice(123456); const pdf = (await invoicePdf(id))!.toString("latin1"); expect(pdf).toMatch(/INV-\d{4}-\d{6}/); expect(pdf).toContain("SANDBOX");
    expect(await invoicePdf("00000000-0000-0000-0000-000000000000")).toBeNull();
  });
  it("renders issued credit notes with the invoice reference; typographic punctuation survives", async () => {
    expect(buildPdf([[{ x: 1, y: 1, text: "l’avoir — “ok”" }]]).toString("latin1")).toContain("l'avoir - \"ok\"");
    const inv = await paidInvoice(100000); const number = await createCreditNote(A, org, inv, 40000, "Retour d’un article");
    const id = (await q<{ id: string }>("select id from credit_notes where invoice_id=$1 and number=$2", [inv, number]))[0].id;
    const s = (await creditNotePdf(id))!.toString("latin1");
    expect(s).toContain(number); expect(s).toMatch(/Rectifie la facture INV-\d{4}-\d{6}/); expect(s).toContain("400,00 DZD"); expect(s).toContain("Retour d'un article"); expect(s).toContain("SANDBOX");
    expect((await creditNotePdf(id, "en"))!.toString("latin1")).toContain("CREDIT NOTE");
    await q("update credit_notes set status='failed' where id=$1", [id]); expect(await creditNotePdf(id)).toBeNull(); // no document for a note whose refund did not happen
  });
});
