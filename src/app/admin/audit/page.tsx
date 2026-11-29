import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { dt } from "@/lib/format";
import { Shell } from "@/components/ui";
import { adminNav } from "@/lib/nav";
export default async function Audit() {
  const u = await requireUser("staff", "audit:read");
  const rows = await q<{ id: string; action: string; actor_role: string | null; resource: string | null; resource_id: string | null; hash: string; created_at: string }>("select id,action,actor_role,resource,resource_id,hash,created_at from audit_logs order by id desc limit 200");
  return (
    <Shell title="Journal d’audit (chaîné)" nav={adminNav} user={u}>
      <div className="card overflow-x-auto p-0"><table className="w-full text-sm"><thead className="bg-zinc-50 text-left text-xs text-zinc-500"><tr><th className="p-3">#</th><th>Date</th><th>Action</th><th>Rôle</th><th>Ressource</th><th>Hash</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id} className="border-t"><td className="p-3">{r.id}</td><td>{dt(r.created_at)}</td><td>{r.action}</td><td>{r.actor_role}</td><td className="font-mono text-xs">{r.resource} {r.resource_id?.slice(0, 8)}</td><td className="font-mono text-xs">{r.hash.slice(0, 10)}…</td></tr>)}</tbody></table></div>
    </Shell>);
}
