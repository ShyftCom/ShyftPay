import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { money, dt } from "@/lib/format";
import { Shell, Badge } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import Link from "next/link";
import { getT } from "@/lib/i18n";
export default async function Orders() {
  const u = await requireUser("merchant", "payments:read"); const { t, lang } = await getT();
  const rows = await q<{ id: string; description: string | null; amount_minor: string; status: string; ends: string | null; created_at: string; sstatus: string | null; dis: boolean }>(
    `select o.id,p.description,p.amount_minor,o.status,o.protection_ends_at ends,o.created_at,(select status from settlements where order_id=o.id) sstatus,
      exists(select 1 from disputes where order_id=o.id and status in ('open','under_review')) dis
     from orders o join payments p on p.id=o.payment_id where o.org_id=$1 order by o.created_at desc`, [u.org_id]);
  return (
    <Shell title={t("o.title")} nav={merchantNav} user={u}>
      <div className="card overflow-x-auto p-0"><table className="w-full text-sm"><thead className="bg-zinc-50 text-left text-xs text-zinc-500"><tr><th className="p-3">{t("c.date")}</th><th>{t("c.description")}</th><th>{t("c.amount_col")}</th><th>{t("o.delivery")}</th><th>{t("o.until")}</th><th>{t("o.dispute")}</th><th>{t("o.settlement")}</th><th></th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id} className="border-t"><td className="p-3 whitespace-nowrap">{dt(r.created_at, lang)}</td><td>{r.description ?? "—"}</td><td>{money(r.amount_minor, "DZD", lang)}</td><td><Badge s={r.status} /></td><td>{r.ends ? dt(r.ends, lang) : "—"}</td><td>{r.dis ? <Badge s="open" /> : "—"}</td><td>{r.sstatus ? <Badge s={r.sstatus} /> : "—"}</td><td className="p-3"><Link className="text-brand-600" href={`/dashboard/orders/${r.id}`}>{t("c.details")}</Link></td></tr>)}</tbody></table>
        {!rows.length && <p className="p-6 text-sm text-zinc-500">{t("o.empty")}</p>}</div>
    </Shell>);
}
