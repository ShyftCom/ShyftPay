import { requireUser } from "@/lib/auth";
import { trialBalance } from "@/lib/ledger";
import { money } from "@/lib/format";
import { Shell } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { Panel, RefTable, TD, TR } from "@/components/ref";
const typeTone: Record<string, string> = { asset: "bg-tertiary/10 text-tertiary", liability: "bg-primary-container/20 text-primary", revenue: "bg-secondary-container/30 text-secondary", expense: "bg-error/10 text-error" };
export default async function Ledger() {
  const u = await requireUser("staff", "ledger:read");
  const tb = await trialBalance();
  return (
    <Shell title="Grand livre" sub="Balance des comptes — écritures immuables et équilibrées par contrainte base de données." chip="SANDBOX" nav={adminNav} user={u}>
      <Panel flush>
        <RefTable heads={["Compte", "Type", ["Débit", "right"], ["Crédit", "right"]]} count={tb.length} empty="Aucune écriture.">
          {tb.map((a) => (
            <tr key={a.code} className={TR}>
              <td className={`${TD} font-metric-table text-body-sm text-on-surface`}>{a.code}</td>
              <td className={TD}><span className={`inline-flex items-center px-2 py-0.5 rounded font-label-sm text-[11px] font-semibold ${typeTone[a.type] ?? "bg-surface-container-highest text-on-surface-variant"}`}>{a.type}</span></td>
              <td className={`${TD} text-right font-metric-table text-label-md font-bold text-on-surface whitespace-nowrap`}>{money(a.debit)}</td>
              <td className={`${TD} text-right font-metric-table text-label-md font-bold text-tertiary whitespace-nowrap`}>{money(a.credit)}</td>
            </tr>))}
        </RefTable>
      </Panel>
      <p className="mt-space-sm font-label-sm text-label-sm text-outline">Comptabilité de rapprochement uniquement — pas de fonds détenus.</p>
    </Shell>);
}
