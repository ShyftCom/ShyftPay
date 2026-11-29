import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { Shell } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { toggleFlag } from "../../actions";
export default async function Flags() {
  const u = await requireUser("staff", "flags:manage");
  const rows = await q<{ key: string; enabled: boolean; locked: boolean; description: string }>("select * from feature_flags order by key");
  return (
    <Shell title="Feature flags" nav={adminNav} user={u}>
      <div className="space-y-3">{rows.map((f) => (
        <div key={f.key} className="card flex items-center justify-between"><div><div className="font-mono text-sm">{f.key}</div><div className="text-xs text-zinc-500">{f.description}</div></div>
          {f.locked ? <span className="text-xs text-zinc-500">🔒 verrouillé — portes de production non satisfaites</span>
            : <form action={toggleFlag.bind(null, f.key)}><button className="btn-ghost">{f.enabled ? "Activé" : "Désactivé"}</button></form>}</div>))}</div>
    </Shell>);
}
