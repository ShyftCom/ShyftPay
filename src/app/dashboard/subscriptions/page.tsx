import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { money, dt } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { Shell, Badge } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { newSubscription, cancelSub, billingNow } from "../../commerce-actions";
export default async function Subs({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("merchant", "payments:read"); const { t, lang } = await getT(); const { m } = await searchParams; const manage = can(u.role, "commerce:manage");
  const rows = await q<{ id: string; customer_name: string; customer_email: string; status: string; current_period_end: string; cancel_at_period_end: boolean; amount_minor: string; interval: string; product: string }>(
    "select s.id,s.customer_name,s.customer_email,s.status,s.current_period_end,s.cancel_at_period_end,p.amount_minor,p.interval,pr.name product from subscriptions s join prices p on p.id=s.price_id join products pr on pr.id=p.product_id where s.org_id=$1 order by s.created_at desc", [u.org_id]);
  const prices = await q<{ id: string; label: string }>("select p.id, pr.name || coalesce(' — ' || p.nickname,'') || ' (' || (p.amount_minor/100) || ' DZD/' || p.interval || ')' label from prices p join products pr on pr.id=p.product_id where p.org_id=$1 and p.active and p.type='recurring' and pr.active", [u.org_id]);
  return (
    <Shell title={t("nav.subscriptions")} nav={merchantNav} user={u}>
      {m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{m}</p>}
      <p className="mb-4 rounded bg-amber-50 p-3 text-sm text-amber-800">Le prélèvement automatique nécessite un mandat client et le support du fournisseur de paiement. En attendant, chaque période génère une <b>facture</b> payable par lien, avec rappels programmés (envoi e-mail : fournisseur non configuré).</p>
      {manage && <form action={newSubscription} className="card mb-6 grid items-end gap-3 md:grid-cols-4"><div><label className="label">Prix récurrent</label><select className="input" name="price" required>{prices.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></div><div><label className="label">Client</label><input className="input" name="name" required minLength={2} /></div><div><label className="label">Email</label><input className="input" name="email" type="email" required /></div><button className="btn" disabled={!prices.length}>Créer l’abonnement</button></form>}
      {manage && <form action={billingNow} className="mb-4"><button className="btn-ghost">⏩ Exécuter le cycle de facturation maintenant (sandbox)</button></form>}
      <div className="card overflow-x-auto p-0"><table className="w-full text-sm"><thead className="bg-zinc-50 text-left text-xs text-zinc-500"><tr><th className="p-3">Client</th><th>Offre</th><th>Statut</th><th>Fin de période</th><th></th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id} className="border-t"><td className="p-3">{r.customer_name}<div className="text-xs text-zinc-500">{r.customer_email}</div></td><td>{r.product} · <span className="font-mono tabular-nums">{money(r.amount_minor, "DZD", lang)}</span>/{r.interval}</td><td><Badge s={r.status} />{r.cancel_at_period_end && <div className="text-xs text-amber-700">résiliation programmée</div>}</td><td>{dt(r.current_period_end, lang)}</td>
          <td className="flex gap-2 p-2">{manage && r.status !== "canceled" && <><form action={cancelSub.bind(null, r.id, true)}><button className="btn-ghost !py-1 text-xs">Fin de période</button></form><form action={cancelSub.bind(null, r.id, false)}><button className="text-xs text-rose-600 underline">Résilier</button></form></>}</td></tr>)}</tbody></table>
        {!rows.length && <p className="p-6 text-sm text-zinc-500">Aucun abonnement.</p>}</div>
    </Shell>);
}
