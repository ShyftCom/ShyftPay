import { notFound } from "next/navigation";
import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { money, dt } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { Shell, Badge } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { cardStatusAction, replaceCardAction, cardLimitsAction, simulatePurchase, revealAction, activateAction } from "../../../banking-actions";
import type { Card } from "@/lib/cards";
import ShyftCard, { expiryOf, type CardState } from "@/components/ShyftCard";
export default async function CardPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("merchant", "cards:request"); const { t, lang } = await getT(); const { id } = await params; const { m } = await searchParams; if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const c = (await q<Card>("select * from cards where id=$1 and org_id=$2", [id, u.org_id]))[0]; if (!c) notFound(); const manage = can(u.role, "cards:manage");
  const txs = await q<{ amount_minor: string; merchant_name: string; mcc: string | null; country: string | null; status: string; decline_reason: string | null; created_at: string }>("select amount_minor,merchant_name,mcc,country,status,decline_reason,created_at from card_transactions where card_id=$1 order by created_at desc limit 30", [id]);
  const st: { state: CardState; label?: string } = c.status === "active" ? { state: "active" } : c.status === "frozen" ? { state: "frozen", label: "Gelée" } : c.status === "ordered" ? { state: "inactive", label: "À activer" } : { state: "inactive", label: c.status === "terminated" ? "Résiliée" : "Inactive" };
  const exp = expiryOf(c.exp_month, c.exp_year); const short = id.slice(0, 4).toUpperCase();
  const v = (x: string | null) => (x === null ? "" : String(Number(x) / 100));
  return (
    <Shell title={`Carte · ${c.name}`} nav={merchantNav} user={u}>
      {m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{m}</p>}
      <div className="grid gap-4 lg:grid-cols-3"><div className="space-y-4 lg:col-span-2">
        <div className={`grid gap-gutter ${c.type === "physical" ? "sm:grid-cols-2" : "sm:grid-cols-1"}`}>
          {c.type === "physical" ? <><ShyftCard variant="physical-front" uid={`${short}f`} last4={c.last4} holder={c.cardholder_name} expiry={exp} {...st} stateLabel={st.label} /><ShyftCard variant="physical-back" uid={`${short}b`} cardId={`SP-${short}-${c.last4 ?? "0000"}`} {...st} stateLabel={st.label} /></>
            : <ShyftCard variant="virtual" uid={`${short}v`} last4={c.last4} name={c.name} expiry={exp} {...st} stateLabel={st.label} />}
        </div>
        <div className="card space-y-2 text-sm"><div className="flex flex-wrap items-center gap-2"><Badge s={c.status === "active" ? "succeeded" : c.status === "frozen" ? "requires_authentication" : "rejected"} /><b>{c.cardholder_name}</b><span className="font-mono">TEST •••• {c.last4}</span><span className="text-zinc-500">exp. {String(c.exp_month).padStart(2, "0")}/{c.exp_year}</span><span className="rounded bg-amber-100 px-1.5 text-[10px] font-bold text-amber-800">CARTE DE TEST</span></div>
          <div className="text-xs text-zinc-500">{c.type} · {c.usage}{c.allowed_mcc && ` · MCC ${c.allowed_mcc.join(", ")}`}{c.allowed_countries && ` · pays ${c.allowed_countries.join(", ")}`}{c.valid_until && ` · valide jusqu’au ${dt(c.valid_until, lang)}`}</div>
          {manage && <div className="flex flex-wrap gap-2 pt-1">{c.status === "active" && <form action={cardStatusAction.bind(null, id, "frozen")}><button className="btn-ghost">Geler</button></form>}{c.status === "frozen" && <form action={cardStatusAction.bind(null, id, "active")}><button className="btn-ghost">Dégeler</button></form>}{c.status === "ordered" && <form action={activateAction.bind(null, id)}><button className="btn">Activer la carte reçue</button></form>}
            {["active", "frozen"].includes(c.status) && <form action={revealAction.bind(null, id)}><button className="btn-ghost">Afficher les détails (MFA, 60 s)</button></form>}{c.status !== "terminated" && <><form action={replaceCardAction.bind(null, id)}><button className="btn-ghost">Remplacer</button></form><form action={cardStatusAction.bind(null, id, "terminated")}><button className="text-rose-600 underline text-sm">Résilier (MFA)</button></form></>}</div>}</div>
        {manage && c.status !== "terminated" && <form action={cardLimitsAction.bind(null, id)} className="card grid items-end gap-3 text-sm md:grid-cols-4"><h2 className="font-medium md:col-span-4">Plafonds</h2><div><label className="label">/ transaction (DZD)</label><input className="input" name="per_tx" type="number" step="0.01" defaultValue={v(c.per_tx_minor)} /></div><div><label className="label">/ jour</label><input className="input" name="daily" type="number" step="0.01" defaultValue={v(c.daily_minor)} /></div><div><label className="label">/ mois</label><input className="input" name="monthly" type="number" step="0.01" defaultValue={v(c.monthly_minor)} /></div><button className="btn">Enregistrer (MFA)</button><p className="text-xs text-zinc-500 md:col-span-4">Diminuer un plafond est immédiat. L’augmenter (ou le supprimer) requiert un approbateur de cartes.</p></form>}
        <div className="card overflow-x-auto p-0"><h2 className="p-3 font-medium">Transactions</h2><table className="w-full text-sm"><tbody>{txs.map((x, i) => <tr key={i} className="border-t"><td className="p-3 whitespace-nowrap">{dt(x.created_at, lang)}</td><td>{x.merchant_name}<div className="text-xs text-zinc-500">{x.mcc} {x.country}</div></td><td className="font-mono tabular-nums">{money(x.amount_minor, "DZD", lang)}</td><td className={x.status === "authorized" ? "text-emerald-700" : "text-rose-700"}>{x.status === "authorized" ? "autorisé" : `refusé — ${x.decline_reason}`}</td></tr>)}</tbody></table>{!txs.length && <p className="p-4 text-sm text-zinc-500">Aucune transaction.</p>}</div></div>
      {manage && c.status !== "terminated" && <form action={simulatePurchase.bind(null, id)} className="card h-fit space-y-2 text-sm"><h2 className="font-medium">Simuler un achat (sandbox)</h2><p className="text-xs text-zinc-500">Teste les contrôles de dépense comme le ferait l’émetteur.</p><input className="input" name="merchant" placeholder="Commerçant" defaultValue="Boutique Test" required /><input className="input" name="amount" type="number" step="0.01" min="1" placeholder="Montant (DZD)" required /><input className="input" name="mcc" placeholder="MCC (ex: 5734)" /><input className="input" name="country" placeholder="Pays (ex: DZ)" /><button className="btn w-full">Simuler</button></form>}</div>
    </Shell>);
}
