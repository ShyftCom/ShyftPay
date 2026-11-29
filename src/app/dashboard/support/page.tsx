import Link from "next/link";
import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { dt } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { Shell, Badge } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { CATEGORIES, listForMerchant } from "@/lib/support";
export default async function Support({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("merchant"); const { t, lang } = await getT(); const { m } = await searchParams;
  const tickets = await listForMerchant({ id: u.id, role: u.role, orgId: u.org_id! });
  const res = async (sql: string) => q<{ id: string; label: string }>(sql, [u.org_id]);
  const opts = [["order", await res("select id, 'Commande ' || left(id::text,8) label from orders where org_id=$1 order by created_at desc limit 15")], ["payment", await res("select id, 'Paiement ' || left(id::text,8) || ' · ' || (amount_minor/100) || ' DZD' label from payments where org_id=$1 order by created_at desc limit 15")], ["invoice", await res("select id, 'Facture ' || coalesce(number,'brouillon') label from invoices where org_id=$1 order by created_at desc limit 15")], ["transfer", await res("select id, 'Virement ' || left(id::text,8) label from transfers where org_id=$1 order by created_at desc limit 10")], ["card", await res("select id, 'Carte ' || name label from cards where org_id=$1 order by created_at desc limit 10")]] as const;
  return (
    <Shell title={t("nav.support")} nav={merchantNav} user={u}>
      {m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{m}</p>}
      <form method="post" action="/api/support/ticket" encType="multipart/form-data" className="card mb-6 grid gap-3 text-sm md:grid-cols-3"><h2 className="font-medium md:col-span-3">Nouvelle demande</h2>
        <div className="md:col-span-2"><label className="label">Objet</label><input className="input" name="subject" required minLength={5} maxLength={140} /></div><div><label className="label">Catégorie</label><select className="input" name="category">{Object.entries(CATEGORIES).map(([k, c]) => <option key={k} value={k}>{c.label}</option>)}</select></div>
        <div className="md:col-span-3"><label className="label">Message</label><textarea className="input" name="body" rows={5} required minLength={10} maxLength={8000} placeholder="Décrivez le problème, ce que vous attendiez et ce qui s’est passé." /></div>
        <div><label className="label">Concerne (optionnel)</label><select className="input" name="resource"><option value="">—</option>{opts.map(([k, list]) => list.length ? <optgroup key={k} label={k}>{list.map((r) => <option key={r.id} value={`${k}:${r.id}`}>{r.label}</option>)}</optgroup> : null)}</select></div>
        <div className="md:col-span-2 flex flex-wrap items-end gap-3"><input type="file" name="files" multiple accept=".pdf,.png,.jpg,.jpeg" className="text-xs" /><label className="flex items-center gap-1 text-xs"><input type="checkbox" name="sensitive" /> pièces sensibles (accès restreint)</label><button className="btn ml-auto">Envoyer</button></div>
        <p className="text-xs text-zinc-500 md:col-span-3">Délais indicatifs de première réponse : urgent 30 min · élevé 2 h · normal 8 h (heures ouvrées non appliquées en sandbox). Ne partagez jamais de mot de passe ni de numéro de carte complet.</p></form>
      <div className="card overflow-x-auto p-0"><table className="w-full text-sm"><thead className="bg-zinc-50 text-left text-xs text-zinc-500"><tr><th className="p-3">N°</th><th>Objet</th><th>Statut</th><th>Priorité</th><th>Dernière activité</th></tr></thead>
        <tbody>{tickets.map((x) => <tr key={x.id} className="border-t"><td className="p-3 font-mono text-xs">{x.number}</td><td><Link className="text-brand-600" href={`/dashboard/support/${x.id}`}>{x.subject}</Link></td><td><Badge s={x.status === "resolved" || x.status === "closed" ? "succeeded" : x.status === "escalated" ? "failed" : "pending"} /><div className="text-xs text-zinc-500">{x.status}</div></td><td className="text-xs">{x.priority}</td><td>{dt(x.last_activity_at, lang)}</td></tr>)}</tbody></table>
        {!tickets.length && <p className="p-6 text-sm text-zinc-500">Aucune demande.</p>}</div>
    </Shell>);
}
