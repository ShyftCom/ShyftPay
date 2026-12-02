import { q, num } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { money, dt } from "@/lib/format";
import { Shell, Badge } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { newPayment, refund } from "../../actions";
import { randomUUID } from "node:crypto";
import { getT } from "@/lib/i18n";
import Link from "next/link";
import { CardLabel } from "@/components/CardBrand";
type P = { id: string; amount_minor: string; status: string; description: string | null; refunded_minor: string; created_at: string; customer_email: string | null; card_brand: string | null; card_last4: string | null; card_exp_month: number | null; card_exp_year: number | null };
export default async function Payments({ searchParams }: { searchParams: Promise<{ link?: string; m?: string }> }) {
  const u = await requireUser("merchant", "payments:read"); const { t, lang } = await getT();
  const { link, m } = await searchParams;
  const rows = await q<P>("select id,amount_minor,status,description,refunded_minor,created_at,customer_email,card_brand,card_last4,card_exp_month,card_exp_year from payments where org_id=$1 order by created_at desc limit 100", [u.org_id]);
  return (
    <Shell title={t("nav.payments")} nav={merchantNav} user={u}>
      {m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{m}</p>}
      {link && <p className="mb-4 rounded bg-emerald-50 p-3 text-sm">{t("p.link")} <a className="font-mono underline" href={`/pay/${link}`} target="_blank">/pay/{link}</a></p>}
      {can(u.role, "payments:create") && (
        <form action={newPayment} className="card mb-6 grid items-end gap-3 md:grid-cols-6">
          <div><label className="label">{t("c.amount")}</label><input className="input" name="amount" type="number" step="0.01" min="1" required /></div>
          <div className="md:col-span-2"><label className="label">{t("c.description")}</label><input className="input" name="description" maxLength={200} /></div>
          <div><label className="label">{t("c.customer_email")}</label><input className="input" name="email" type="email" /></div>
          <div><label className="label">{t("c.category")}</label><select className="input" name="category"><option value="physical">{t("p.physical")}</option><option value="electronics">{t("p.electronics")}</option><option value="digital">{t("p.digital")}</option><option value="service">{t("p.service")}</option></select></div>
          <button className="btn">{t("c.create_link")}</button>
        </form>)}
      <div className="card overflow-x-auto p-0"><table className="w-full text-sm">
        <thead className="bg-zinc-50 text-left text-xs text-zinc-500"><tr><th className="p-3">Date</th><th>{t("c.description")}</th><th>Montant</th><th>Statut</th><th>Moyen de paiement</th><th>Client</th><th>Remboursé</th><th></th></tr></thead>
        <tbody>{rows.map((p) => {
          const left = num(p.amount_minor) - num(p.refunded_minor);
          return <tr key={p.id} className="border-t align-top">
            <td className="p-3 whitespace-nowrap">{dt(p.created_at, lang)}</td><td><Link className="text-brand-600" href={`/dashboard/payments/${p.id}`}>{p.description ?? "—"}</Link></td><td>{money(p.amount_minor, "DZD", lang)}</td><td><Badge s={p.status} /></td><td><CardLabel brand={p.card_brand} last4={p.card_last4} exp={[p.card_exp_month, p.card_exp_year]} /></td><td>{p.customer_email ?? "—"}</td><td>{money(p.refunded_minor, "DZD", lang)}</td>
            <td className="p-3">{p.status === "requires_payment_method" && <a className="text-brand-600" href={`/pay/${p.id}`} target="_blank">{t("c.open")}</a>}
              {can(u.role, "payments:refund") && ["succeeded", "partially_refunded"].includes(p.status) && left > 0 && (
                <form action={refund.bind(null, p.id)} className="flex gap-1">
                  <input type="hidden" name="idem" value={randomUUID()} /><input type="hidden" name="reason" value="Demande marchand" />
                  <input className="input !w-24 !py-1" name="amount" type="number" step="0.01" max={left / 100} defaultValue={left / 100} />
                  <button className="btn-ghost !py-1">{t("c.refund")}</button></form>)}</td></tr>;
        })}</tbody></table>{!rows.length && <p className="p-6 text-sm text-zinc-500">Aucun paiement.</p>}</div>
    </Shell>);
}
