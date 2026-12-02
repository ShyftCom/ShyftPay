import { requireUser } from "@/lib/auth";
import { Shell } from "@/components/ui";
import { customerNav } from "@/lib/nav";
import { getT } from "@/lib/i18n";
import { listMethods, customerPayments, isVerified } from "@/lib/customer";
import { removeMethodAction, resendVerificationAction } from "../customer-actions";
import { CardLabel } from "@/components/CardBrand";
import { money, dt } from "@/lib/format";
import { Badge } from "@/components/ui";
export const dynamic = "force-dynamic";
/** Customer area: saved cards (brand + last 4 only) and order history. History/cards are only shown for a verified email. */
export default async function Account({ searchParams }: { searchParams: Promise<{ m?: string; e?: string }> }) {
  const u = await requireUser("customer", undefined, { setup: true }); const { m, e } = await searchParams; const { lang } = await getT();
  const verified = await isVerified(u.id); const [methods, pays] = await Promise.all([listMethods(u.id), customerPayments(u.id, u.email, verified)]);
  return (
    <Shell title="Mon espace" nav={customerNav} user={u}><div className="space-y-6">
      {m && <p role="status" className="rounded bg-emerald-50 p-3 text-sm text-emerald-800">{m}</p>}{e && <p role="alert" className="rounded bg-rose-50 p-3 text-sm text-rose-700">{e}</p>}
      {!verified && <div className="card flex flex-wrap items-center justify-between gap-3 text-sm"><span>Vérifiez votre adresse <b>{u.email}</b> pour utiliser vos cartes enregistrées et voir vos anciennes commandes.</span><form action={resendVerificationAction}><button className="btn-ghost">Renvoyer l’email</button></form></div>}
      <section className="card"><h2 className="mb-1 font-semibold">Cartes enregistrées</h2><p className="mb-3 text-xs text-zinc-500">Seuls la marque, les 4 derniers chiffres et l’expiration sont conservés (jeton sandbox). Le numéro complet et le CVC ne le sont jamais.</p>
        {methods.length === 0 ? <p className="text-sm text-zinc-500">Aucune carte enregistrée. Cochez « Enregistrer cette carte » lors d’un prochain paiement.</p> : methods.map((c) => <form key={c.id} action={removeMethodAction} className="flex items-center justify-between border-t py-2 text-sm first:border-0"><input type="hidden" name="id" value={c.id} /><CardLabel brand={c.brand} last4={c.last4} exp={[c.exp_month, c.exp_year]} /><button className="text-rose-600 underline">Supprimer</button></form>)}</section>
      <section className="card overflow-x-auto p-0"><h2 className="p-4 pb-2 font-semibold">Mes paiements</h2><table className="w-full text-sm"><thead className="bg-zinc-50 text-left text-xs text-zinc-500"><tr><th className="p-3">Date</th><th>Marchand</th><th>Montant</th><th>Statut</th><th>Carte</th><th></th></tr></thead>
        <tbody>{pays.map((p) => <tr key={p.id} className="border-t"><td className="p-3 whitespace-nowrap">{dt(p.created_at, lang)}</td><td>{p.org}</td><td className="tabular-nums">{money(p.amount_minor, p.currency, lang)}</td><td><Badge s={p.status} /></td><td><CardLabel brand={p.card_brand} last4={p.card_last4} /></td><td className="p-3">{p.token && <a className="text-brand-600" href={`/track/${p.token}`}>Suivre</a>}</td></tr>)}</tbody></table>{!pays.length && <p className="p-4 text-sm text-zinc-500">Aucun paiement.</p>}</section>
    </div></Shell>);
}
