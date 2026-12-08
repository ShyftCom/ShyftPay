"use server";
import { redirect } from "next/navigation";
import { requireUser, requireStepUp } from "@/lib/auth";
import { createProduct, createPrice, createCoupon, createLink, archive, startLinkCheckout, toMinor } from "@/lib/commerce";
import { createInvoice, finalizeInvoice, voidInvoice, createCreditNote, createSubscription, cancelSubscription, runBilling, payInvoice } from "@/lib/billing";

const enc = encodeURIComponent;
async function guard() { return requireUser("merchant", "commerce:manage"); }
async function run(to: string, fn: () => Promise<string | void>, ok: string) {
  let m = ok; let dest = to; try { const r = await fn(); if (typeof r === "string") dest = r; } catch (e) { m = (e as Error).message; }
  redirect(`${dest}${dest.includes("?") ? "&" : "?"}m=${enc(m)}`);
}
const g = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const n = (fd: FormData, k: string) => (g(fd, k) ? Number(g(fd, k)) : undefined);

export async function newProduct(fd: FormData) {
  const u = await guard();
  await run("/dashboard/products", async () => {
    const id = await createProduct(u.org_id!, u, { name: g(fd, "name"), description: g(fd, "description"), category: g(fd, "category") });
    if (g(fd, "amount")) await createPrice(u.org_id!, u, { productId: id, amountMinor: toMinor(g(fd, "amount")), type: g(fd, "type") === "recurring" ? "recurring" : "one_time", interval: g(fd, "interval") || "month", trialDays: n(fd, "trial"), nickname: g(fd, "nickname") || undefined });
  }, "Produit créé");
}
export async function newPrice(productId: string, fd: FormData) {
  const u = await guard();
  await run("/dashboard/products", () => createPrice(u.org_id!, u, { productId, amountMinor: toMinor(g(fd, "amount")), type: g(fd, "type") === "recurring" ? "recurring" : "one_time", interval: g(fd, "interval") || "month", trialDays: n(fd, "trial"), nickname: g(fd, "nickname") || undefined }).then(() => undefined), "Prix ajouté");
}
export async function archiveItem(table: "products" | "prices" | "payment_links" | "coupons", back: string, id: string) {
  const u = await guard(); await run(back, () => archive(u.org_id!, u, table, id), "Archivé");
}
export async function newCoupon(fd: FormData) {
  const u = await guard();
  await run("/dashboard/products", () => createCoupon(u.org_id!, u, { code: g(fd, "code"), percent: n(fd, "percent"), amountMinor: g(fd, "amount") ? toMinor(g(fd, "amount")) : undefined, max: n(fd, "max"), days: n(fd, "days") }).then(() => undefined), "Code promo créé");
}
export async function newLink(fd: FormData) {
  const u = await guard();
  await run("/dashboard/links", () => createLink(u.org_id!, u, { type: g(fd, "price") ? "product" : "fixed", priceId: g(fd, "price") || undefined, amountMinor: g(fd, "amount") ? toMinor(g(fd, "amount")) : undefined, quantity: n(fd, "quantity"), description: g(fd, "description"), category: g(fd, "category"), reusable: g(fd, "mode") !== "single", maxUses: n(fd, "max_uses"), expiresInDays: n(fd, "days"), requireEmail: fd.get("require_email") === "on", theme: g(fd, "theme") }).then(() => undefined), "Lien créé");
}
export async function newInvoice(fd: FormData) {
  const u = await guard(); let id = "";
  await run("/dashboard/invoices", async () => {
    const lines = [1, 2, 3].map((i) => ({ description: g(fd, `d${i}`), quantity: Number(g(fd, `q${i}`) || 1), unit_amount_minor: g(fd, `u${i}`) ? toMinor(g(fd, `u${i}`)) : 0 })).filter((l) => l.description);
    id = (await createInvoice(u.org_id!, u, { customerName: g(fd, "name"), customerEmail: g(fd, "email"), lines, taxBps: Math.round(Number(g(fd, "tax") || 0) * 100), discountMinor: g(fd, "discount") ? toMinor(g(fd, "discount")) : 0, dueDays: n(fd, "due"), notes: g(fd, "notes") }))!;
    if (g(fd, "send") === "1") await finalizeInvoice(u.org_id!, u, id);
    return `/dashboard/invoices/${id}`;
  }, g(fd, "send") === "1" ? "Facture émise" : "Brouillon créé");
}
export async function sendInvoice(id: string) { const u = await guard(); await run(`/dashboard/invoices/${id}`, () => finalizeInvoice(u.org_id!, u, id).then(() => undefined), "Facture émise"); }
export async function voidInv(id: string) { const u = await guard(); await run(`/dashboard/invoices/${id}`, () => voidInvoice(u.org_id!, u, id), "Facture annulée"); }
export async function creditNote(id: string, fd: FormData) {
  const u = await requireUser("merchant", "payments:refund"); await requireStepUp(u);
  await run(`/dashboard/invoices/${id}`, () => createCreditNote(u, u.org_id!, id, toMinor(g(fd, "amount")), g(fd, "reason")).then(() => undefined), "Avoir émis et remboursement effectué");
}
export async function newSubscription(fd: FormData) {
  const u = await guard();
  await run("/dashboard/subscriptions", () => createSubscription(u.org_id!, u, { priceId: g(fd, "price"), email: g(fd, "email"), name: g(fd, "name") }).then(() => undefined), "Abonnement créé — première facture émise");
}
export async function cancelSub(id: string, atEnd: boolean) { const u = await guard(); await run("/dashboard/subscriptions", () => cancelSubscription(u.org_id!, u, id, atEnd), atEnd ? "Résiliation programmée en fin de période" : "Abonnement résilié"); }
export async function billingNow() {
  const u = await guard();
  await run("/dashboard/subscriptions", async () => { const r = await runBilling(); void u; }, "Cycle de facturation exécuté");
}
// ----- public (no session): server derives every amount -----
export async function linkPay(slug: string, fd: FormData) {
  let to = `/l/${slug}`;
  try { to = `/pay/${await startLinkCheckout(slug, { email: g(fd, "email"), name: g(fd, "name"), coupon: g(fd, "coupon") })}`; } catch (e) { to += `?e=${enc((e as Error).message)}`; }
  redirect(to);
}
export async function invoicePay(token: string) {
  let to = `/i/${token}`;
  try { to = `/pay/${await payInvoice(token)}`; } catch (e) { to += `?e=${enc((e as Error).message)}`; }
  redirect(to);
}
