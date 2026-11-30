import Link from "next/link";
import { q, num } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { money, dt } from "@/lib/format";
import { Shell, Badge } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { getT } from "@/lib/i18n";

const PAGE = 25;
const STATUSES = ["all", "succeeded", "refunded", "disputed", "failed", "pending"] as const;
type St = (typeof STATUSES)[number];
const WHERE: Record<St, string> = {
  all: "true",
  succeeded: "p.status='succeeded'",
  refunded: "p.status in ('refunded','partially_refunded')",
  disputed: "exists (select 1 from orders o join disputes d on d.order_id=o.id where o.payment_id=p.id and d.status in ('open','under_review'))",
  failed: "p.status='failed'",
  pending: "p.status in ('requires_payment_method','requires_authentication')",
};
const L = {
  fr: { title: "Transactions", payments: "Paiements", payouts: "Règlements & virements", all: "Tous", succeeded: "Réussis", refunded: "Remboursés", disputed: "Litiges", failed: "Échoués", pending: "En attente",
    filter: "Filtrer", search: "Rechercher", searchPh: "Description, e-mail ou identifiant", from: "Du", to: "Au", min: "Montant min.", max: "Montant max.", apply: "Appliquer", clear: "Effacer les filtres",
    amount: "Montant", status: "Statut", desc: "Description", customer: "Client", date: "Date", refunds: "Remboursé", empty: "Aucune transaction ne correspond.", of: "sur", result: "résultat", results: "résultats", prev: "Précédent", next: "Suivant", create: "Créer un paiement", export: "Exporter (CSV, 90 j)", sandbox: "Paiements sandbox : aucun fonds réel." },
  en: { title: "Transactions", payments: "Payments", payouts: "Payouts & transfers", all: "All", succeeded: "Succeeded", refunded: "Refunded", disputed: "Disputed", failed: "Failed", pending: "Pending",
    filter: "Filter", search: "Search", searchPh: "Description, email or ID", from: "From", to: "To", min: "Min amount", max: "Max amount", apply: "Apply", clear: "Clear filters",
    amount: "Amount", status: "Status", desc: "Description", customer: "Customer", date: "Date", refunds: "Refunded", empty: "No transactions match.", of: "of", result: "result", results: "results", prev: "Previous", next: "Next", create: "Create payment", export: "Export (CSV, 90d)", sandbox: "Sandbox payments: no real funds." },
  ar: { title: "المعاملات", payments: "المدفوعات", payouts: "التسويات والتحويلات", all: "الكل", succeeded: "ناجحة", refunded: "مستردة", disputed: "متنازع عليها", failed: "فاشلة", pending: "قيد الانتظار",
    filter: "تصفية", search: "بحث", searchPh: "الوصف أو البريد أو المعرّف", from: "من", to: "إلى", min: "أدنى مبلغ", max: "أقصى مبلغ", apply: "تطبيق", clear: "مسح التصفية",
    amount: "المبلغ", status: "الحالة", desc: "الوصف", customer: "العميل", date: "التاريخ", refunds: "المسترد", empty: "لا توجد معاملات مطابقة.", of: "من", result: "نتيجة", results: "نتائج", prev: "السابق", next: "التالي", create: "إنشاء دفعة", export: "تصدير (CSV، 90 يومًا)", sandbox: "مدفوعات تجريبية: لا أموال حقيقية." },
} as const;
type SP = { status?: string; q?: string; from?: string; to?: string; min?: string; max?: string; p?: string };
const isDate = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const amountMinor = (s?: string) => { if (s == null || s.trim() === "") return null; const n = Number(s.replace(",", ".")); return Number.isFinite(n) && n >= 0 && n < 1e10 ? Math.round(n * 100) : null; };

export default async function Transactions({ searchParams }: { searchParams: Promise<SP> }) {
  const u = await requireUser("merchant", "payments:read"); const { lang } = await getT(); const x = L[lang as keyof typeof L] ?? L.fr; const sp = await searchParams;
  const status = (STATUSES as readonly string[]).includes(sp.status ?? "") ? (sp.status as St) : "all";
  const text = (sp.q ?? "").trim().slice(0, 80); const from = isDate(sp.from) ? sp.from! : ""; const to = isDate(sp.to) ? sp.to! : "";
  const min = amountMinor(sp.min), max = amountMinor(sp.max); const page = Math.max(1, Math.min(10000, Number(sp.p) || 1));
  const args: unknown[] = [u.org_id]; const w = ["p.org_id=$1", WHERE[status]];
  if (text) { args.push(`%${text.replace(/[\\%_]/g, "\\$&")}%`); w.push(`(p.description ilike $${args.length} or p.customer_email ilike $${args.length} or p.id::text ilike $${args.length})`); }
  if (from) { args.push(from); w.push(`p.created_at >= $${args.length}::date`); }
  if (to) { args.push(to); w.push(`p.created_at < ($${args.length}::date + 1)`); }
  if (min != null) { args.push(min); w.push(`p.amount_minor >= $${args.length}`); }
  if (max != null) { args.push(max); w.push(`p.amount_minor <= $${args.length}`); }
  const where = w.join(" and ");
  const total = num((await q<{ n: string }>(`select count(*) n from payments p where ${where}`, args))[0].n);
  const rows = await q<{ id: string; amount_minor: string; currency: string; status: string; description: string | null; customer_email: string | null; refunded_minor: string; created_at: string }>(
    `select p.id,p.amount_minor,p.currency,p.status,p.description,p.customer_email,p.refunded_minor,p.created_at from payments p where ${where} order by p.created_at desc, p.id limit ${PAGE} offset ${(page - 1) * PAGE}`, args);
  const filtered = !!(text || from || to || min != null || max != null);
  const href = (o: Partial<SP>) => { const m = { status: status === "all" ? "" : status, q: text, from, to, min: sp.min ?? "", max: sp.max ?? "", p: "", ...o }; const s = new URLSearchParams(); for (const [k, v] of Object.entries(m)) if (v) s.set(k, String(v)); const qs = s.toString(); return qs ? `/dashboard/transactions?${qs}` : "/dashboard/transactions"; };
  const first = total ? (page - 1) * PAGE + 1 : 0, last = Math.min(total, page * PAGE);
  const tab = (label: string, h: string, on: boolean) => <Link href={h} className={`-mb-px border-b-2 px-1 pb-2 text-sm font-semibold ${on ? "border-primary text-on-surface" : "border-transparent text-on-surface-variant hover:text-on-surface"}`}>{label}</Link>;
  return (
    <Shell title={x.title} nav={merchantNav} user={u} actions={<><a className="btn-ghost" href="/dashboard/export">{x.export}</a>{can(u.role, "payments:create") && <Link className="btn" href="/dashboard/payments">+ {x.create}</Link>}</>}>
      <div className="mb-4 flex gap-5 border-b border-outline-variant">{tab(x.payments, "/dashboard/transactions", true)}{tab(x.payouts, "/dashboard/payouts", false)}</div>
      <p className="mb-4 text-sm text-on-surface-variant">{x.sandbox}</p>
      <div className="mb-3 flex flex-wrap items-center gap-2" role="tablist">
        {STATUSES.map((k) => <Link key={k} role="tab" aria-selected={k === status} href={href({ status: k === "all" ? "" : k })} className={`rounded-md px-3 py-1.5 text-sm font-semibold ring-1 ${k === status ? "bg-primary-fixed text-primary ring-primary" : "bg-surface text-on-surface ring-outline-variant hover:bg-surface-container-low"}`}>{x[k]}</Link>)}
        <details className="relative ms-auto" open={filtered}>
          <summary className={`btn-ghost cursor-pointer list-none [&::-webkit-details-marker]:hidden ${filtered ? "!text-primary" : ""}`}>{x.filter}{filtered ? " •" : ""}</summary>
          <form method="get" action="/dashboard/transactions" className="card absolute end-0 z-10 mt-2 grid w-[min(92vw,26rem)] gap-3 p-4 shadow-lg">
            {status !== "all" && <input type="hidden" name="status" value={status} />}
            <div><label className="label" htmlFor="tx-q">{x.search}</label><input id="tx-q" className="input" name="q" defaultValue={text} maxLength={80} placeholder={x.searchPh} /></div>
            <div className="grid grid-cols-2 gap-3"><div><label className="label" htmlFor="tx-from">{x.from}</label><input id="tx-from" className="input" type="date" name="from" defaultValue={from} /></div><div><label className="label" htmlFor="tx-to">{x.to}</label><input id="tx-to" className="input" type="date" name="to" defaultValue={to} /></div></div>
            <div className="grid grid-cols-2 gap-3"><div><label className="label" htmlFor="tx-min">{x.min}</label><input id="tx-min" className="input" inputMode="decimal" name="min" defaultValue={sp.min ?? ""} /></div><div><label className="label" htmlFor="tx-max">{x.max}</label><input id="tx-max" className="input" inputMode="decimal" name="max" defaultValue={sp.max ?? ""} /></div></div>
            <div className="flex items-center justify-between"><button className="btn">{x.apply}</button>{filtered && <Link className="auth-link text-sm" href={href({ q: "", from: "", to: "", min: "", max: "" })}>{x.clear}</Link>}</div>
          </form>
        </details>
      </div>
      <div className="card overflow-x-auto p-0"><table className="w-full text-sm" data-stack><thead><tr className="text-left"><th className="text-right">{x.amount}</th><th>{x.status}</th><th>{x.desc}</th><th>{x.customer}</th><th>{x.date}</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id}>
          <td data-label={x.amount} className="whitespace-nowrap text-right"><span className="font-semibold">{money(r.amount_minor, r.currency, lang)}</span>{num(r.refunded_minor) > 0 && <div className="text-xs text-on-surface-variant">− {money(r.refunded_minor, r.currency, lang)} {x.refunds.toLowerCase()}</div>}</td>
          <td data-label={x.status}><Badge s={r.status} /></td><td data-label={x.desc}>{r.description ?? "—"}</td><td data-label={x.customer}>{r.customer_email ?? "—"}</td><td data-label={x.date} className="whitespace-nowrap">{dt(r.created_at, lang)}</td></tr>)}</tbody></table>
        {!rows.length && <p className="p-6 text-sm text-on-surface-variant">{x.empty}</p>}</div>
      <div className="mt-3 flex items-center justify-between text-sm text-on-surface-variant"><span>{first}–{last} {x.of} {total} {total === 1 ? x.result : x.results}</span>
        <span className="flex gap-2">{page > 1 ? <Link className="btn-ghost" href={href({ p: String(page - 1) })}>‹ {x.prev}</Link> : <span className="btn-ghost opacity-40">‹ {x.prev}</span>}{last < total ? <Link className="btn-ghost" href={href({ p: String(page + 1) })}>{x.next} ›</Link> : <span className="btn-ghost opacity-40">{x.next} ›</span>}</span></div>
    </Shell>);
}
