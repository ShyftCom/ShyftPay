import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { money, dt } from "@/lib/format";
import { Shell, Badge, Stat } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { Panel, RefTable, Notice, TD, TR } from "@/components/ref";
import { getBankingProvider } from "@/lib/banking-provider";
import { getCardIssuer } from "@/lib/card-provider";
import { institutionAction, limitsAction, runJobsAction } from "../../banking-actions";
export default async function BankingAdmin({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("staff", "banking:admin"); const { m } = await searchParams;
  const insts = await q<{ code: string; name: string; type: string; capabilities: { linking?: boolean; transfers?: boolean; cards?: boolean }; integration_status: string }>("select code,name,type,capabilities,integration_status from institutions order by integration_status desc, name");
  const st = (await q<Record<string, string>>("select (select count(*) from bank_accounts where status='verified') acc, (select count(*) from transfers where status in ('pending_reconciliation','held')) pend, (select count(*) from transfers where status='completed') done, (select count(*) from cards where status='active') cards"))[0];
  const trs = await q<{ id: string; org: string; amount_minor: string; status: string; created_at: string; note: string | null }>("select t.id,o.name org,t.amount_minor,t.status,t.created_at,t.note from transfers t join organizations o on o.id=t.org_id order by t.created_at desc limit 25");
  const orgs = await q<{ id: string; name: string }>("select id,name from organizations order by name");
  return (
    <Shell title="Banques, virements & cartes" sub="Répertoire des établissements, plafonds et supervision des virements (sandbox, non-custodial)." chip="SANDBOX" nav={adminNav} user={u}>
      {m && <Notice>{m}</Notice>}
      <Notice tone="warn">Partenaire bancaire : {getBankingProvider()?.name ?? "aucun"} · Émetteur de cartes : {getCardIssuer()?.name ?? "aucun"}. Le statut « live » est impossible tant que les portes de production (flag <code className="font-metric-table">live_transfers</code>) sont verrouillées. Aucun établissement n’est supposé compatible par défaut.</Notice>
      <div className="mb-space-md grid grid-cols-2 lg:grid-cols-4 gap-gutter"><Stat label="Comptes vérifiés" value={st.acc} /><Stat label="Virements exécutés" value={st.done} /><Stat label="À rapprocher / en revue" value={st.pend} /><Stat label="Cartes actives" value={st.cards} /></div>
      <form action={runJobsAction} className="mb-space-md"><button className="btn-ghost"><span className="material-symbols-outlined text-[18px] me-1.5">fast_forward</span>Exécuter les tâches de virement (planifiés, rapprochements) — sandbox</button></form>
      <Panel title="Répertoire des établissements" className="mb-space-md" flush>
        <RefTable heads={["Établissement", "Capacités & intégration"]} count={insts.length}>
          {insts.map((i) => (
            <tr key={i.code} className={TR}>
              <td className={TD}><div className="font-headline-sm text-label-md text-on-surface font-semibold">{i.name}</div><div className="font-metric-table text-body-sm text-outline">{i.code} · {i.type}</div></td>
              <td className={TD}><form action={institutionAction.bind(null, i.code)} className="flex flex-wrap items-center gap-space-md font-label-sm text-label-sm text-on-surface-variant"><label className="flex items-center gap-1.5"><input type="checkbox" name="linking" defaultChecked={!!i.capabilities.linking} /> liaison</label><label className="flex items-center gap-1.5"><input type="checkbox" name="transfers" defaultChecked={!!i.capabilities.transfers} /> virements</label><label className="flex items-center gap-1.5"><input type="checkbox" name="cards" defaultChecked={!!i.capabilities.cards} /> cartes</label><select name="status" defaultValue={i.integration_status} className="input !w-36 !h-8 !py-0 text-xs"><option value="not_integrated">non intégré</option><option value="sandbox">sandbox</option><option value="live">live</option></select><button className="btn-ghost !min-h-8 !h-8 !py-0 text-xs">Enregistrer (MFA)</button></form></td>
            </tr>))}
        </RefTable>
      </Panel>
      <div className="grid gap-gutter lg:grid-cols-2">
        <Panel title="Plafonds de virement par marchand"><form action={limitsAction} className="grid items-end gap-space-sm md:grid-cols-2"><select name="org" className="input md:col-span-2">{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select><input name="per" className="input" type="number" step="0.01" placeholder="Par virement (DZD)" required /><input name="daily" className="input" type="number" step="0.01" placeholder="Par 24 h (DZD)" required /><button className="btn md:col-span-2">Enregistrer (MFA)</button></form></Panel>
        <Panel title="Derniers virements"><div className="divide-y divide-surface-container">{trs.map((t) => <div key={t.id} className="flex items-center justify-between gap-space-sm py-2.5"><div className="min-w-0"><div className="font-label-md text-label-md text-on-surface">{t.org} · <span className="font-metric-table font-semibold">{money(t.amount_minor)}</span></div><div className="font-metric-table text-body-sm text-outline">{dt(t.created_at)} {t.note}</div></div><Badge s={t.status === "completed" ? "succeeded" : t.status === "failed" ? "failed" : "pending"} /></div>)}{!trs.length && <p className="font-label-md text-label-md text-outline">Aucun virement.</p>}</div></Panel>
      </div>
    </Shell>);
}
