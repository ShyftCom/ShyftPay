import Link from "next/link";
import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { money } from "@/lib/format";
import { getT } from "@/lib/i18n";
import ShyftCard, { expiryOf } from "@/components/ShyftCard";
import { Shell, Badge } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { getCardIssuer } from "@/lib/card-provider";
import { newCard, approveCardAction, rejectCardAction } from "../../banking-actions";
export default async function Cards({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("merchant", "cards:request"); const { t, lang } = await getT(); const { m } = await searchParams; const ap = can(u.role, "cards:approve"); const iss = getCardIssuer();
  const cards = await q<{ id: string; name: string; cardholder_name: string; type: string; usage: string; status: string; last4: string | null; per_tx_minor: string | null; created_by: string; exp_month: number | null; exp_year: number | null }>("select id,name,cardholder_name,type,usage,status,last4,per_tx_minor,created_by,exp_month,exp_year from cards where org_id=$1 order by created_at desc", [u.org_id]);
  const members = await q<{ id: string; name: string }>("select id,name from users where org_id=$1 order by name", [u.org_id]);
  return (
    <Shell title={t("nav.cards")} nav={merchantNav} user={u}>
      {m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{m}</p>}
      <p className={`mb-4 rounded p-3 text-sm ${iss ? "bg-amber-50 text-amber-800" : "bg-rose-50 text-rose-800"}`}>{iss ? "Émetteur SANDBOX : ce sont des CARTES DE TEST, inutilisables ailleurs. Les vrais numéros ne peuvent être émis que par un partenaire émetteur autorisé. ShyftPay ne conserve jamais le numéro complet ni le CVV." : "Aucun émetteur de cartes autorisé n’est configuré : l’émission est indisponible."}</p>
      <form action={newCard} className="card mb-6 grid items-end gap-3 text-sm md:grid-cols-4"><h2 className="font-medium md:col-span-4">Demander une carte</h2>
        <div><label className="label">Nom de la carte</label><input className="input" name="name" required minLength={2} maxLength={60} placeholder="Publicité Facebook" /></div><div><label className="label">Titulaire</label><input className="input" name="cardholder" required minLength={2} /></div>
        <div><label className="label">Membre (optionnel)</label><select className="input" name="holder"><option value="">— Fournisseur / externe —</option>{members.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div><div><label className="label">Type</label><select className="input" name="type"><option value="virtual">Virtuelle</option><option value="physical">Physique</option></select></div>
        <div><label className="label">Usage</label><select className="input" name="usage"><option value="permanent">Permanente</option><option value="temporary">Temporaire</option><option value="single_use">Usage unique</option></select></div><div><label className="label">Validité (jours, temporaire)</label><input className="input" name="days" type="number" min="1" max="365" /></div>
        <div><label className="label">Plafond / transaction (DZD)</label><input className="input" name="per_tx" type="number" step="0.01" min="1" /></div><div><label className="label">Plafond / jour (DZD)</label><input className="input" name="daily" type="number" step="0.01" min="1" /></div><div><label className="label">Plafond / mois (DZD)</label><input className="input" name="monthly" type="number" step="0.01" min="1" /></div>
        <div><label className="label">MCC autorisés (4 chiffres, séparés)</label><input className="input" name="mcc" placeholder="5734 4816" /></div><div><label className="label">Pays autorisés (ISO)</label><input className="input" name="countries" placeholder="DZ FR" /></div><div><label className="label">Adresse (carte physique)</label><input className="input" name="address" /></div><button className="btn">Envoyer la demande</button></form>
      {cards.some((c) => c.last4 && !["pending_approval", "rejected", "terminated"].includes(c.status)) && (
        <div className="mb-6 grid gap-gutter sm:grid-cols-2 xl:grid-cols-3">
          {cards.filter((c) => c.last4 && !["pending_approval", "rejected", "terminated"].includes(c.status)).map((c) => (
            <Link key={c.id} href={`/dashboard/cards/${c.id}`} className="block rounded-[17px] transition-transform hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-primary" aria-label={`${c.name} •••• ${c.last4}`}>
              <ShyftCard variant={c.type === "physical" ? "physical-front" : "virtual"} uid={c.id.slice(0, 6)} last4={c.last4} name={c.name} holder={c.cardholder_name} expiry={expiryOf(c.exp_month, c.exp_year)}
                state={c.status === "active" ? "active" : c.status === "frozen" ? "frozen" : "inactive"} stateLabel={c.status === "frozen" ? "Gelée" : c.status === "ordered" ? "À activer" : undefined} />
            </Link>))}
        </div>)}
      <div className="card overflow-x-auto p-0"><table className="w-full text-sm"><thead className="bg-zinc-50 text-left text-xs text-zinc-500"><tr><th className="p-3">Carte</th><th>Titulaire</th><th>Type</th><th>Statut</th><th></th></tr></thead>
        <tbody>{cards.map((c) => <tr key={c.id} className="border-t"><td className="p-3"><b>{c.name}</b><div className="font-mono text-xs text-zinc-500">{c.last4 ? `TEST •••• ${c.last4}` : "—"}</div></td><td>{c.cardholder_name}</td><td className="text-xs">{c.type} · {c.usage}{c.per_tx_minor && <div>≤ {money(c.per_tx_minor, "DZD", lang)}/tx</div>}</td><td><Badge s={c.status === "active" ? "succeeded" : c.status === "frozen" ? "requires_authentication" : c.status === "terminated" || c.status === "rejected" ? "rejected" : "pending"} /><div className="text-xs text-zinc-500">{c.status}</div></td>
          <td className="space-y-1 p-2">{c.status === "pending_approval" && ap && (c.created_by === u.id ? <span className="text-xs text-zinc-400">approbation par un autre membre</span> : <span className="flex gap-2"><form action={approveCardAction.bind(null, c.id)}><button className="btn !py-1 text-xs">Approuver (MFA)</button></form><form action={rejectCardAction.bind(null, c.id)}><button className="text-xs text-rose-600 underline">Rejeter</button></form></span>)}
            {!["pending_approval", "rejected"].includes(c.status) && <Link className="text-xs text-brand-600" href={`/dashboard/cards/${c.id}`}>{t("c.details")}</Link>}</td></tr>)}</tbody></table>{!cards.length && <p className="p-6 text-sm text-zinc-500">Aucune carte.</p>}</div>
    </Shell>);
}
