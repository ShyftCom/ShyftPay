import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { money, dt } from "@/lib/format";
import { Shell } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { getT } from "@/lib/i18n";
/** Customers = distinct buyer emails seen on this organisation's payments (read-only, org-scoped). */
export default async function Customers() {
  const u = await requireUser("merchant", "payments:read"); const { t, lang } = await getT();
  const rows = await q<{ email: string; n: string; total: string; last: string }>(
    `select customer_email email, count(*) n, coalesce(sum(amount_minor) filter (where status='succeeded'),0) total, max(created_at) last
     from payments where org_id=$1 and customer_email is not null group by customer_email order by max(created_at) desc limit 200`, [u.org_id]);
  return (
    <Shell title={t("cu.title")} nav={merchantNav} user={u}>
      <div className="card overflow-x-auto p-0"><table className="w-full text-sm" data-stack><thead><tr className="text-left"><th>{t("cu.email")}</th><th>{t("cu.payments")}</th><th>{t("cu.spent")}</th><th>{t("cu.last")}</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.email}><td data-label={t("cu.email")}>{r.email}</td><td data-label={t("cu.payments")}>{r.n}</td><td data-label={t("cu.spent")}>{money(r.total, "DZD", lang)}</td><td data-label={t("cu.last")} className="whitespace-nowrap">{dt(r.last, lang)}</td></tr>)}</tbody></table>
        {!rows.length && <p className="p-6 text-sm text-zinc-500">{t("cu.empty")}</p>}</div>
    </Shell>);
}
