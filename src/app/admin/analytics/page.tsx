import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { overview, parseRange } from "@/lib/analytics";
import { money } from "@/lib/format";
import { Shell } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { TimeSeries, Bars, Donut } from "@/components/charts";
import { FilterBar, Kpi, Delta, ExportLinks } from "@/components/AnalyticsBits";
export default async function AdminAnalytics({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireUser("staff", "analytics:view"); const sp = await searchParams; const exp = can(u.role, "analytics:export");
  let p: ReturnType<typeof parseRange>; let err = ""; try { p = parseRange(sp); } catch (e) { err = (e as Error).message; p = parseRange({}); }
  const o = await overview(null, p); const k = o.kpis, pk = o.prevKpis, pl = o.platform!; const M = (v: number) => money(v); const P = (v: number | null) => (v === null ? "—" : `${v.toFixed(1)} %`);
  const risk = Object.entries(pl.riskTrend.reduce<Record<string, number>>((a, r) => ({ ...a, [r.decision]: (a[r.decision] ?? 0) + r.n }), {})).map(([name, value]) => ({ name, value }));
  return (
    <Shell title="Analytique plateforme" nav={adminNav} user={u}>
      {err && <p className="mb-3 rounded bg-rose-50 p-3 text-sm text-rose-700">{err}</p>}<FilterBar sp={sp} action="/admin/analytics" />
      <div className="mb-6 grid gap-3 md:grid-cols-4"><Kpi label="Volume brut (GPV)" value={M(k.gross)} delta={<Delta cur={k.gross} prev={pk?.gross} />} /><Kpi label="Revenus plateforme" value={M(k.platformRevenue)} delta={<Delta cur={k.platformRevenue} prev={pk?.platformRevenue} />} hint="frais nets des remboursements" /><Kpi label="Paiements réussis" value={k.count} delta={<Delta cur={k.count} prev={pk?.count} />} hint={`${k.failed} échec(s)`} /><Kpi label="Taux de succès" value={P(k.successRate)} delta={<Delta cur={k.successRate} prev={pk?.successRate} />} />
        <Kpi label="Marchands actifs" value={pl.merchantsActive} hint={`${pl.merchantsNew} nouveaux · ${pl.merchantsTotal} au total`} /><Kpi label="Clients" value={k.customers} hint={`${k.newCustomers} nouveaux · ${k.returningCustomers} récurrents`} /><Kpi label="Taux de litiges" value={P(k.disputeRate)} delta={<Delta cur={k.disputeRate} prev={pk?.disputeRate} invert />} /><Kpi label="Délai de règlement" value={k.avgSettlementHours === null ? "—" : `${k.avgSettlementHours.toFixed(1)} h`} hint={`livraison ${P(k.deliveredPct)}`} /></div>
      <div className="card mb-6"><div className="mb-2 flex items-center justify-between"><h2 className="font-medium">Volume brut</h2>{exp && <ExportLinks report="platform_daily" sp={sp} />}</div><TimeSeries data={o.series} compare={!!pk} /></div>
      <div className="mb-6 grid gap-4 lg:grid-cols-3"><div className="card"><div className="mb-2 flex items-center justify-between"><h2 className="font-medium">Top marchands</h2>{exp && <ExportLinks report="platform_merchants" sp={sp} />}</div><Bars data={pl.topMerchants} /></div><div className="card"><h2 className="mb-2 font-medium">Décisions de risque</h2><Donut data={risk} />{exp && <div className="mt-2"><ExportLinks report="platform_risk" sp={sp} /></div>}</div><div className="card"><h2 className="mb-2 font-medium">Comptes liés par banque</h2><Bars data={pl.institutions} money={false} /></div></div>
      <div className="mb-6 grid gap-4 lg:grid-cols-3"><div className="card"><h2 className="mb-2 font-medium">Par catégorie</h2><Bars data={o.byCategory} /></div><div className="card"><h2 className="mb-2 font-medium">Statuts de paiement</h2><Donut data={o.byStatus} /></div><div className="card text-sm"><h2 className="mb-2 font-medium">Virements (période)</h2>{pl.transfers.map((x) => <div key={x.name} className="flex justify-between border-t py-1"><span>{x.name} ×{x.value}</span><span className="font-mono tabular-nums">{M(x.volume)}</span></div>)}{!pl.transfers.length && <p className="text-zinc-500">Aucun virement.</p>}</div></div>
      <p className="text-xs text-zinc-500">Les exports plateforme ne contiennent aucune donnée personnelle de clients, exigent une MFA récente et sont audités. Non disponibles en sandbox : répartition par wilaya/pays et moyens de paiement multiples.</p>
    </Shell>);
}
