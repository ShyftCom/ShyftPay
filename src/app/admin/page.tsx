import Link from "next/link";
import { q, num } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { money, dt } from "@/lib/format";
import { Shell, Stat, Badge } from "@/components/ui";
import { KpiStrip, Bars, QueueTile, Panel } from "@/components/ref";
import { FEE_BPS } from "@/lib/payments";
import { adminNav } from "@/lib/nav";

export default async function Admin() {
  const u = await requireUser("staff", "admin:access");
  const s = (await q<Record<string, string>>(`select
    coalesce(sum(amount_minor) filter (where status in ('succeeded','partially_refunded','refunded')),0) gpv,
    coalesce(sum(fee_minor) filter (where status in ('succeeded','partially_refunded','refunded')),0) rev,
    coalesce(sum(refunded_minor),0) ref, count(*) n, count(*) filter (where status='failed') failed from payments`))[0];
  const m = (await q<Record<string, string>>("select count(*) n, count(*) filter (where status='verified') v from organizations"))[0];
  const tb = (await q<{ d: string; c: string }>("select coalesce(sum(debit),0) d, coalesce(sum(credit),0) c from journal_lines"))[0];
  const rk = (await q<Record<string, string>>("select (select count(*) from risk_cases where status in ('open','in_review','escalated')) c, (select count(*) from screenings where status in ('potential_match','not_configured')) s"))[0];
  const ok = num(tb.d) === num(tb.c);
  // ShyftPay 2027 Ops overview: 30-day figures, daily volume, work queues, top merchants
  const OKS = "('succeeded','partially_refunded','refunded')";
  const m30 = (await q<Record<string, string>>(`select coalesce(sum(amount_minor) filter (where created_at > now()-interval '30 days'),0) gpv, coalesce(sum(amount_minor) filter (where created_at between now()-interval '60 days' and now()-interval '30 days'),0) prev,
    coalesce(sum(fee_minor) filter (where created_at > now()-interval '30 days'),0) rev, count(*) filter (where created_at > now()-interval '30 days') n, count(distinct org_id) filter (where created_at > now()-interval '30 days') orgs from payments where status in ${OKS}`))[0];
  const held = (await q<{ a: string; n: string }>(`select coalesce(sum(p.amount_minor - p.refunded_minor),0) a, count(*) n from orders o join payments p on p.id=o.payment_id where not exists(select 1 from settlements s where s.order_id=o.id) and o.status not in ('cancelled','refunded','resolved_refund','returned') and p.amount_minor > p.refunded_minor`))[0];
  const days = await q<{ d: string; a: string }>(`select to_char(g.d,'DD/MM') d, coalesce(sum(p.amount_minor),0) a from generate_series(date_trunc('day', now()) - interval '29 days', date_trunc('day', now()), interval '1 day') g(d) left join payments p on date_trunc('day', p.created_at)=g.d and p.status in ${OKS} group by g.d order by g.d`);
  const qs = (await q<Record<string, string>>(`select (select count(*) from kyb_cases where status in ('submitted','under_review')) kyb, (select min(updated_at) from kyb_cases where status in ('submitted','under_review')) kyb_oldest,
    (select count(*) from disputes where status in ('open','under_review')) disp, (select count(*) from settlements where status='requested') st, (select coalesce(sum(amount_minor),0) from settlements where status='requested') st_amt`))[0];
  const top = can(u.role, "payments:read") ? await q<{ name: string; status: string; vol: string; n: string; disp: string }>(`select o.name, o.status, coalesce(sum(p.amount_minor),0) vol, count(p.id) n,
    (select count(*) from disputes d join orders od on od.id=d.order_id where od.org_id=o.id and d.created_at > now()-interval '30 days') disp
    from organizations o join payments p on p.org_id=o.id and p.status in ${OKS} and p.created_at > now()-interval '30 days' group by o.id order by vol desc limit 5`) : [];
  const growth = num(m30.prev) > 0 ? Math.round(((num(m30.gpv) - num(m30.prev)) / num(m30.prev)) * 1000) / 10 : null;
  const lbl = days.length ? [days[0].d, days[7]?.d, days[14]?.d, days[21]?.d, days[days.length - 1].d].filter(Boolean) as string[] : [];
  const recent = can(u.role, "payments:read")
    ? await q<{ id: string; org: string; amount_minor: string; currency: string; status: string; created_at: string }>("select p.id, o.name org, p.amount_minor, p.currency, p.status, p.created_at from payments p join organizations o on o.id=p.org_id order by p.created_at desc limit 6")
    : [];
  return (
    <Shell title="Administration plateforme" nav={adminNav} user={u} bare>
      <div className="relative w-full">
        <div className="absolute -top-12 left-1/4 w-96 h-96 bg-primary/10 rounded-full blur-3xl pointer-events-none -z-10" />
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-space-md py-space-md">
          <div className="sp-rise flex flex-col gap-1.5">
            <span className="sp-eb">Opérations ShyftPay · Sandbox</span>
            <h1 className="page-h1">Administration plateforme</h1>
            <p className="text-[15px] text-on-surface-variant">Volumes, revenus, intégrité du grand livre et files de conformité (paiements réels verrouillés).</p>
          </div>
          <div className="flex items-center flex-wrap gap-space-sm">
            <Link href="/admin/ledger" className="h-10 px-space-md bg-surface-container-low hover:bg-surface-container text-on-surface rounded-lg font-label-md text-label-md flex items-center gap-1.5 transition-colors shadow-sm"><span className="material-symbols-outlined text-[18px] text-outline">menu_book</span><span>Grand livre</span></Link>
            <Link href="/admin/audit" className="h-10 px-space-lg rounded-lg bg-gradient-to-r from-primary-container to-secondary-container text-on-primary font-headline-sm text-headline-sm flex items-center gap-2 hover:opacity-95 shadow-lg shadow-primary-container/20 transition-all"><span className="material-symbols-outlined text-[20px]">history</span><span>Journal d’audit</span></Link>
          </div>
        </div>
        <KpiStrip items={[
          { label: "Volume · 30 j", value: money(m30.gpv), hint: `${m30.n} paiements · ${m30.orgs} marchands`, delta: growth == null ? undefined : `${growth > 0 ? "+" : ""}${growth} %`, tone: growth != null && growth < 0 ? "bad" : "ok" },
          { label: "Sous protection", value: money(held.a), hint: `${held.n} commandes non réglées`, delta: "sandbox", tone: "info" },
          { label: "Revenus ShyftPay · 30 j", value: money(m30.rev), hint: "Frais sur paiements réussis", delta: `${(FEE_BPS / 100).toLocaleString("fr-FR")} %`, tone: "ok" },
          { label: "Intégrité du grand livre", value: ok ? "Équilibré" : "Déséquilibre", hint: `Débit ${money(tb.d)} · Crédit ${money(tb.c)}`, delta: ok ? "OK" : "!", tone: ok ? "ok" : "bad" },
        ]} />
        <div className="mt-4 flex flex-wrap items-start gap-4">
          <Panel className="min-w-0 flex-[2_1_560px]" title="Volume des paiements" sub="30 derniers jours · paiements réussis"><Bars values={days.map((d) => num(d.a))} labels={lbl} label="Volume quotidien sur 30 jours" /></Panel>
          <Panel className="min-w-0 flex-[1_1_340px]" title="Files de travail" sub="Ce qui attend l’équipe">
            <div className="flex flex-col gap-2.5">
              <QueueTile icon="badge" title="Revue KYB" count={`${qs.kyb} dossier(s)`} hint={qs.kyb_oldest ? `Le plus ancien : ${dt(qs.kyb_oldest)}` : "Aucun en attente"} href="/admin/kyb" action="Revoir" tone={num(qs.kyb) ? "warn" : "ok"} />
              <QueueTile icon="gavel" title="Litiges à trancher" count={`${qs.disp} dossier(s)`} href="/admin/disputes" action="Ouvrir" tone={num(qs.disp) ? "bad" : "ok"} />
              <QueueTile icon="radar" title="Dossiers de risque" count={`${rk.c} ouvert(s)`} hint={`${rk.s} screening(s) à traiter`} href="/admin/risk" action="Vérifier" tone={num(rk.c) ? "bad" : "ok"} />
              <QueueTile icon="account_balance" title="Règlements demandés" count={money(qs.st_amt)} hint={`${qs.st} demande(s) à confirmer`} href="/admin/settlements" action="Confirmer" tone="info" />
            </div>
          </Panel>
        </div>
        {top.length > 0 && (
          <Panel className="mt-4" title="Meilleurs marchands · 30 j" flush actions={<Link href="/admin/merchants" className="btn-ghost !min-h-[38px] text-[13px]">Tous les marchands</Link>}>
            <div className="w-full overflow-x-auto"><table className="w-full min-w-[560px] text-left" data-ref=""><thead><tr><th>Marchand</th><th className="text-right">Volume</th><th className="text-right">Paiements</th><th className="text-right">Litiges · 30 j</th><th>Statut</th></tr></thead>
              <tbody>{top.map((t) => <tr key={t.name}><td className="font-semibold">{t.name}</td><td className="mono text-right font-semibold">{money(t.vol)}</td><td className="mono text-right">{t.n}</td><td className="mono text-right">{t.disp}</td><td><Badge s={t.status} /></td></tr>)}</tbody></table></div>
          </Panel>)}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter mt-4">
          <Stat label="Volume brut (GPV)" value={money(s.gpv)} /><Stat label="Revenus plateforme" value={money(s.rev)} /><Stat label="Remboursements" value={money(s.ref)} />
          <Stat label="Marchands" value={`${m.v}/${m.n}`} hint="vérifiés / total" />
          <Stat label="Paiements" value={s.n} hint={`${s.failed} échecs`} />
          <Stat label="Intégrité du grand livre" value={ok ? "Équilibré ✓" : "DÉSÉQUILIBRE ✗"} hint={`Débit ${money(tb.d)} · Crédit ${money(tb.c)}`} />
          <Stat label="Dossiers de risque ouverts" value={rk.c} hint={`${rk.s} screening(s) à traiter`} />
          <Stat label="Mode" value="Sandbox" hint="Paiements réels verrouillés" />
        </div>
        {recent.length > 0 && (
          <div className="sp-panel bg-surface-container-low mt-4 overflow-hidden">
            <div className="p-space-md"><h2 className="text-[17px] font-bold text-on-surface">Activité récente</h2><p className="font-label-md text-label-md text-on-surface-variant">Derniers paiements sandbox, toutes organisations.</p></div>
            <div className="w-full overflow-x-auto">
              <table className="w-full text-left" data-ref="">
                <thead className="bg-surface-container-lowest text-outline font-label-sm text-label-sm uppercase tracking-wider"><tr><th className="py-3 px-space-md">Marchand & référence</th><th className="py-3 px-space-md text-right">Montant</th><th className="py-3 px-space-md text-center">Statut</th><th className="py-3 px-space-md">Date</th></tr></thead>
                <tbody className="divide-y divide-surface-container">
                  {recent.map((r) => (
                    <tr key={r.id} className="hover:bg-surface-container transition-colors">
                      <td className="py-3.5 px-space-md"><div className="font-headline-sm text-label-md text-on-surface font-semibold">{r.org}</div><div className="font-metric-table text-body-sm text-outline">pay_{r.id.replaceAll("-", "").slice(0, 14)}</div></td>
                      <td className="py-3.5 px-space-md text-right font-metric-table text-label-md font-bold text-on-surface whitespace-nowrap">{money(r.amount_minor, r.currency)}</td>
                      <td className="py-3.5 px-space-md text-center"><Badge s={r.status} /></td>
                      <td className="py-3.5 px-space-md font-metric-table text-body-sm text-on-surface-variant whitespace-nowrap">{dt(r.created_at)}</td>
                    </tr>))}
                </tbody>
              </table>
            </div>
          </div>)}
      </div>
    </Shell>);
}
