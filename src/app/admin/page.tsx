import { q, num } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { money } from "@/lib/format";
import { Shell, Stat } from "@/components/ui";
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
  return (
    <Shell title="Administration plateforme" nav={adminNav} user={u}>
      <div className="grid gap-4 md:grid-cols-4">
        <Stat label="Volume brut (GPV)" value={money(s.gpv)} /><Stat label="Revenus plateforme" value={money(s.rev)} /><Stat label="Remboursements" value={money(s.ref)} />
        <Stat label="Marchands" value={`${m.v}/${m.n}`} hint="vérifiés / total" />
        <Stat label="Paiements" value={s.n} hint={`${s.failed} échecs`} />
        <Stat label="Intégrité du grand livre" value={ok ? "Équilibré ✓" : "DÉSÉQUILIBRE ✗"} hint={`Débit ${money(tb.d)} · Crédit ${money(tb.c)}`} />
        <Stat label="Dossiers de risque ouverts" value={rk.c} hint={`${rk.s} screening(s) à traiter`} />
        <Stat label="Mode" value="Sandbox" hint="Paiements réels verrouillés" />
      </div>
    </Shell>);
}
