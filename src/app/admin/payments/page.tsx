import Link from "next/link";
import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { Shell, Badge } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { money, dt } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { CardLabel } from "@/components/CardBrand";
const STATUSES = ["succeeded", "failed", "requires_payment_method", "requires_authentication", "partially_refunded", "refunded", "processing", "cancelled", "expired"], BRANDS = ["visa", "mastercard", "cib"];
type Row = { id: string; org: string; amount_minor: string; currency: string; status: string; customer_email: string | null; card_brand: string | null; card_last4: string | null; card_exp_month: number | null; card_exp_year: number | null; created_at: string };
/** All payments across businesses, with the payment method (brand + last 4) like Stripe's Payments list. */
export default async function AdminPayments({ searchParams }: { searchParams: Promise<{ status?: string; brand?: string; q?: string }> }) {
  const u = await requireUser("staff", "payments:read"); const { t, lang } = await getT(); const f = await searchParams;
  const status = STATUSES.includes(f.status ?? "") ? f.status! : null, brand = BRANDS.includes(f.brand ?? "") ? f.brand! : null, term = (f.q ?? "").trim().slice(0, 80) || null;
  const rows = await q<Row>("select p.id,o.name org,p.amount_minor,p.currency,p.status,p.customer_email,p.card_brand,p.card_last4,p.card_exp_month,p.card_exp_year,p.created_at from payments p join organizations o on o.id=p.org_id where ($1::text is null or p.status=$1) and ($2::text is null or p.card_brand=$2) and ($3::text is null or p.customer_email ilike '%'||$3||'%' or o.name ilike '%'||$3||'%' or p.card_last4=$3) order by p.created_at desc limit 200", [status, brand, term]);
  return (
    <Shell title={t("nav.payments")} nav={adminNav} user={u}>
      <form className="card mb-4 flex flex-wrap items-end gap-3 text-sm"><div><label className="label">Recherche</label><input className="input" name="q" defaultValue={term ?? ""} placeholder="email, entreprise, 4 derniers chiffres" /></div>
        <div><label className="label">Statut</label><select className="input" name="status" defaultValue={status ?? ""}><option value="">Tous</option>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select></div>
        <div><label className="label">Carte</label><select className="input" name="brand" defaultValue={brand ?? ""}><option value="">Toutes</option>{BRANDS.map((b) => <option key={b} value={b}>{b === "cib" ? "CIB" : b === "visa" ? "Visa" : "Mastercard"}</option>)}</select></div><button className="btn">Filtrer</button></form>
      <div className="card overflow-x-auto p-0"><table className="w-full text-sm"><thead className="bg-zinc-50 text-left text-xs text-zinc-500"><tr><th className="p-3">Date</th><th>Entreprise</th><th>Montant</th><th>Statut</th><th>Moyen de paiement</th><th>Client</th></tr></thead>
        <tbody>{rows.map((p) => <tr key={p.id} className="border-t"><td className="p-3 whitespace-nowrap"><Link className="text-brand-600" href={`/admin/payments/${p.id}`}>{dt(p.created_at, lang)}</Link></td><td>{p.org}</td><td className="tabular-nums">{money(p.amount_minor, p.currency, lang)}</td><td><Badge s={p.status} /></td><td><CardLabel brand={p.card_brand} last4={p.card_last4} exp={[p.card_exp_month, p.card_exp_year]} /></td><td>{p.customer_email ?? "—"}</td></tr>)}</tbody></table>{!rows.length && <p className="p-6 text-sm text-zinc-500">Aucun paiement.</p>}</div>
    </Shell>);
}
