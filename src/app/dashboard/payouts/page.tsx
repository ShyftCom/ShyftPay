import Link from "next/link";
import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { money, dt } from "@/lib/format";
import { Shell, Badge } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { getT } from "@/lib/i18n";

type Tab = "all" | "pending" | "paid" | "failed";
const TABS: Tab[] = ["all", "pending", "paid", "failed"];
const bucket = (s: string): Tab => (["confirmed", "completed"].includes(s) ? "paid" : ["failed", "cancelled", "rejected"].includes(s) ? "failed" : "pending");
const L = {
  fr: { balances: "Soldes", title: "Règlements & virements", all: "Tous", pending: "En cours", paid: "Payés", failed: "Échoués / annulés", date: "Date", amount: "Montant", status: "Statut", type: "Type", ref: "Référence", settlement: "Règlement", transfer: "Virement", empty: "Aucun règlement ou virement.", note: "Sandbox : aucun fonds réel n’est déplacé. Les règlements sont des écritures comptables confirmées par le personnel." },
  en: { balances: "Balances", title: "Payouts & transfers", all: "All", pending: "In progress", paid: "Paid", failed: "Failed / cancelled", date: "Date", amount: "Amount", status: "Status", type: "Type", ref: "Reference", settlement: "Settlement", transfer: "Transfer", empty: "No settlements or transfers.", note: "Sandbox: no real funds move. Settlements are ledger entries confirmed by staff." },
  ar: { balances: "الأرصدة", title: "التسويات والتحويلات", all: "الكل", pending: "قيد التنفيذ", paid: "مدفوعة", failed: "فاشلة / ملغاة", date: "التاريخ", amount: "المبلغ", status: "الحالة", type: "النوع", ref: "المرجع", settlement: "تسوية", transfer: "تحويل", empty: "لا توجد تسويات أو تحويلات.", note: "تجريبي: لا تُنقل أموال حقيقية. التسويات قيود محاسبية يؤكدها الموظفون." },
} as const;

export default async function Payouts({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const u = await requireUser("merchant", "payments:read"); const { lang } = await getT(); const x = L[lang as keyof typeof L] ?? L.fr; const sp = await searchParams;
  const tab = (TABS as string[]).includes(sp.tab ?? "") ? (sp.tab as Tab) : "all";
  const sets = await q<{ id: string; amount_minor: string; status: string; at: string; ref: string }>(
    "select s.id::text id, s.amount_minor, s.status, coalesce(s.confirmed_at, s.created_at) at, 'order ' || left(s.order_id::text, 8) ref from settlements s where s.org_id=$1", [u.org_id]);
  const trs = can(u.role, "banking:read") ? await q<{ id: string; amount_minor: string; status: string; at: string; ref: string }>(
    "select id::text id, amount_minor, status, created_at at, reference ref from transfers where org_id=$1", [u.org_id]) : [];
  const all = [...sets.map((r) => ({ ...r, kind: "settlement" as const })), ...trs.map((r) => ({ ...r, kind: "transfer" as const }))].sort((a, b) => +new Date(b.at) - +new Date(a.at)).slice(0, 200);
  const rows = tab === "all" ? all : all.filter((r) => bucket(r.status) === tab);
  const label = (k: Tab) => x[k];
  return (
    <Shell title={x.title} nav={merchantNav} user={u} actions={<Link className="btn-ghost" href="/dashboard/balances">{x.balances} →</Link>}>
      <p className="mb-4 rounded-lg bg-surface-container-low p-3 text-sm text-on-surface-variant">{x.note}</p>
      <div className="mb-4 flex flex-wrap gap-2" role="tablist">{TABS.map((k) => <Link key={k} role="tab" aria-selected={k === tab} href={k === "all" ? "/dashboard/payouts" : `/dashboard/payouts?tab=${k}`} className={`rounded-md px-3 py-1.5 text-sm font-semibold ring-1 ${k === tab ? "bg-primary-fixed text-primary ring-primary" : "bg-surface text-on-surface ring-outline-variant hover:bg-surface-container-low"}`}>{label(k)}</Link>)}</div>
      <div className="card overflow-x-auto p-0"><table className="w-full text-sm" data-stack><thead><tr className="text-left"><th className="text-right">{x.amount}</th><th>{x.status}</th><th>{x.type}</th><th>{x.ref}</th><th>{x.date}</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.kind + r.id}><td data-label={x.amount} className="text-right font-semibold">{money(r.amount_minor, "DZD", lang)}</td><td data-label={x.status}><Badge s={r.status} /></td><td data-label={x.type}>{x[r.kind]}</td><td data-label={x.ref} className="font-mono text-xs">{r.ref}</td><td data-label={x.date} className="whitespace-nowrap">{dt(r.at, lang)}</td></tr>)}</tbody></table>
        {!rows.length && <p className="p-6 text-sm text-on-surface-variant">{x.empty}</p>}</div>
    </Shell>);
}
