import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { overview, parseRange } from "@/lib/analytics";
import { money } from "@/lib/format";
import { Shell } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { Panel, Notice } from "@/components/ref";
import { TimeSeries, Bars, Donut } from "@/components/charts";
import { FilterBar, Kpi, Delta, ExportLinks } from "@/components/AnalyticsBits";
export default async function AdminAnalytics({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireUser("staff", "analytics:view"); const sp = await searchParams; const exp = can(u.role, "analytics:export");
  let p: ReturnType<typeof parseRange>; let err = ""; try { p = parseRange(sp); } catch (e) { err = (e as Error).message; p = parseRange({}); }
  const o = await overview(null, p); const k = o.kpis, pk = o.prevKpis, pl = o.platform!; const M = (v: number) => money(v); const P = (v: number | null) => (v === null ? "—" : `${v.toFixed(1)} %`);
  const risk = Object.entries(pl.riskTrend.reduce<Record<string, number>>((a, r) => ({ ...a, [r.decision]: (a[r.decision] ?? 0) + r.n }), {})).map(([name, value]) => ({ name, value }));
  return (
    <Shell title="Analytique plateforme" sub="Volumes, revenus, risque et virements sur la période sélectionnée (sandbox)." chip="SANDBOX" nav={adminNav} user={u}>
      {err && <Notice tone="error">{err}</Notice>}<FilterBar sp={sp} action="/admin/analytics" />
      <div className="mb-6 grid gap-3 md:grid-cols-4"><Kpi label="Volume brut (GPV)" value={M(k.gross)} delta={<Delta cur={k.gross} prev={pk?.gross} />} /><Kpi label="Revenus plateforme" value={M(k.platformRevenue)} delta={<Delta cur={k.platformRevenue} prev={pk?.platformRevenue} />} hint="frais nets des remboursements" /><Kpi label="Paiements réussis" value={k.count} delta={<Delta cur={k.count} prev={pk?.count} />} hint={`${k.failed} échec(s)`} /><Kpi label="Taux de succès" value={P(k.successRate)} delta={<Delta cur={k.successRate} prev={pk?.successRate} />} />
        <Kpi label="Marchands actifs" value={pl.merchantsActive} hint={`${pl.merchantsNew} nouveaux · ${pl.merchantsTotal} au total`} /><Kpi label="Clients" value={k.customers} hint={`${k.newCustomers} nouveaux · ${k.returningCustomers} récurrents`} /><Kpi label="Taux de litiges" value={P(k.disputeRate)} delta={<Delta cur={k.disputeRate} prev={pk?.disputeRate} invert />} /><Kpi label="Délai de règlement" value={k.avgSettlementHours === null ? "—" : `${k.avgSettlementHours.toFixed(1)} h`} hint={`livraison ${P(k.deliveredPct)}`} /></div>
      <Panel className="mb-space-lg" title="Volume brut" actions={exp ? <ExportLinks report="platform_daily" sp={sp} /> : undefined}><TimeSeries data={o.series} compare={!!pk} /></Panel>
      <div className="mb-6 grid gap-4 lg:grid-cols-3"><Panel title="Top marchands" actions={exp ? <ExportLinks report="platform_merchants" sp={sp} /> : undefined}><Bars data={pl.topMerchants} /></Panel><Panel title="Décisions de risque"><Donut data={risk} />{exp && <div className="mt-2"><ExportLinks report="platform_risk" sp={sp} /></div>}</Panel><Panel title="Comptes liés par banque"><Bars data={pl.institutions} money={false} /></Panel></div>
      <div className="mb-6 grid gap-4 lg:grid-cols-3"><Panel title="Par catégorie"><Bars data={o.byCategory} /></Panel><Panel title="Statuts de paiement"><Donut data={o.byStatus} /></Panel><Panel title="Virements (période)">{pl.transfers.map((x) => <div key={x.name} className="flex justify-between py-2 font-label-md text-label-md border-b border-surface-container last:border-0"><span className="text-on-surface-variant">{x.name} ×{x.value}</span><span className="font-metric-table text-label-md font-semibold text-on-surface">{M(x.volume)}</span></div>)}{!pl.transfers.length && <p className="font-label-md text-label-md text-outline">Aucun virement.</p>}</Panel></div>
      <p className="font-label-sm text-label-sm text-outline">Les exports plateforme ne contiennent aucune donnée personnelle de clients, exigent une MFA récente et sont audités. Non disponibles en sandbox : répartition par wilaya/pays et moyens de paiement multiples.</p>
    </Shell>);
}
