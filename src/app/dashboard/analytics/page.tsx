import { requireUser } from "@/lib/auth";
import { overview, parseRange } from "@/lib/analytics";
import { money } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { Shell } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { TimeSeries, Bars, Donut } from "@/components/charts";
import { FilterBar, Kpi, Delta, ExportLinks } from "@/components/AnalyticsBits";
export default async function Analytics({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireUser("merchant", "reports:view"); const { t, lang } = await getT(); const sp = await searchParams;
  let p: ReturnType<typeof parseRange>; let err = ""; try { p = parseRange(sp); } catch (e) { err = (e as Error).message; p = parseRange({}); }
  const o = await overview(u.org_id!, p); const k = o.kpis, pk = o.prevKpis; const M = (v: number) => money(v, "DZD", lang); const P = (v: number | null) => (v === null ? "—" : `${v.toFixed(1)} %`);
  const rangeLabel = `${p.range.from.toISOString().slice(0, 10)} → ${new Date(p.range.to.getTime() - 1).toISOString().slice(0, 10)}`;
  return (
    <Shell title={t("nav.analytics")} nav={merchantNav} user={u}>
      {err && <p className="mb-3 rounded bg-rose-50 p-3 text-sm text-rose-700">{err}</p>}
      <FilterBar sp={sp} action="/dashboard/analytics" />
      <p className="mb-3 text-xs text-zinc-500">Période : {rangeLabel} · granularité : {o.bucket === "day" ? "jour" : o.bucket === "week" ? "semaine" : "mois"}{pk && ` · comparée à ${p.prev!.from.toISOString().slice(0, 10)} → ${new Date(p.prev!.to.getTime() - 1).toISOString().slice(0, 10)}`} · sandbox : aucune donnée réelle.</p>
      <div className="mb-6 grid gap-3 md:grid-cols-4">
        <Kpi label="Volume brut" value={M(k.gross)} delta={<Delta cur={k.gross} prev={pk?.gross} />} /><Kpi label="Revenu net" value={M(k.net)} delta={<Delta cur={k.net} prev={pk?.net} />} hint="après frais et remboursements" /><Kpi label="Frais ShyftPay" value={M(k.fees)} delta={<Delta cur={k.fees} prev={pk?.fees} invert />} /><Kpi label="Remboursements" value={M(k.refunds)} delta={<Delta cur={k.refunds} prev={pk?.refunds} invert />} />
        <Kpi label="Paiements réussis" value={k.count} delta={<Delta cur={k.count} prev={pk?.count} />} hint={`${k.failed} échec(s)`} /><Kpi label="Panier moyen" value={M(k.aov)} delta={<Delta cur={k.aov} prev={pk?.aov} />} /><Kpi label="Taux de succès" value={P(k.successRate)} delta={<Delta cur={k.successRate} prev={pk?.successRate} />} /><Kpi label="Taux de remboursement" value={P(k.refundRate)} delta={<Delta cur={k.refundRate} prev={pk?.refundRate} invert />} hint="paiements remboursés / réussis" />
        <Kpi label="Taux de litiges" value={P(k.disputeRate)} delta={<Delta cur={k.disputeRate} prev={pk?.disputeRate} invert />} hint="commandes avec litige" /><Kpi label="Livraison confirmée" value={P(k.deliveredPct)} delta={<Delta cur={k.deliveredPct} prev={pk?.deliveredPct} />} hint={k.avgDeliveryDays === null ? "délai moyen —" : `délai moyen ${k.avgDeliveryDays.toFixed(1)} j`} /><Kpi label="Délai de règlement" value={k.avgSettlementHours === null ? "—" : `${k.avgSettlementHours.toFixed(1)} h`} hint={`${k.settlementsConfirmed}/${k.settlementsRequested} confirmés`} /><Kpi label="Clients" value={k.customers} delta={<Delta cur={k.customers} prev={pk?.customers} />} hint={`${k.newCustomers} nouveaux · ${k.returningCustomers} récurrents`} /></div>
      <div className="card mb-6"><div className="mb-2 flex items-center justify-between"><h2 className="font-medium">Volume brut</h2><ExportLinks report="sales" sp={sp} /></div><TimeSeries data={o.series} compare={!!pk} /></div>
      <div className="mb-6 grid gap-4 lg:grid-cols-3"><div className="card"><h2 className="mb-2 font-medium">Par catégorie</h2>{o.byCategory.length ? <Bars data={o.byCategory} /> : <p className="text-sm text-zinc-500">Aucune vente.</p>}</div><div className="card"><h2 className="mb-2 font-medium">Statuts de paiement</h2><Donut data={o.byStatus} /></div><div className="card"><h2 className="mb-2 font-medium">Livraisons</h2><Donut data={o.delivery} /></div></div>
      <div className="mb-6 grid gap-4 lg:grid-cols-2"><div className="card text-sm"><div className="mb-2 flex items-center justify-between"><h2 className="font-medium">Produits (liens de paiement)</h2><ExportLinks report="products" sp={sp} /></div>{o.topProducts.map((x) => <div key={x.name} className="flex justify-between border-t py-1"><span>{x.name} <span className="text-zinc-400">×{x.n}</span></span><span className="font-mono tabular-nums">{M(x.value)}</span></div>)}{!o.topProducts.length && <p className="text-zinc-500">Aucune vente via un produit.</p>}</div>
        <div className="card text-sm"><h2 className="mb-2 font-medium">Lignes de factures payées</h2>{o.topItems.map((x) => <div key={x.name} className="flex justify-between border-t py-1"><span>{x.name} <span className="text-zinc-400">×{x.n}</span></span><span className="font-mono tabular-nums">{M(x.value)}</span></div>)}{!o.topItems.length && <p className="text-zinc-500">Aucune facture payée.</p>}</div></div>
      <p className="text-xs text-zinc-500">Non disponibles en sandbox : répartition par wilaya (adresse de livraison non collectée), par moyen de paiement (un seul fournisseur simulé) et rétrofacturations (aucun réseau de cartes connecté). Plus d’exports sur la page <a className="text-brand-600 underline" href="/dashboard/reports">Rapports</a>.</p>
    </Shell>);
}
