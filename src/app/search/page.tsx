import Link from "next/link";
import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { money, dt } from "@/lib/format";
import { Shell, Badge } from "@/components/ui";
import { merchantNav, adminNav } from "@/lib/nav";
import { getT } from "@/lib/i18n";

type Hit = { href: string; title: string; sub: string; status?: string };
const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

// Server-side, tenant-scoped search. Merchants only ever query their own org_id; staff searches are limited by permission.
export default async function Search({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const u = await requireUser(); const { t, lang } = await getT();
  const term = ((await searchParams).q ?? "").trim().slice(0, 80);
  const ok = term.length >= 2; const p = like(term);
  const sections: { title: string; hits: Hit[] }[] = [];
  if (ok && u.kind === "merchant" && u.org_id) {
    if (can(u.role, "payments:read")) {
      const r = await q<{ id: string; amount_minor: string; currency: string; status: string; description: string | null; customer_email: string | null; created_at: string }>(
        "select id,amount_minor,currency,status,description,customer_email,created_at from payments where org_id=$1 and (id::text ilike $2 or coalesce(description,'') ilike $2 or coalesce(customer_email,'') ilike $2) order by created_at desc limit 10", [u.org_id, p]);
      sections.push({ title: t("q.payments"), hits: r.map((x) => ({ href: "/dashboard/payments", title: `${money(x.amount_minor, x.currency, lang)} · ${x.description ?? x.id.slice(0, 8)}`, sub: `${x.customer_email ?? ""} ${dt(x.created_at, lang)}`.trim(), status: x.status })) });
      const o = await q<{ id: string; status: string; description: string | null; created_at: string }>(
        "select o.id,o.status,p.description,o.created_at from orders o join payments p on p.id=o.payment_id where o.org_id=$1 and (o.id::text ilike $2 or coalesce(p.description,'') ilike $2) order by o.created_at desc limit 10", [u.org_id, p]);
      sections.push({ title: t("q.orders"), hits: o.map((x) => ({ href: `/dashboard/orders/${x.id}`, title: x.description ?? x.id.slice(0, 8), sub: dt(x.created_at, lang), status: x.status })) });
    }
    if (can(u.role, "commerce:manage")) {
      const i = await q<{ id: string; number: string | null; customer_name: string; status: string; total_minor: string; currency: string }>(
        "select id,number,customer_name,status,subtotal_minor as total_minor,currency from invoices where org_id=$1 and (coalesce(number,'') ilike $2 or customer_name ilike $2 or customer_email ilike $2) order by created_at desc limit 10", [u.org_id, p]);
      sections.push({ title: t("q.invoices"), hits: i.map((x) => ({ href: `/dashboard/invoices/${x.id}`, title: `${x.number ?? "—"} · ${x.customer_name}`, sub: money(x.total_minor, x.currency, lang), status: x.status })) });
      const pr = await q<{ id: string; name: string; category: string }>("select id,name,category from products where org_id=$1 and name ilike $2 order by created_at desc limit 10", [u.org_id, p]);
      sections.push({ title: t("q.products"), hits: pr.map((x) => ({ href: "/dashboard/products", title: x.name, sub: x.category })) });
    }
  }
  if (ok && u.kind === "staff") {
    if (can(u.role, "merchants:review")) {
      const m = await q<{ id: string; name: string; status: string }>("select id,name,status from organizations where name ilike $1 order by created_at desc limit 10", [p]);
      sections.push({ title: t("q.merchants"), hits: m.map((x) => ({ href: "/admin/merchants", title: x.name, sub: x.id.slice(0, 8), status: x.status })) });
    }
    if (can(u.role, "payments:read") && /^[0-9a-f-]{4,}$/i.test(term)) {
      const r = await q<{ id: string; amount_minor: string; currency: string; status: string; created_at: string }>("select id,amount_minor,currency,status,created_at from payments where id::text ilike $1 order by created_at desc limit 10", [`${term}%`]);
      sections.push({ title: t("q.payments"), hits: r.map((x) => ({ href: "/admin/ledger", title: `${money(x.amount_minor, x.currency, lang)} · ${x.id.slice(0, 8)}`, sub: dt(x.created_at, lang), status: x.status })) });
    }
  }
  const shown = sections.filter((s) => s.hits.length);
  return (
    <Shell title={t("q.title")} nav={u.kind === "staff" ? adminNav : merchantNav} user={u}>
      {!ok ? <p className="text-on-surface-variant">{t("q.hint")}</p> : !shown.length ? <p className="text-on-surface-variant">{t("q.none")} “{term}”.</p> : (
        <div className="grid gap-gutter lg:grid-cols-2">
          {shown.map((s) => (
            <section key={s.title} className="bg-surface-container-low rounded-xl shadow-md overflow-hidden">
              <h2 className="font-headline-md text-headline-md text-on-surface p-space-md pb-space-sm">{s.title}</h2>
              <ul className="divide-y divide-surface-container">
                {s.hits.map((h, i) => (
                  <li key={i}><Link href={h.href} className="flex items-center justify-between gap-space-sm px-space-md py-3 hover:bg-surface-container transition-colors">
                    <div className="min-w-0"><div className="font-label-md text-label-md font-semibold text-on-surface truncate">{h.title}</div><div className="font-metric-table text-body-sm text-outline truncate">{h.sub}</div></div>
                    {h.status && <Badge s={h.status} />}
                  </Link></li>))}
              </ul>
            </section>))}
        </div>)}
    </Shell>);
}
