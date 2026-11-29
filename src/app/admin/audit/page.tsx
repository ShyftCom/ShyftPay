import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { dt } from "@/lib/format";
import { Shell } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { Panel, RefTable, TD, TDM, TR } from "@/components/ref";
export default async function Audit() {
  const u = await requireUser("staff", "audit:read");
  const rows = await q<{ id: string; action: string; actor_role: string | null; resource: string | null; resource_id: string | null; hash: string; created_at: string }>("select id,action,actor_role,resource,resource_id,hash,created_at from audit_logs order by id desc limit 200");
  return (
    <Shell title="Journal d’audit" sub="Chaîne de hachage append-only — 200 derniers événements." chip="CHAÎNÉ" nav={adminNav} user={u}>
      <Panel flush>
        <RefTable heads={["#", "Date", "Action", "Rôle", "Ressource", "Hash"]} count={rows.length} empty="Aucun événement.">
          {rows.map((r) => (
            <tr key={r.id} className={TR}>
              <td className={TDM}>{r.id}</td><td className={TDM}>{dt(r.created_at)}</td>
              <td className={`${TD} font-metric-table text-body-sm text-on-surface whitespace-nowrap`}>{r.action}</td>
              <td className={TDM}>{r.actor_role}</td>
              <td className={TDM}>{r.resource} {r.resource_id?.slice(0, 8)}</td>
              <td className={`${TD} font-metric-table text-body-sm text-outline whitespace-nowrap`}>{r.hash.slice(0, 10)}…</td>
            </tr>))}
        </RefTable>
      </Panel>
    </Shell>);
}
