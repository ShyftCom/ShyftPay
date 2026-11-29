import Link from "next/link";
import { q, num } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { money, dt } from "@/lib/format";
import { Shell, Stat, Badge } from "@/components/ui";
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
  const recent = can(u.role, "payments:read")
    ? await q<{ id: string; org: string; amount_minor: string; currency: string; status: string; created_at: string }>("select p.id, o.name org, p.amount_minor, p.currency, p.status, p.created_at from payments p join organizations o on o.id=p.org_id order by p.created_at desc limit 6")
    : [];
  return (
    <Shell title="Administration plateforme" nav={adminNav} user={u} bare>
      <div className="relative w-full">
        <div className="absolute -top-12 left-1/4 w-96 h-96 bg-primary/10 rounded-full blur-3xl pointer-events-none -z-10" />
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-space-md py-space-md">
          <div>
            <div className="flex items-center gap-space-xs flex-wrap"><h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight">Administration plateforme</h1><span className="px-2 py-0.5 rounded bg-surface-container text-tertiary font-metric-table text-[11px] font-semibold tracking-wide">SANDBOX</span></div>
            <p className="font-label-md text-label-md text-on-surface-variant mt-0.5">Volumes, revenus, intégrité du grand livre et files de conformité (paiements réels verrouillés).</p>
          </div>
          <div className="flex items-center flex-wrap gap-space-sm">
            <Link href="/admin/ledger" className="h-10 px-space-md bg-surface-container-low hover:bg-surface-container text-on-surface rounded-lg font-label-md text-label-md flex items-center gap-1.5 transition-colors shadow-sm"><span className="material-symbols-outlined text-[18px] text-outline">menu_book</span><span>Grand livre</span></Link>
            <Link href="/admin/audit" className="h-10 px-space-lg rounded-lg bg-gradient-to-r from-primary-container to-secondary-container text-on-primary font-headline-sm text-headline-sm flex items-center gap-2 hover:opacity-95 shadow-lg shadow-primary-container/20 transition-all"><span className="material-symbols-outlined text-[20px]">history</span><span>Journal d’audit</span></Link>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter mt-space-sm">
          <Stat label="Volume brut (GPV)" value={money(s.gpv)} /><Stat label="Revenus plateforme" value={money(s.rev)} /><Stat label="Remboursements" value={money(s.ref)} />
          <Stat label="Marchands" value={`${m.v}/${m.n}`} hint="vérifiés / total" />
          <Stat label="Paiements" value={s.n} hint={`${s.failed} échecs`} />
          <Stat label="Intégrité du grand livre" value={ok ? "Équilibré ✓" : "DÉSÉQUILIBRE ✗"} hint={`Débit ${money(tb.d)} · Crédit ${money(tb.c)}`} />
          <Stat label="Dossiers de risque ouverts" value={rk.c} hint={`${rk.s} screening(s) à traiter`} />
          <Stat label="Mode" value="Sandbox" hint="Paiements réels verrouillés" />
        </div>
        {recent.length > 0 && (
          <div className="bg-surface-container-low mt-space-lg rounded-xl shadow-md overflow-hidden">
            <div className="p-space-md"><h2 className="font-headline-lg text-headline-lg text-on-surface tracking-tight">Activité récente</h2><p className="font-label-md text-label-md text-on-surface-variant">Derniers paiements sandbox, toutes organisations.</p></div>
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
