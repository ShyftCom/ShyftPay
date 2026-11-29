import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { dt } from "@/lib/format";
import { Shell, Badge } from "@/components/ui";
import { adminNav } from "@/lib/nav";

export default async function Merchants() {
  const u = await requireUser("staff", "merchants:review");
  const rows = await q<{ id: string; name: string; status: string; created_at: string; email: string | null; case_id: string | null }>("select o.id,o.name,o.status,o.created_at,(select email from users where org_id=o.id limit 1) email, (select id from kyb_cases where org_id=o.id) case_id from organizations o order by created_at desc");
  return (
    <Shell title="Marchands (KYB)" nav={adminNav} user={u}>
      <div className="card overflow-x-auto p-0"><table className="w-full text-sm"><thead className="bg-zinc-50 text-left text-xs text-zinc-500"><tr><th className="p-3">Entreprise</th><th>Contact</th><th>Statut</th><th>Créé</th><th></th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id} className="border-t"><td className="p-3">{r.name}</td><td>{r.email}</td><td><Badge s={r.status} /></td><td>{dt(r.created_at)}</td>
          <td className="p-2">{r.case_id ? <a className="text-brand-600" href={`/admin/kyb/${r.case_id}`}>Dossier KYB</a> : <span className="text-xs text-zinc-400">Pas de dossier</span>}</td></tr>)}</tbody></table></div>
      <p className="mt-3 text-xs text-zinc-500">Le statut marchand ne change que par décision d’un dossier KYB. La vérification n’active pas les capacités financières réelles (verrouillées par feature flags).</p>
    </Shell>);
}
