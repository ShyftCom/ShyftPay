import { tracedLoop, bg } from "./telemetry";
import { randomUUID } from "node:crypto";
import { q, withTx, num, type Tx } from "./db";
import { audit } from "./audit";
import { createPayment, refundPayment } from "./payments";
import { emitEvent } from "./webhooks";
import { buildPdf, pdfMoney, type PLine } from "./pdf";
import { emailTo } from "./notify";
import { fmtMoney, type Lang } from "./mail-templates";

type Actor = { id: string; role: string; org_id?: string | null };
export type Line = { description: string; quantity: number; unit_amount_minor: number; price_id?: string | null };
const MIN = 100;

export function computeTotals(lines: Line[], discount: number, taxBps: number) {
  if (!lines.length || lines.length > 50) throw new Error("1 à 50 lignes");
  for (const l of lines) { if (!l.description.trim() || l.description.length > 200 || !Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > 100000 || !Number.isInteger(l.unit_amount_minor) || l.unit_amount_minor < 0) throw new Error("Ligne invalide"); }
  const subtotal = lines.reduce((s, l) => s + l.quantity * l.unit_amount_minor, 0);
  if (!Number.isInteger(discount) || discount < 0 || discount > subtotal) throw new Error("Remise invalide");
  if (!Number.isInteger(taxBps) || taxBps < 0 || taxBps > 10000) throw new Error("Taux de taxe invalide");
  const tax = Math.floor(((subtotal - discount) * taxBps) / 10000), total = subtotal - discount + tax;
  if (total < MIN) throw new Error("Total trop faible (minimum 1,00 DZD)");
  return { subtotal, tax, total };
}
const STATUS: Record<string, Record<Lang, string>> = { soon: { fr: "arrive bientôt à échéance", en: "is due soon", ar: "تستحق قريبًا" }, due: { fr: "est à échéance aujourd’hui", en: "is due today", ar: "مستحقة اليوم" }, late: { fr: "est en retard de paiement", en: "is overdue", ar: "متأخرة السداد" } };
/** Customer-facing invoice emails (issued / reminders). Idempotent through the dedupe key. */
export async function invoiceMail(invoiceId: string, template: "invoice_issued" | "invoice_reminder", dedupeKey: string, state?: "soon" | "due" | "late", tx?: Tx) {
  const i = (await q<{ number: string; customer_name: string; customer_email: string; total_minor: string; due_date: string; token: string; org_id: string; org: string }>("select i.number,i.customer_name,i.customer_email,i.total_minor,i.due_date,i.token,i.org_id,o.name org from invoices i join organizations o on o.id=i.org_id where i.id=$1", [invoiceId], tx))[0]; if (!i) return;
  const lang: Lang = "fr"; await emailTo({ to: i.customer_email, lang, template, data: { customer: i.customer_name, merchant: i.org, number: i.number, total: fmtMoney(i.total_minor, lang), due: i.due_date ? new Date(i.due_date).toISOString().slice(0, 10) : "", status: state ? STATUS[state][lang] : "" }, url: `/i/${i.token}`, dedupeKey, orgId: i.org_id }, tx);
}
const ev = (tx: Tx | undefined, id: string, kind: string, body: string) => q("insert into invoice_events(invoice_id,kind,body) values($1,$2,$3)", [id, kind, body], tx);

// ---------- invoices ----------
export type InvoiceInput = { customerName: string; customerEmail: string; lines: Line[]; discountMinor?: number; taxBps?: number; dueDays?: number; notes?: string; category?: string };
export async function createInvoice(orgId: string, a: Actor, i: InvoiceInput, extra?: { subscriptionId: string; periodStart: Date; periodEnd: Date }, tx?: Tx) {
  const name = i.customerName.trim(), email = i.customerEmail.trim().toLowerCase();
  if (name.length < 2 || name.length > 120 || !/^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/.test(email)) throw new Error("Client invalide");
  const t = computeTotals(i.lines, i.discountMinor ?? 0, i.taxBps ?? 0);
  const run = async (c: Tx) => {
    const id = (await q<{ id: string }>(`insert into invoices(org_id,customer_name,customer_email,subtotal_minor,discount_minor,tax_bps,tax_minor,total_minor,due_days,notes,category,subscription_id,period_start,period_end,created_by)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) on conflict (subscription_id, period_start) do nothing returning id`,
      [orgId, name, email, t.subtotal, i.discountMinor ?? 0, i.taxBps ?? 0, t.tax, t.total, Math.min(90, Math.max(0, i.dueDays ?? 15)), i.notes?.slice(0, 500) ?? null, i.category ?? "service", extra?.subscriptionId ?? null, extra?.periodStart.toISOString() ?? null, extra?.periodEnd.toISOString() ?? null, a.id], c))[0]?.id;
    if (!id) return null; // idempotent subscription period
    for (const l of i.lines) await q("insert into invoice_lines(invoice_id,description,quantity,unit_amount_minor,price_id) values($1,$2,$3,$4,$5)", [id, l.description.trim(), l.quantity, l.unit_amount_minor, l.price_id ?? null], c);
    await ev(c, id, "created", "Brouillon créé");
    return id;
  };
  return tx ? run(tx) : withTx(run);
}
/** Draft -> open: assigns the next gapless number per org/year, fixes the due date, locks lines and totals (also enforced by DB triggers). */
export async function finalizeInvoice(orgId: string, a: Actor, id: string, tx?: Tx, now = new Date()) {
  const run = async (c: Tx) => {
    const inv = (await q<{ status: string; due_days: number }>("select status,due_days from invoices where id=$1 and org_id=$2 for update", [id, orgId], c))[0];
    if (!inv) throw new Error("Facture introuvable"); if (inv.status !== "draft") throw new Error("Facture déjà émise");
    const y = new Date().getUTCFullYear();
    const n = (await q<{ last: number }>("insert into invoice_counters(org_id,year,last) values($1,$2,1) on conflict (org_id,year) do update set last=invoice_counters.last+1 returning last", [orgId, y], c))[0].last;
    const number = `INV-${y}-${String(n).padStart(6, "0")}`;
    await q("update invoices set status='open', number=$2, issued_at=$4::timestamptz, due_date=$4::timestamptz+make_interval(days=>$3) where id=$1", [id, number, inv.due_days, now.toISOString()], c);
    await ev(c, id, "finalized", `Facture ${number} émise`);
    await audit({ actorId: a.id, role: a.role, action: "invoice.finalized", resource: "invoice", resourceId: id, meta: { number } }, c);
    await emitEvent(orgId, "invoice.finalized", { id, number }, c);
    await invoiceMail(id, "invoice_issued", `inv-issued:${id}`, undefined, c);
    return number;
  };
  return tx ? run(tx) : withTx(run);
}
export async function voidInvoice(orgId: string, a: Actor, id: string) {
  await withTx(async (tx) => {
    const inv = (await q<{ status: string }>("select status from invoices where id=$1 and org_id=$2 for update", [id, orgId], tx))[0];
    if (!inv) throw new Error("Facture introuvable"); if (!["draft", "open"].includes(inv.status)) throw new Error("Seules les factures brouillon ou ouvertes peuvent être annulées");
    await q("update invoices set status='void' where id=$1", [id], tx); await ev(tx, id, "void", "Facture annulée");
    await audit({ actorId: a.id, role: a.role, action: "invoice.voided", resource: "invoice", resourceId: id }, tx);
  });
}
/** One payment per invoice (idempotency key), retried in place: no double charge is possible. */
export async function payInvoice(token: string) {
  if (!/^[0-9a-f]{64}$/.test(token)) throw new Error("Facture introuvable");
  const inv = (await q<{ id: string; org_id: string; status: string; total_minor: string; number: string; customer_email: string; category: string }>("select id,org_id,status,total_minor,number,customer_email,category from invoices where token=$1", [token]))[0];
  if (!inv) throw new Error("Facture introuvable"); if (inv.status !== "open") throw new Error(inv.status === "paid" ? "Facture déjà payée" : "Facture non payable");
  return createPayment(inv.org_id, { amount: num(inv.total_minor), description: `Facture ${inv.number}`, email: inv.customer_email, category: inv.category, invoiceId: inv.id, idem: `inv:${inv.id}` });
}

// ---------- credit notes ----------
export async function createCreditNote(a: Actor, orgId: string, invoiceId: string, amount: number, reason: string) {
  if (!Number.isInteger(amount) || amount <= 0) throw new Error("Montant invalide");
  if (reason.trim().length < 3) throw new Error("Motif requis");
  const cnId = randomUUID();
  const info = await withTx(async (tx) => {
    const inv = (await q<{ status: string; total_minor: string; payment_id: string | null }>("select status,total_minor,payment_id from invoices where id=$1 and org_id=$2 for update", [invoiceId, orgId], tx))[0];
    if (!inv) throw new Error("Facture introuvable"); if (inv.status !== "paid" || !inv.payment_id) throw new Error("Un avoir ne peut être émis que sur une facture payée");
    const used = num((await q<{ s: string }>("select coalesce(sum(amount_minor),0) s from credit_notes where invoice_id=$1 and status in ('pending','issued')", [invoiceId], tx))[0].s);
    if (used + amount > num(inv.total_minor)) throw new Error("Le total des avoirs dépasse le montant de la facture");
    const y = new Date().getUTCFullYear();
    const n = (await q<{ c: string }>("select count(*)+1 c from credit_notes where org_id=$1 and extract(year from created_at)=$2", [orgId, y], tx))[0].c;
    const number = `CN-${y}-${String(n).padStart(6, "0")}`;
    await q("insert into credit_notes(id,org_id,invoice_id,number,amount_minor,reason,created_by) values($1,$2,$3,$4,$5,$6,$7)", [cnId, orgId, invoiceId, number, amount, reason.trim(), a.id], tx);
    return { paymentId: inv.payment_id, number };
  });
  try {
    await refundPayment({ id: a.id, role: a.role, org_id: orgId }, info.paymentId, amount, `Avoir ${info.number}: ${reason.trim()}`, `cn:${cnId}`);
    await q("update credit_notes set status='issued' where id=$1", [cnId]);
    await q("insert into invoice_events(invoice_id,kind,body) values($1,'credit_note',$2)", [invoiceId, `Avoir ${info.number} émis`]);
    await audit({ actorId: a.id, role: a.role, action: "credit_note.issued", resource: "credit_note", resourceId: cnId, meta: { amount } });
    return info.number;
  } catch (e) { await q("update credit_notes set status='failed' where id=$1", [cnId]); throw e; }
}

// ---------- subscriptions ----------
export function addInterval(from: Date, interval: string, count: number) {
  const d = new Date(from);
  if (interval === "week") { d.setUTCDate(d.getUTCDate() + 7 * count); return d; }
  const months = interval === "year" ? 12 * count : count, day = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + months);
  const dim = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(day, dim)); return d;
}
type PriceRow = { id: string; amount_minor: string; interval: string; interval_count: number; trial_days: number; type: string; product: string; nickname: string | null; category: string };
const priceFor = async (orgId: string, priceId: string, tx?: Tx) => (await q<PriceRow>("select p.id,p.amount_minor,p.interval,p.interval_count,p.trial_days,p.type,pr.name product,p.nickname,pr.category from prices p join products pr on pr.id=p.product_id where p.id=$1 and p.org_id=$2 and p.active", [priceId, orgId], tx))[0];
const lineFor = (p: PriceRow, from: Date, to: Date): Line => ({ description: `${p.product}${p.nickname ? ` (${p.nickname})` : ""} — ${from.toISOString().slice(0, 10)} / ${to.toISOString().slice(0, 10)}`, quantity: 1, unit_amount_minor: num(p.amount_minor), price_id: p.id });

/** Automatic charging needs provider support + customer mandate, so each cycle produces an invoice the customer pays via link (see reminders). */
export async function createSubscription(orgId: string, a: Actor, i: { priceId: string; email: string; name: string }, now = new Date()) {
  const p = await priceFor(orgId, i.priceId); if (!p || p.type !== "recurring") throw new Error("Prix récurrent introuvable");
  return withTx(async (tx) => {
    const trial = p.trial_days > 0;
    const end = trial ? new Date(now.getTime() + p.trial_days * 86_400_000) : addInterval(now, p.interval, p.interval_count);
    const id = (await q<{ id: string }>("insert into subscriptions(org_id,price_id,customer_name,customer_email,status,current_period_start,current_period_end) values($1,$2,$3,$4,$5,$6,$7) returning id", [orgId, p.id, i.name.trim(), i.email.trim().toLowerCase(), trial ? "trialing" : "incomplete", now.toISOString(), end.toISOString()], tx))[0].id;
    if (!trial) { const inv = await createInvoice(orgId, a, { customerName: i.name, customerEmail: i.email, lines: [lineFor(p, now, end)], dueDays: 7, category: p.category }, { subscriptionId: id, periodStart: now, periodEnd: end }, tx); if (inv) await finalizeInvoice(orgId, a, inv, tx, now); }
    await audit({ actorId: a.id, role: a.role, action: "subscription.created", resource: "subscription", resourceId: id }, tx);
    return id;
  });
}
export async function cancelSubscription(orgId: string, a: Actor, id: string, atPeriodEnd: boolean) {
  await withTx(async (tx) => {
    const s = (await q<{ status: string }>("select status from subscriptions where id=$1 and org_id=$2 for update", [id, orgId], tx))[0];
    if (!s || s.status === "canceled") throw new Error("Abonnement introuvable ou déjà résilié");
    if (atPeriodEnd && ["active", "trialing"].includes(s.status)) await q("update subscriptions set cancel_at_period_end=true where id=$1", [id], tx);
    else { await q("update subscriptions set status='canceled', canceled_at=now() where id=$1", [id], tx); await q("update invoices set status='void' where subscription_id=$1 and status in ('draft','open')", [id], tx); }
    await audit({ actorId: a.id, role: a.role, action: "subscription.canceled", resource: "subscription", resourceId: id, meta: { atPeriodEnd } }, tx);
  });
}

export const REMINDER_OFFSET_DAYS = [-3, 0, 3, 7]; // relative to due date
/** Idempotent billing pass: next-period invoices, past-due flags, cancellations, reminder records. Safe to run repeatedly. */
async function _runBilling(now = new Date()) {
  const out = { invoices: 0, canceled: 0, pastDue: 0, reminders: 0 };
  const actor = { id: "00000000-0000-0000-0000-000000000000", role: "system" };
  const subs = await q<{ id: string; org_id: string; price_id: string; customer_name: string; customer_email: string; status: string; current_period_end: string; cancel_at_period_end: boolean }>(
    "select * from subscriptions where status in ('active','trialing') and current_period_end <= $1::timestamptz + interval '3 days'", [now.toISOString()]);
  for (const s of subs) {
    if (s.cancel_at_period_end) { if (new Date(s.current_period_end) <= now) { await q("update subscriptions set status='canceled', canceled_at=$2 where id=$1", [s.id, now.toISOString()]); out.canceled++; } continue; }
    const p = await priceFor(s.org_id, s.price_id); if (!p) continue;
    const start = new Date(s.current_period_end), end = addInterval(start, p.interval, p.interval_count);
    const made = await withTx(async (tx) => {
      const id = await createInvoice(s.org_id, actor, { customerName: s.customer_name, customerEmail: s.customer_email, lines: [lineFor(p, start, end)], dueDays: 7, category: p.category }, { subscriptionId: s.id, periodStart: start, periodEnd: end }, tx);
      if (id) await finalizeInvoice(s.org_id, actor, id, tx, now); return !!id;
    });
    if (made) out.invoices++;
  }
  // overdue handling
  const overdue = await q<{ id: string; subscription_id: string | null; org_id: string; due_date: string }>("select id,subscription_id,org_id,due_date from invoices where status='open' and due_date < $1::timestamptz", [now.toISOString()]);
  for (const i of overdue) {
    if (!i.subscription_id) continue;
    const days = (now.getTime() - new Date(i.due_date).getTime()) / 86_400_000;
    if (days > 14) { await withTx(async (tx) => { await q("update invoices set status='uncollectible' where id=$1 and status='open'", [i.id], tx); await q("update subscriptions set status='canceled', canceled_at=$2 where id=$1 and status<>'canceled'", [i.subscription_id, now.toISOString()], tx); await ev(tx, i.id, "uncollectible", "Impayée > 14 jours : abonnement résilié"); }); out.canceled++; }
    else { const r = await q<{ id: string }>("update subscriptions set status='past_due' where id=$1 and status='active' returning id", [i.subscription_id]); if (r.length) { out.pastDue++; await emitEvent(i.org_id, "subscription.past_due", { id: i.subscription_id, invoice_id: i.id }); } }
  }
  // reminders: recorded here; delivery is delegated to the email provider adapter (not configured yet)
  const open = await q<{ id: string; due_date: string; reminder_count: number }>("select id,due_date,reminder_count from invoices where status='open' and due_date is not null and reminder_count < $1", [REMINDER_OFFSET_DAYS.length]);
  for (const i of open) {
    const at = new Date(new Date(i.due_date).getTime() + REMINDER_OFFSET_DAYS[i.reminder_count] * 86_400_000);
    if (now >= at) { const r = await q("update invoices set reminder_count=reminder_count+1 where id=$1 and reminder_count=$2 returning id", [i.id, i.reminder_count]); if (r.length) { const off = REMINDER_OFFSET_DAYS[i.reminder_count]; await invoiceMail(i.id, "invoice_reminder", `inv-rem:${i.id}:${i.reminder_count}`, off < 0 ? "soon" : off === 0 ? "due" : "late"); await ev(undefined, i.id, "reminder", `Rappel ${i.reminder_count + 1}/${REMINDER_OFFSET_DAYS.length} envoyé au client (file d’envoi email)`); out.reminders++; } }
  }
  return out;
}
// ---------- PDF ----------
type InvRow = { number: string | null; status: string; customer_name: string; customer_email: string; subtotal_minor: string; discount_minor: string; tax_bps: number; tax_minor: string; total_minor: string; currency: string; due_date: string | null; issued_at: string | null; notes: string | null; org: string };
export async function invoicePdf(invoiceId: string, lang: "fr" | "en" = "fr") {
  const inv = (await q<InvRow>("select i.*,o.name org from invoices i join organizations o on o.id=i.org_id where i.id=$1", [invoiceId]))[0]; if (!inv) return null;
  const lines = await q<Line>("select description,quantity,unit_amount_minor from invoice_lines where invoice_id=$1", [invoiceId]);
  const T = lang === "en" ? { t: "INVOICE", to: "Billed to", date: "Issued", due: "Due", d: "Description", q: "Qty", u: "Unit price", a: "Amount", sub: "Subtotal", disc: "Discount", tax: "Tax", tot: "Total", draft: "DRAFT", note: "SANDBOX DOCUMENT — not a valid tax invoice" }
    : { t: "FACTURE", to: "Facturé à", date: "Émise le", due: "Échéance", d: "Description", q: "Qté", u: "Prix unitaire", a: "Montant", sub: "Sous-total", disc: "Remise", tax: "Taxe", tot: "Total", draft: "BROUILLON", note: "DOCUMENT SANDBOX — ne constitue pas une facture fiscale valide" };
  const pages: PLine[][] = []; let p: PLine[] = []; let y = 790;
  const head = () => { p.push({ x: 50, y: 800, text: inv.org, size: 16, bold: true }, { x: 545, y: 800, text: T.t, size: 16, bold: true, align: "r" }, { x: 545, y: 782, text: inv.number ?? T.draft, size: 10, align: "r" }); y = 750; };
  head();
  p.push({ x: 50, y, text: T.to, size: 9, bold: true }, { x: 50, y: y - 13, text: inv.customer_name }, { x: 50, y: y - 26, text: inv.customer_email, size: 9 });
  if (inv.issued_at) p.push({ x: 545, y, text: `${T.date}: ${new Date(inv.issued_at).toISOString().slice(0, 10)}`, align: "r", size: 9 });
  if (inv.due_date) p.push({ x: 545, y: y - 13, text: `${T.due}: ${new Date(inv.due_date).toISOString().slice(0, 10)}`, align: "r", size: 9 });
  y -= 60; const th = () => { p.push({ x: 50, y, text: T.d, bold: true, size: 9 }, { x: 360, y, text: T.q, bold: true, size: 9, align: "r" }, { x: 450, y, text: T.u, bold: true, size: 9, align: "r" }, { x: 545, y, text: T.a, bold: true, size: 9, align: "r" }); y -= 16; }; th();
  for (const l of lines) {
    if (y < 150) { pages.push(p); p = []; head(); th(); }
    p.push({ x: 50, y, text: l.description.slice(0, 62), size: 9 }, { x: 360, y, text: String(l.quantity), size: 9, align: "r" }, { x: 450, y, text: pdfMoney(l.unit_amount_minor, inv.currency), size: 9, align: "r" }, { x: 545, y, text: pdfMoney(l.quantity * num(l.unit_amount_minor), inv.currency), size: 9, align: "r" }); y -= 15;
  }
  y -= 10; const row = (k: string, v: string, b = false) => { p.push({ x: 450, y, text: k, size: 10, bold: b, align: "r" }, { x: 545, y, text: v, size: 10, bold: b, align: "r" }); y -= 15; };
  row(T.sub, pdfMoney(inv.subtotal_minor, inv.currency)); if (num(inv.discount_minor)) row(T.disc, `- ${pdfMoney(inv.discount_minor, inv.currency)}`);
  if (inv.tax_bps) row(`${T.tax} (${(inv.tax_bps / 100).toFixed(inv.tax_bps % 100 ? 2 : 0)}%)`, pdfMoney(inv.tax_minor, inv.currency)); row(T.tot, pdfMoney(inv.total_minor, inv.currency), true);
  if (inv.notes) p.push({ x: 50, y: y - 20, text: inv.notes.slice(0, 100), size: 9 });
  p.push({ x: 50, y: 40, text: T.note, size: 8 }); pages.push(p);
  return buildPdf(pages);
}
/** Credit note document. Only issued notes (refund executed) have one. Tax included in the amount is apportioned cumulatively so successive notes never exceed the invoice tax. */
export async function creditNotePdf(creditNoteId: string, lang: "fr" | "en" = "fr") {
  const c = (await q<{ number: string; invoice_id: string; amount_minor: string; reason: string | null; created_at: string; inv_number: string; issued_at: string; total_minor: string; tax_minor: string; tax_bps: number; currency: string; customer_name: string; customer_email: string; org: string }>(
    "select c.number,c.invoice_id,c.amount_minor,c.reason,c.created_at,i.number inv_number,i.issued_at,i.total_minor,i.tax_minor,i.tax_bps,i.currency,i.customer_name,i.customer_email,o.name org from credit_notes c join invoices i on i.id=c.invoice_id join organizations o on o.id=c.org_id where c.id=$1 and c.status='issued'", [creditNoteId]))[0];
  if (!c) return null;
  const prior = BigInt((await q<{ s: string }>("select coalesce(sum(amount_minor),0) s from credit_notes where invoice_id=$1 and status='issued' and number<$2", [c.invoice_id, c.number]))[0].s);
  const amount = BigInt(c.amount_minor), total = BigInt(c.total_minor), taxAll = BigInt(c.tax_minor);
  const tax = total > 0n ? (taxAll * (prior + amount)) / total - (taxAll * prior) / total : 0n;
  const T = lang === "en" ? { t: "CREDIT NOTE", to: "Billed to", date: "Issued", ref: "Corrects invoice", of: "dated", why: "Reason", ex: "Amount excl. tax", tax: "Tax", tot: "Total credited", note: "SANDBOX DOCUMENT — not a valid tax document" }
    : { t: "AVOIR", to: "Facturé à", date: "Émis le", ref: "Rectifie la facture", of: "du", why: "Motif", ex: "Montant HT", tax: "Taxe", tot: "Total crédité", note: "DOCUMENT SANDBOX — ne constitue pas un document fiscal valide" };
  const day = (d: string) => new Date(d).toISOString().slice(0, 10);
  const p: PLine[] = [{ x: 50, y: 800, text: c.org, size: 16, bold: true }, { x: 545, y: 800, text: T.t, size: 16, bold: true, align: "r" }, { x: 545, y: 782, text: c.number, align: "r" },
    { x: 50, y: 750, text: T.to, size: 9, bold: true }, { x: 50, y: 737, text: c.customer_name }, { x: 50, y: 724, text: c.customer_email, size: 9 }, { x: 545, y: 750, text: `${T.date}: ${day(c.created_at)}`, size: 9, align: "r" },
    { x: 50, y: 690, text: `${T.ref} ${c.inv_number} ${T.of} ${day(c.issued_at)}`, bold: true }];
  const why = `${T.why}: ${c.reason ?? ""}`; let y = 670; for (let i = 0; i < why.length; i += 90, y -= 14) p.push({ x: 50, y, text: why.slice(i, i + 90) });
  y -= 16; const row = (k: string, v: bigint, bold = false) => { p.push({ x: 450, y, text: k, bold, align: "r" }, { x: 545, y, text: pdfMoney(v.toString(), c.currency), bold, align: "r" }); y -= 15; };
  if (c.tax_bps) { row(T.ex, amount - tax); row(`${T.tax} (${(c.tax_bps / 100).toFixed(c.tax_bps % 100 ? 2 : 0)}%)`, tax); }
  row(T.tot, amount, true);
  p.push({ x: 50, y: 40, text: T.note, size: 8 });
  return buildPdf([p]);
}
export const runBilling = tracedLoop("job.billing", _runBilling);
