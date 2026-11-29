import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { money, dt } from "@/lib/format";
import { Shell, Badge } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { settleConfirm } from "../../actions";
export default async function Settlements({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("staff", "admin:access");
  const { m } = await searchParams;
  const rows = await q<{ id: string; org: string; amount_minor: string; status: string; created_at: string }>("select s.id,g.name org,s.amount_minor,s.status,s.created_at from settlements s join organizations g on g.id=s.org_id order by s.created_at desc");
  return (
    <Shell title="Règlements (confirmation partenaire — sandbox)" nav={adminNav} user={u}>
      {m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{m}</p>}
      <div className="card overflow-x-auto p-0"><table className="w-full text-sm"><thead className="bg-zinc-50 text-left text-xs text-zinc-500"><tr><th className="p-3">Date</th><th>Marchand</th><th>Montant net</th><th>Statut</th><th></th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id} className="border-t"><td className="p-3">{dt(r.created_at)}</td><td>{r.org}</td><td>{money(r.amount_minor)}</td><td><Badge s={r.status} /></td>
          <td className="p-2">{r.status === "requested" && can(u.role, "settlements:confirm") && <form action={settleConfirm.bind(null, r.id)}><button className="btn-ghost !py-1 text-xs">Confirmer</button></form>}</td></tr>)}</tbody></table>
        {!rows.length && <p className="p-6 text-sm text-zinc-500">Aucune demande.</p>}</div>
    </Shell>);
}
