import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { money, dt } from "@/lib/format";
import { Shell, Badge, Stat } from "@/components/ui";
import { adminNav } from "@/lib/nav";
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
    <Shell title="Banques, virements & cartes" nav={adminNav} user={u}>
      {m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{m}</p>}
      <p className="mb-4 rounded bg-amber-50 p-3 text-sm text-amber-800">Partenaire bancaire : {getBankingProvider()?.name ?? "aucun"} · Émetteur de cartes : {getCardIssuer()?.name ?? "aucun"}. Le statut « live » est impossible tant que les portes de production (flag <code>live_transfers</code>) sont verrouillées. Aucun établissement n’est supposé compatible par défaut.</p>
      <div className="mb-4 grid gap-4 md:grid-cols-4"><Stat label="Comptes vérifiés" value={st.acc} /><Stat label="Virements exécutés" value={st.done} /><Stat label="À rapprocher / en revue" value={st.pend} /><Stat label="Cartes actives" value={st.cards} /></div>
      <form action={runJobsAction} className="mb-4"><button className="btn-ghost">⏩ Exécuter les tâches de virement (planifiés, rapprochements) — sandbox</button></form>
      <section className="card mb-4 overflow-x-auto p-0"><h2 className="p-3 font-medium">Répertoire des établissements</h2><table className="w-full text-sm"><thead className="bg-zinc-50 text-left text-xs text-zinc-500"><tr><th className="p-3">Établissement</th><th>Capacités</th><th>Intégration</th><th></th></tr></thead>
        <tbody>{insts.map((i) => <tr key={i.code} className="border-t"><td className="p-3">{i.name}<div className="text-xs text-zinc-400">{i.code} · {i.type}</div></td>
          <td colSpan={3} className="p-2"><form action={institutionAction.bind(null, i.code)} className="flex flex-wrap items-center gap-3 text-xs"><label><input type="checkbox" name="linking" defaultChecked={!!i.capabilities.linking} /> liaison</label><label><input type="checkbox" name="transfers" defaultChecked={!!i.capabilities.transfers} /> virements</label><label><input type="checkbox" name="cards" defaultChecked={!!i.capabilities.cards} /> cartes</label><select name="status" defaultValue={i.integration_status} className="input !w-36 !py-1 text-xs"><option value="not_integrated">non intégré</option><option value="sandbox">sandbox</option><option value="live">live</option></select><button className="btn-ghost !py-1">Enregistrer (MFA)</button></form></td></tr>)}</tbody></table></section>
      <div className="grid gap-4 lg:grid-cols-2"><form action={limitsAction} className="card grid items-end gap-2 text-sm md:grid-cols-2"><h2 className="font-medium md:col-span-2">Plafonds de virement par marchand</h2><select name="org" className="input md:col-span-2">{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select><input name="per" className="input" type="number" step="0.01" placeholder="Par virement (DZD)" required /><input name="daily" className="input" type="number" step="0.01" placeholder="Par 24 h (DZD)" required /><button className="btn md:col-span-2">Enregistrer (MFA)</button></form>
        <section className="card text-sm"><h2 className="mb-2 font-medium">Derniers virements</h2>{trs.map((t) => <div key={t.id} className="flex items-center justify-between border-t py-1"><span>{t.org} · <span className="font-mono tabular-nums">{money(t.amount_minor)}</span><div className="text-xs text-zinc-500">{dt(t.created_at)} {t.note}</div></span><Badge s={t.status === "completed" ? "succeeded" : t.status === "failed" ? "failed" : "pending"} /></div>)}{!trs.length && <p className="text-zinc-500">Aucun virement.</p>}</section></div>
    </Shell>);
}
