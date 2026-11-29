import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { dt } from "@/lib/format";
import { Shell, Badge } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { Panel, RefTable, Cell, LinkBtn, TD, TDM, TR } from "@/components/ref";

export default async function Merchants() {
  const u = await requireUser("staff", "merchants:review");
  const rows = await q<{ id: string; name: string; status: string; created_at: string; email: string | null; case_id: string | null }>("select o.id,o.name,o.status,o.created_at,(select email from users where org_id=o.id limit 1) email, (select id from kyb_cases where org_id=o.id) case_id from organizations o order by created_at desc");
  return (
    <Shell title="Marchands (KYB)" sub="Statut des marchands et accès aux dossiers de vérification." chip="SANDBOX" nav={adminNav} user={u}>
      <Panel flush>
        <RefTable heads={["Entreprise & contact", "Statut", "Créé", ["Dossier", "right"]]} count={rows.length} empty="Aucun marchand.">
          {rows.map((r, i) => (
            <tr key={r.id} className={TR}>
              <td className={TD}><Cell name={r.name} sub={r.email ?? "—"} i={i} /></td>
              <td className={TD}><Badge s={r.status} /></td>
              <td className={TDM}>{dt(r.created_at)}</td>
              <td className={`${TD} text-right`}>{r.case_id ? <LinkBtn href={`/admin/kyb/${r.case_id}`}>Dossier KYB</LinkBtn> : <span className="font-label-sm text-label-sm text-outline">Pas de dossier</span>}</td>
            </tr>))}
        </RefTable>
      </Panel>
      <p className="mt-space-sm font-label-sm text-label-sm text-outline">Le statut marchand ne change que par décision d’un dossier KYB. La vérification n’active pas les capacités financières réelles (verrouillées par feature flags).</p>
    </Shell>);
}
