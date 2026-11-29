import { q, num } from "./db";

export type Range = { from: Date; to: Date }; // [from, to)
export type Bucket = "day" | "week" | "month"; export type Compare = "none" | "previous" | "year";
const DAY = 86_400_000;
export const startOfDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const parseDate = (s?: string) => { if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null; const d = new Date(`${s}T00:00:00Z`); return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : d; };
export const MAX_DAYS = 800;
export function parseRange(sp: { preset?: string; from?: string; to?: string; compare?: string }, now = new Date()) {
  const tomorrow = new Date(startOfDay(now).getTime() + DAY); let range: Range;
  const presets: Record<string, number> = { "7d": 7, "30d": 30, "90d": 90, "365d": 365 };
  if (sp.from || sp.to) {
    const f = parseDate(sp.from), t = parseDate(sp.to); if (!f || !t) throw new Error("Dates invalides (format AAAA-MM-JJ)");
    range = { from: f, to: new Date(t.getTime() + DAY) }; // end date is inclusive for humans, exclusive internally
  } else { const n = presets[sp.preset ?? "30d"] ?? 30; range = { from: new Date(tomorrow.getTime() - n * DAY), to: tomorrow }; }
  if (range.from >= range.to) throw new Error("La date de début doit précéder la date de fin"); const days = (range.to.getTime() - range.from.getTime()) / DAY; if (days > MAX_DAYS) throw new Error(`Période limitée à ${MAX_DAYS} jours`);
  const compare: Compare = sp.compare === "previous" || sp.compare === "year" ? sp.compare : "none"; let prev: Range | null = null;
  if (compare === "previous") prev = { from: new Date(range.from.getTime() - (range.to.getTime() - range.from.getTime())), to: range.from };
  if (compare === "year") { const sh = (d: Date) => { const x = new Date(d); x.setUTCFullYear(x.getUTCFullYear() - 1); return x; }; prev = { from: sh(range.from), to: sh(range.to) }; }
  const bucket: Bucket = days <= 35 ? "day" : days <= 140 ? "week" : "month";
  return { range, prev, bucket, compare };
}
export const bucketStart = (d: Date, b: Bucket) => { const x = startOfDay(d); if (b === "week") x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); if (b === "month") x.setUTCDate(1); return x; };
const nextBucket = (d: Date, b: Bucket) => { const x = new Date(d); if (b === "day") x.setUTCDate(x.getUTCDate() + 1); else if (b === "week") x.setUTCDate(x.getUTCDate() + 7); else x.setUTCMonth(x.getUTCMonth() + 1); return x; };
export function bucketKeys(r: Range, b: Bucket) { const out: string[] = []; for (let d = bucketStart(r.from, b); d < r.to; d = nextBucket(d, b)) out.push(d.toISOString().slice(0, 10)); return out; }
export const pct = (cur: number, prev: number) => (prev === 0 ? null : ((cur - prev) / prev) * 100);

const OK = "('succeeded','partially_refunded','refunded')";
export type Kpis = { gross: number; fees: number; refunds: number; net: number; platformRevenue: number; count: number; failed: number; aov: number; successRate: number | null; refundRate: number | null; orders: number; disputeRate: number | null; delivered: number; deliveredPct: number | null; avgDeliveryDays: number | null; settlementsRequested: number; settlementsConfirmed: number; avgSettlementHours: number | null; customers: number; newCustomers: number; returningCustomers: number };
export async function kpis(orgId: string | null, r: Range): Promise<Kpis> {
  const a = [orgId, r.from.toISOString(), r.to.toISOString()];
  const p = (await q<Record<string, string>>(`select coalesce(sum(amount_minor) filter (where status in ${OK}),0) gross, coalesce(sum(fee_minor) filter (where status in ${OK}),0) fees, count(*) filter (where status in ${OK}) ok_n, count(*) filter (where status='failed') failed_n, count(*) filter (where status in ${OK} and refunded_minor>0) refunded_n from payments where ($1::uuid is null or org_id=$1) and created_at >= $2 and created_at < $3`, a))[0];
  const rf = (await q<Record<string, string>>(`select coalesce(sum(r.amount_minor),0) refunds, coalesce(sum(p.fee_minor*r.amount_minor/p.amount_minor),0) feeback from refunds r join payments p on p.id=r.payment_id where ($1::uuid is null or p.org_id=$1) and r.created_at >= $2 and r.created_at < $3`, a))[0];
  const o = (await q<Record<string, string | null>>(`select count(*) n, count(*) filter (where exists (select 1 from disputes d where d.order_id=o.id)) disp, count(*) filter (where status='delivered') delivered, avg(extract(epoch from (delivered_at - created_at))/86400) filter (where delivered_at is not null) days from orders o where ($1::uuid is null or org_id=$1) and created_at >= $2 and created_at < $3`, a))[0];
  const s = (await q<Record<string, string | null>>(`select count(*) req, count(*) filter (where status='confirmed') conf, avg(extract(epoch from (confirmed_at - created_at))/3600) filter (where status='confirmed') hrs from settlements where ($1::uuid is null or org_id=$1) and created_at >= $2 and created_at < $3`, a))[0];
  const c = (await q<Record<string, string>>(`with cur as (select distinct lower(customer_email) e from payments where ($1::uuid is null or org_id=$1) and status in ${OK} and customer_email is not null and created_at >= $2 and created_at < $3) select count(*) total, count(*) filter (where not exists (select 1 from payments x where ($1::uuid is null or x.org_id=$1) and x.status in ${OK} and lower(x.customer_email)=cur.e and x.created_at < $2)) fresh from cur`, a))[0];
  const gross = num(p.gross), fees = num(p.fees), refunds = num(rf.refunds), feeback = num(rf.feeback), okN = num(p.ok_n), failed = num(p.failed_n), orders = num(o.n);
  return { gross, fees, refunds, net: gross - fees - refunds + feeback, platformRevenue: fees - feeback, count: okN, failed, aov: okN ? Math.round(gross / okN) : 0, successRate: okN + failed ? (okN / (okN + failed)) * 100 : null, refundRate: okN ? (num(p.refunded_n) / okN) * 100 : null,
    orders, disputeRate: orders ? (num(o.disp) / orders) * 100 : null, delivered: num(o.delivered), deliveredPct: orders ? (num(o.delivered) / orders) * 100 : null, avgDeliveryDays: o.days === null ? null : Number(o.days),
    settlementsRequested: num(s.req), settlementsConfirmed: num(s.conf), avgSettlementHours: s.hrs === null ? null : Number(s.hrs), customers: num(c.total), newCustomers: num(c.fresh), returningCustomers: num(c.total) - num(c.fresh) };
}
export async function series(orgId: string | null, r: Range, b: Bucket) {
  const rows = await q<{ k: string; gross: string; n: string }>(`select to_char(date_trunc('${b}', created_at at time zone 'UTC'),'YYYY-MM-DD') k, coalesce(sum(amount_minor),0) gross, count(*) n from payments where ($1::uuid is null or org_id=$1) and status in ${OK} and created_at >= $2 and created_at < $3 group by 1`, [orgId, r.from.toISOString(), r.to.toISOString()]);
  const m = new Map(rows.map((x) => [x.k, x])); return bucketKeys(r, b).map((k) => ({ bucket: k, gross: num(m.get(k)?.gross), count: num(m.get(k)?.n) }));
}
export type Overview = Awaited<ReturnType<typeof overview>>;
export async function overview(orgId: string | null, p: ReturnType<typeof parseRange>) {
  const { range, prev, bucket } = p; const a = [orgId, range.from.toISOString(), range.to.toISOString()];
  const cur = await kpis(orgId, range); const old = prev ? await kpis(orgId, prev) : null;
  const ser = await series(orgId, range, bucket); const oldSer = prev ? await series(orgId, prev, bucket) : null;
  const merged = ser.map((s, i) => ({ ...s, prevGross: oldSer?.[i]?.gross ?? null }));
  const byCategory = await q<{ name: string; gross: string; n: string }>(`select category name, sum(amount_minor) gross, count(*) n from payments where ($1::uuid is null or org_id=$1) and status in ${OK} and created_at >= $2 and created_at < $3 group by 1 order by 2 desc`, a);
  const byStatus = await q<{ name: string; n: string }>(`select status name, count(*) n from payments where ($1::uuid is null or org_id=$1) and created_at >= $2 and created_at < $3 group by 1 order by 2 desc`, a);
  const topProducts = await q<{ name: string; revenue: string; n: string }>(`select pd.name, sum(p.amount_minor) revenue, count(*) n from payments p join payment_links l on l.id=p.link_id join prices pr on pr.id=l.price_id join products pd on pd.id=pr.product_id where ($1::uuid is null or p.org_id=$1) and p.status in ${OK} and p.created_at >= $2 and p.created_at < $3 group by 1 order by 2 desc limit 10`, a);
  const topItems = await q<{ name: string; revenue: string; n: string }>(`select l.description name, sum(l.quantity*l.unit_amount_minor) revenue, sum(l.quantity) n from invoice_lines l join invoices i on i.id=l.invoice_id where ($1::uuid is null or i.org_id=$1) and i.status='paid' and i.paid_at >= $2 and i.paid_at < $3 group by 1 order by 2 desc limit 10`, a);
  const delivery = await q<{ name: string; n: string }>(`select status name, count(*) n from orders where ($1::uuid is null or org_id=$1) and created_at >= $2 and created_at < $3 group by 1 order by 2 desc`, a);
  const base = { range, prev, bucket, compare: p.compare, kpis: cur, prevKpis: old, series: merged, byCategory: byCategory.map((x) => ({ name: x.name, value: num(x.gross), n: num(x.n) })), byStatus: byStatus.map((x) => ({ name: x.name, value: num(x.n) })), topProducts: topProducts.map((x) => ({ name: x.name, value: num(x.revenue), n: num(x.n) })), topItems: topItems.map((x) => ({ name: x.name, value: num(x.revenue), n: num(x.n) })), delivery: delivery.map((x) => ({ name: x.name, value: num(x.n) })) };
  if (orgId) return { ...base, platform: null };
  const merchants = (await q<Record<string, string>>(`select (select count(*) from organizations where created_at >= $2 and created_at < $3) fresh, (select count(*) from organizations) total, (select count(distinct org_id) from payments where status in ${OK} and created_at >= $2 and created_at < $3) active, ($1::uuid is null) _p`, a))[0];
  const top = await q<{ name: string; gross: string; fees: string; n: string }>(`select o.name, sum(p.amount_minor) gross, sum(p.fee_minor) fees, count(*) n from payments p join organizations o on o.id=p.org_id where p.status in ${OK} and p.created_at >= $2 and p.created_at < $3 and ($1::uuid is null or p.org_id=$1) group by 1 order by 2 desc limit 10`, a);
  const risk = await q<{ k: string; decision: string; n: string }>(`select to_char(date_trunc('day', created_at at time zone 'UTC'),'YYYY-MM-DD') k, decision, count(*) n from risk_events where created_at >= $2 and created_at < $3 and ($1::uuid is null or true) group by 1,2 order by 1`, a);
  const inst = await q<{ name: string; accounts: string }>(`select i.name, count(*) accounts from bank_accounts b join institutions i on i.code=b.institution_code where b.status='verified' group by 1 order by 2 desc`);
  const trs = await q<{ status: string; n: string; vol: string }>(`select status, count(*) n, coalesce(sum(amount_minor),0) vol from transfers where created_at >= $2 and created_at < $3 and ($1::uuid is null or true) group by 1`, a);
  return { ...base, platform: { merchantsNew: num(merchants.fresh), merchantsTotal: num(merchants.total), merchantsActive: num(merchants.active), topMerchants: top.map((x) => ({ name: x.name, value: num(x.gross), fees: num(x.fees), n: num(x.n) })), riskTrend: risk.map((x) => ({ day: x.k, decision: x.decision, n: num(x.n) })), institutions: inst.map((x) => ({ name: x.name, value: num(x.accounts) })), transfers: trs.map((x) => ({ name: x.status, value: num(x.n), volume: num(x.vol) })) } };
}
