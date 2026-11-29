import { randomUUID } from "node:crypto";
import { q, num } from "./db";
import { audit } from "./audit";
import { can, type Perm } from "./rbac";
import { encryptFile, decryptFile } from "./crypto";
import { putObject, getObject } from "./storage";
import { buildXlsx, type Cell } from "./xlsx";
import { buildPdf, pdfMoney, type PLine } from "./pdf";
import { notifyOrg } from "./notify";
import { startOfDay, type Range } from "./analytics";

export const MAX_ROWS = 50_000, PDF_ROWS = 300;
export type Kind = "text" | "money" | "int" | "date" | "datetime";
export type Col = { key: string; label: string; kind: Kind };
export type Ctx = { orgId: string | null; range: Range; includePii: boolean; q?: string };
type Row = Record<string, string | number | null>;
export type Def = { title: string; audience: "merchant" | "staff"; perm: Perm; cols: Col[]; fetch: (c: Ctx) => Promise<Row[]> };
const OK = "('succeeded','partially_refunded','refunded')";
const a = (c: Ctx) => [c.orgId, c.range.from.toISOString(), c.range.to.toISOString()];
const iso = (v: unknown) => (v ? new Date(String(v)).toISOString() : null);
/** Masks an email to its first letter + domain: enough to reconcile, not enough to identify. */
export const maskEmail = (e: string | null) => (e ? e.replace(/^(.).*(@.*)$/, "$1***$2") : null);
const like = (s?: string) => (s?.trim() ? `%${s.trim().slice(0, 80).replace(/[%_\\]/g, "\\$&")}%` : null);

export const REPORTS: Record<string, Def> = {
  sales: { title: "Transactions", audience: "merchant", perm: "reports:export",
    cols: [{ key: "date", label: "Date", kind: "datetime" }, { key: "id", label: "Référence", kind: "text" }, { key: "amount", label: "Montant (DZD)", kind: "money" }, { key: "fee", label: "Frais (DZD)", kind: "money" }, { key: "refunded", label: "Remboursé (DZD)", kind: "money" }, { key: "net", label: "Net (DZD)", kind: "money" }, { key: "status", label: "Statut", kind: "text" }, { key: "category", label: "Catégorie", kind: "text" }, { key: "customer", label: "Client", kind: "text" }, { key: "description", label: "Description", kind: "text" }],
    async fetch(c) {
      const rows = await q<{ created_at: string; id: string; amount_minor: string; fee_minor: string; refunded_minor: string; status: string; category: string; customer_email: string | null; description: string | null }>(
        `select created_at,id,amount_minor,fee_minor,refunded_minor,status,category,customer_email,description from payments where org_id=$1 and created_at >= $2 and created_at < $3 and ($4::text is null or description ilike $4 or id::text ilike $4 or status ilike $4 or customer_email ilike $4) order by created_at desc limit ${MAX_ROWS + 1}`, [...a(c), like(c.q)]);
      return rows.map((r) => ({ date: iso(r.created_at), id: r.id, amount: num(r.amount_minor), fee: num(r.fee_minor), refunded: num(r.refunded_minor), net: ["succeeded", "partially_refunded", "refunded"].includes(r.status) ? num(r.amount_minor) - num(r.fee_minor) - num(r.refunded_minor) : 0, status: r.status, category: r.category, customer: c.includePii ? r.customer_email : maskEmail(r.customer_email), description: r.description }));
    } },
  refunds: { title: "Remboursements", audience: "merchant", perm: "reports:export",
    cols: [{ key: "date", label: "Date", kind: "datetime" }, { key: "payment", label: "Paiement", kind: "text" }, { key: "amount", label: "Montant (DZD)", kind: "money" }, { key: "reason", label: "Motif", kind: "text" }],
    async fetch(c) { return (await q<{ created_at: string; payment_id: string; amount_minor: string; reason: string | null }>(`select r.created_at,r.payment_id,r.amount_minor,r.reason from refunds r join payments p on p.id=r.payment_id where p.org_id=$1 and r.created_at >= $2 and r.created_at < $3 order by r.created_at desc limit ${MAX_ROWS + 1}`, a(c))).map((r) => ({ date: iso(r.created_at), payment: r.payment_id, amount: num(r.amount_minor), reason: r.reason })); } },
  settlements: { title: "Règlements", audience: "merchant", perm: "reports:export",
    cols: [{ key: "requested", label: "Demandé le", kind: "datetime" }, { key: "confirmed", label: "Confirmé le", kind: "datetime" }, { key: "order", label: "Commande", kind: "text" }, { key: "amount", label: "Montant net (DZD)", kind: "money" }, { key: "status", label: "Statut", kind: "text" }, { key: "hours", label: "Délai (h)", kind: "int" }],
    async fetch(c) { return (await q<{ created_at: string; confirmed_at: string | null; order_id: string; amount_minor: string; status: string; hrs: string | null }>(`select created_at,confirmed_at,order_id,amount_minor,status, extract(epoch from (confirmed_at - created_at))/3600 hrs from settlements where org_id=$1 and created_at >= $2 and created_at < $3 order by created_at desc limit ${MAX_ROWS + 1}`, a(c))).map((r) => ({ requested: iso(r.created_at), confirmed: iso(r.confirmed_at), order: r.order_id, amount: num(r.amount_minor), status: r.status, hours: r.hrs === null ? null : Math.round(Number(r.hrs)) })); } },
  invoices: { title: "Factures", audience: "merchant", perm: "reports:export",
    cols: [{ key: "number", label: "N°", kind: "text" }, { key: "customer", label: "Client", kind: "text" }, { key: "total", label: "Total (DZD)", kind: "money" }, { key: "tax", label: "Taxe (DZD)", kind: "money" }, { key: "status", label: "Statut", kind: "text" }, { key: "issued", label: "Émise le", kind: "date" }, { key: "due", label: "Échéance", kind: "date" }, { key: "paid", label: "Payée le", kind: "date" }, { key: "overdue", label: "Jours de retard", kind: "int" }],
    async fetch(c) { return (await q<{ number: string | null; customer_name: string; total_minor: string; tax_minor: string; status: string; issued_at: string | null; due_date: string | null; paid_at: string | null }>(`select number,customer_name,total_minor,tax_minor,status,issued_at,due_date,paid_at from invoices where org_id=$1 and status<>'draft' and issued_at >= $2 and issued_at < $3 order by issued_at desc limit ${MAX_ROWS + 1}`, a(c))).map((r) => ({ number: r.number, customer: r.customer_name, total: num(r.total_minor), tax: num(r.tax_minor), status: r.status, issued: iso(r.issued_at)?.slice(0, 10) ?? null, due: iso(r.due_date)?.slice(0, 10) ?? null, paid: iso(r.paid_at)?.slice(0, 10) ?? null, overdue: r.status === "open" && r.due_date && new Date(r.due_date) < new Date() ? Math.floor((Date.now() - new Date(r.due_date).getTime()) / 864e5) : 0 })); } },
  products: { title: "Revenus par produit", audience: "merchant", perm: "reports:export",
    cols: [{ key: "source", label: "Source", kind: "text" }, { key: "name", label: "Produit / ligne", kind: "text" }, { key: "revenue", label: "Revenu (DZD)", kind: "money" }, { key: "units", label: "Ventes", kind: "int" }],
    async fetch(c) {
      const l = await q<{ name: string; revenue: string; n: string }>(`select pd.name, sum(p.amount_minor) revenue, count(*) n from payments p join payment_links l on l.id=p.link_id join prices pr on pr.id=l.price_id join products pd on pd.id=pr.product_id where p.org_id=$1 and p.status in ${OK} and p.created_at >= $2 and p.created_at < $3 group by 1 order by 2 desc`, a(c));
      const i = await q<{ name: string; revenue: string; n: string }>(`select l.description name, sum(l.quantity*l.unit_amount_minor) revenue, sum(l.quantity) n from invoice_lines l join invoices i on i.id=l.invoice_id where i.org_id=$1 and i.status='paid' and i.paid_at >= $2 and i.paid_at < $3 group by 1 order by 2 desc`, a(c));
      return [...l.map((r) => ({ source: "lien de paiement", name: r.name, revenue: num(r.revenue), units: num(r.n) })), ...i.map((r) => ({ source: "facture", name: r.name, revenue: num(r.revenue), units: num(r.n) }))];
    } },
  transfers: { title: "Virements sortants", audience: "merchant", perm: "banking:read",
    cols: [{ key: "date", label: "Date", kind: "datetime" }, { key: "beneficiary", label: "Bénéficiaire", kind: "text" }, { key: "account", label: "Compte (4 derniers)", kind: "text" }, { key: "amount", label: "Montant (DZD)", kind: "money" }, { key: "status", label: "Statut", kind: "text" }, { key: "reference", label: "Référence", kind: "text" }],
    async fetch(c) { return (await q<{ created_at: string; name: string; last4: string; amount_minor: string; status: string; reference: string }>(`select t.created_at,b.name,b.last4,t.amount_minor,t.status,t.reference from transfers t join beneficiaries b on b.id=t.beneficiary_id where t.org_id=$1 and t.created_at >= $2 and t.created_at < $3 order by t.created_at desc limit ${MAX_ROWS + 1}`, a(c))).map((r) => ({ date: iso(r.created_at), beneficiary: r.name, account: `•••• ${r.last4}`, amount: num(r.amount_minor), status: r.status, reference: r.reference })); } },
  // ---- platform (staff) ----
  platform_daily: { title: "Plateforme — volume quotidien", audience: "staff", perm: "analytics:export",
    cols: [{ key: "day", label: "Jour", kind: "date" }, { key: "payments", label: "Paiements réussis", kind: "int" }, { key: "gpv", label: "Volume brut (DZD)", kind: "money" }, { key: "fees", label: "Frais (DZD)", kind: "money" }, { key: "failed", label: "Échecs", kind: "int" }],
    async fetch(c) { return (await q<{ d: string; n: string; gpv: string; fees: string; failed: string }>(`select to_char(date_trunc('day', created_at at time zone 'UTC'),'YYYY-MM-DD') d, count(*) filter (where status in ${OK}) n, coalesce(sum(amount_minor) filter (where status in ${OK}),0) gpv, coalesce(sum(fee_minor) filter (where status in ${OK}),0) fees, count(*) filter (where status='failed') failed from payments where created_at >= $2 and created_at < $3 and ($1::uuid is null or org_id=$1) group by 1 order by 1`, a(c))).map((r) => ({ day: r.d, payments: num(r.n), gpv: num(r.gpv), fees: num(r.fees), failed: num(r.failed) })); } },
  platform_merchants: { title: "Plateforme — par marchand", audience: "staff", perm: "analytics:export",
    cols: [{ key: "merchant", label: "Marchand", kind: "text" }, { key: "status", label: "Statut KYB", kind: "text" }, { key: "payments", label: "Paiements", kind: "int" }, { key: "gpv", label: "Volume brut (DZD)", kind: "money" }, { key: "fees", label: "Frais (DZD)", kind: "money" }, { key: "refunded", label: "Remboursé (DZD)", kind: "money" }, { key: "disputes", label: "Litiges", kind: "int" }],
    async fetch(c) { return (await q<{ name: string; status: string; n: string; gpv: string; fees: string; refunded: string; disp: string }>(`select o.name,o.status, count(p.id) filter (where p.status in ${OK}) n, coalesce(sum(p.amount_minor) filter (where p.status in ${OK}),0) gpv, coalesce(sum(p.fee_minor) filter (where p.status in ${OK}),0) fees, coalesce(sum(p.refunded_minor),0) refunded, (select count(*) from disputes d join orders od on od.id=d.order_id where od.org_id=o.id and d.created_at >= $2 and d.created_at < $3) disp from organizations o left join payments p on p.org_id=o.id and p.created_at >= $2 and p.created_at < $3 where ($1::uuid is null or true) group by o.id order by gpv desc limit ${MAX_ROWS}`, a(c))).map((r) => ({ merchant: r.name, status: r.status, payments: num(r.n), gpv: num(r.gpv), fees: num(r.fees), refunded: num(r.refunded), disputes: num(r.disp) })); } },
  platform_risk: { title: "Plateforme — tendances de risque", audience: "staff", perm: "analytics:export",
    cols: [{ key: "day", label: "Jour", kind: "date" }, { key: "decision", label: "Décision", kind: "text" }, { key: "events", label: "Évaluations", kind: "int" }, { key: "avg", label: "Score moyen", kind: "int" }],
    async fetch(c) { return (await q<{ d: string; decision: string; n: string; avg: string }>(`select to_char(date_trunc('day', created_at at time zone 'UTC'),'YYYY-MM-DD') d, decision, count(*) n, round(avg(score)) avg from risk_events where created_at >= $2 and created_at < $3 and ($1::uuid is null or true) group by 1,2 order by 1,2`, a(c))).map((r) => ({ day: r.d, decision: r.decision, events: num(r.n), avg: num(r.avg) })); } },
};

// ---------- rendering ----------
const major = (n: number) => Math.round(n) / 100;
/** CSV with RFC 4180 quoting, a UTF-8 BOM (Excel) and formula-injection protection: cells starting with = + - @ are neutralised. */
export function toCsv(cols: Col[], rows: Row[]): Buffer {
  const cell = (v: string | number | null, k: Kind) => { if (v === null || v === undefined) return ""; if (typeof v === "number") return k === "money" ? major(v).toFixed(2) : String(v); const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v; return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const head = cols.map((c) => cell(c.label, "text")).join(","); const body = rows.map((r) => cols.map((c) => cell(r[c.key] ?? null, c.kind)).join(","));
  return Buffer.from("﻿" + [head, ...body].join("\r\n") + "\r\n", "utf8");
}
export function toXlsx(title: string, cols: Col[], rows: Row[]): Buffer { return buildXlsx(title, cols.map((c) => c.label), rows.map((r) => cols.map((c): Cell => { const v = r[c.key] ?? null; return typeof v === "number" ? (c.kind === "money" ? major(v) : v) : v; }))); }
export function toPdf(title: string, subtitle: string, cols: Col[], rows: Row[], total: number): Buffer {
  const use = cols.slice(0, 7); const w = 495 / use.length; const pages: PLine[][] = []; let p: PLine[] = []; let y = 0;
  const head = () => { p = []; p.push({ x: 50, y: 800, text: title, size: 15, bold: true }, { x: 545, y: 800, text: "ShyftPay", size: 11, bold: true, align: "r" }, { x: 50, y: 784, text: subtitle, size: 8 }); y = 756; use.forEach((c, i) => p.push({ x: 50 + i * w, y, text: c.label.slice(0, Math.floor(w / 4.6)), size: 7.5, bold: true })); y -= 14; };
  head();
  for (const r of rows.slice(0, PDF_ROWS)) { if (y < 70) { pages.push(p); head(); } use.forEach((c, i) => { const v = r[c.key] ?? ""; const s = typeof v === "number" ? (c.kind === "money" ? pdfMoney(v).replace(" DZD", "") : String(v)) : c.kind === "datetime" || c.kind === "date" ? String(v).slice(0, c.kind === "date" ? 10 : 16).replace("T", " ") : String(v); p.push({ x: 50 + i * w, y, text: s.slice(0, Math.max(4, Math.floor(w / 4.1))), size: 7 }); }); y -= 12; }
  p.push({ x: 50, y: 40, text: `${Math.min(rows.length, PDF_ROWS)} ligne(s) affichée(s) sur ${total}${total > PDF_ROWS ? " - utilisez CSV/Excel pour l'export complet" : ""}. Document sandbox.`, size: 7 }); pages.push(p); return buildPdf(pages);
}
export type Format = "csv" | "xlsx" | "pdf";
export const MIME: Record<Format, string> = { csv: "text/csv; charset=utf-8", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pdf: "application/pdf" };
export async function generate(key: string, c: Ctx, format: Format) {
  const def = REPORTS[key]; if (!def) throw new Error("Rapport inconnu"); if (!["csv", "xlsx", "pdf"].includes(format)) throw new Error("Format inconnu");
  let rows = await def.fetch(c); const truncated = rows.length > MAX_ROWS; if (truncated) rows = rows.slice(0, MAX_ROWS);
  const sub = `Période ${c.range.from.toISOString().slice(0, 10)} → ${new Date(c.range.to.getTime() - 1).toISOString().slice(0, 10)}${c.orgId ? "" : " · toutes les entités"}`.replace("→", "au");
  const data = format === "csv" ? toCsv(def.cols, rows) : format === "xlsx" ? toXlsx(def.title, def.cols, rows) : toPdf(def.title, sub, def.cols, rows, rows.length);
  return { data, mime: MIME[format], rows: rows.length, truncated, filename: `${key}-${c.range.from.toISOString().slice(0, 10)}_${new Date(c.range.to.getTime() - 1).toISOString().slice(0, 10)}.${format}`, def };
}
/** Audited export. Authorization is checked here (and again by callers) so no entry point can skip it; PII needs its own permission. */
export async function exportReport(actor: { id: string; role: string; orgId: string | null; kind: "merchant" | "staff" }, key: string, range: Range, format: Format, opts: { q?: string; includePii?: boolean } = {}) {
  const def = REPORTS[key]; if (!def) throw new Error("Rapport inconnu");
  if (def.audience !== actor.kind) throw new Error("Rapport non disponible"); if (!can(actor.role, def.perm)) throw new Error("Permission refusée");
  if (actor.kind === "merchant" && !actor.orgId) throw new Error("Organisation requise");
  const pii = !!opts.includePii && actor.kind === "merchant" && can(actor.role, "reports:pii"); if (opts.includePii && !pii) throw new Error("Permission « données personnelles » requise");
  const out = await generate(key, { orgId: actor.kind === "merchant" ? actor.orgId : null, range, includePii: pii, q: opts.q }, format);
  await audit({ actorId: actor.id, role: actor.role, action: "report.exported", resource: "report", resourceId: key, meta: { format, rows: out.rows, pii, from: range.from.toISOString().slice(0, 10), to: range.to.toISOString().slice(0, 10), search: !!opts.q } });
  return out;
}

// ---------- scheduling ----------
export type Period = "last_7d" | "last_30d" | "last_month"; export type Freq = "weekly" | "monthly";
export function nextRun(freq: Freq, from = new Date()) { const d = startOfDay(from); d.setUTCHours(6); if (freq === "weekly") { do d.setUTCDate(d.getUTCDate() + 1); while (d.getUTCDay() !== 1); } else { d.setUTCMonth(d.getUTCMonth() + 1, 1); } return d; }
export function periodRange(p: Period, now = new Date()): Range { const today = startOfDay(now); if (p === "last_7d") return { from: new Date(today.getTime() - 7 * 864e5), to: today }; if (p === "last_30d") return { from: new Date(today.getTime() - 30 * 864e5), to: today }; const from = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)); return { from, to: new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)) }; }
export async function createSchedule(orgId: string, actor: { id: string; role: string }, i: { name: string; key: string; period: Period; frequency: Freq; format: Format }) {
  if (!can(actor.role, "reports:schedule")) throw new Error("Permission refusée"); const def = REPORTS[i.key]; if (!def || def.audience !== "merchant" || !can(actor.role, def.perm)) throw new Error("Rapport non programmable");
  if (!["last_7d", "last_30d", "last_month"].includes(i.period) || !["weekly", "monthly"].includes(i.frequency) || !["csv", "xlsx", "pdf"].includes(i.format)) throw new Error("Paramètres invalides"); const name = i.name.trim(); if (name.length < 3 || name.length > 80) throw new Error("Nom invalide");
  if (num((await q<{ n: string }>("select count(*) n from scheduled_reports where org_id=$1 and active", [orgId]))[0].n) >= 10) throw new Error("Maximum 10 rapports programmés");
  const id = (await q<{ id: string }>("insert into scheduled_reports(org_id,name,report_key,period,frequency,format,next_run_at,created_by) values($1,$2,$3,$4,$5,$6,$7,$8) returning id", [orgId, name, i.key, i.period, i.frequency, i.format, nextRun(i.frequency).toISOString(), actor.id]))[0].id;
  await audit({ actorId: actor.id, role: actor.role, action: "report.scheduled", resource: "scheduled_report", resourceId: id }); return id;
}
export async function deleteSchedule(orgId: string, actor: { id: string; role: string }, id: string) {
  if (!can(actor.role, "reports:schedule")) throw new Error("Permission refusée"); const r = await q("update scheduled_reports set active=false where id=$1 and org_id=$2 and active returning id", [id, orgId]); if (!r.length) throw new Error("Introuvable");
  await audit({ actorId: actor.id, role: actor.role, action: "report.schedule_removed", resource: "scheduled_report", resourceId: id });
}
/** Scheduled files never include personal data and are never attached to email: recipients get a notification and download from the secure area. */
export async function runSchedules(now = new Date()) {
  const due = await q<{ id: string; org_id: string; name: string; report_key: string; period: Period; frequency: Freq; format: Format; next_run_at: string }>("select * from scheduled_reports where active and next_run_at <= $1", [now.toISOString()]); let n = 0;
  for (const s of due) {
    const claim = await q("update scheduled_reports set next_run_at=$3, last_run_at=$2 where id=$1 and next_run_at=$4 returning id", [s.id, now.toISOString(), nextRun(s.frequency, now).toISOString(), s.next_run_at]); if (!claim.length) continue; // another worker took it
    const range = periodRange(s.period, now); const out = await generate(s.report_key, { orgId: s.org_id, range, includePii: false }, s.format);
    const key = randomUUID(); const { blob, dekEnc } = encryptFile(out.data); await putObject(key, blob);
    const run = (await q<{ id: string }>("insert into report_runs(org_id,schedule_id,report_key,period_from,period_to,format,rows,size,storage_key,dek_enc) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id", [s.org_id, s.id, s.report_key, range.from.toISOString(), range.to.toISOString(), s.format, out.rows, out.data.length, key, dekEnc]))[0].id;
    await notifyOrg(s.org_id, { category: "billing", template: "report_ready", data: { name: s.name, rows: out.rows }, url: `/dashboard/reports`, dedupeKey: `report:${run}`, inApp: { title: `Rapport prêt : ${s.name}`, body: `${out.rows} lignes` } }); n++;
  }
  return n;
}
export async function readRun(viewer: { kind: "merchant"; orgId: string; role: string; id: string } | { kind: "staff"; role: string; id: string }, id: string) {
  const r = (await q<{ org_id: string | null; report_key: string; format: Format; storage_key: string; dek_enc: string; period_from: string; period_to: string }>("select * from report_runs where id=$1", [id]))[0]; if (!r) return null;
  if (viewer.kind === "merchant" ? r.org_id !== viewer.orgId || !can(viewer.role, "reports:view") : !can(viewer.role, "analytics:export")) return null;
  await audit({ actorId: viewer.id, role: viewer.role, action: "report.run_downloaded", resource: "report_run", resourceId: id });
  return { data: decryptFile(await getObject(r.storage_key), r.dek_enc), mime: MIME[r.format], filename: `${r.report_key}-${new Date(r.period_from).toISOString().slice(0, 10)}.${r.format}` };
}
