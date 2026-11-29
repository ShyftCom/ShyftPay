import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { Shell } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { Panel } from "@/components/ref";
import { toggleFlag } from "../../actions";
export default async function Flags() {
  const u = await requireUser("staff", "flags:manage");
  const rows = await q<{ key: string; enabled: boolean; locked: boolean; description: string }>("select * from feature_flags order by key");
  return (
    <Shell title="Feature flags" sub="Les drapeaux de production restent verrouillés tant que les portes de production ne sont pas satisfaites." chip="SANDBOX" nav={adminNav} user={u}>
      <Panel flush><div className="divide-y divide-surface-container">{rows.map((f) => (
        <div key={f.key} className="flex flex-wrap items-center justify-between gap-space-sm p-space-md hover:bg-surface-container transition-colors">
          <div className="min-w-0"><div className="font-metric-table text-label-md font-semibold text-on-surface">{f.key}</div><div className="font-label-sm text-label-sm text-outline">{f.description}</div></div>
          {f.locked ? <span className="flex items-center gap-1.5 font-label-sm text-label-sm text-warning"><span className="material-symbols-outlined text-[16px]">lock</span>verrouillé — portes de production non satisfaites</span>
            : <form action={toggleFlag.bind(null, f.key)}><button className={`px-3 py-1.5 rounded font-label-sm text-label-sm font-semibold cursor-pointer transition-colors ${f.enabled ? "bg-tertiary/10 text-tertiary hover:bg-tertiary/20" : "bg-surface-container-high text-on-surface-variant hover:bg-surface-container-highest"}`}>{f.enabled ? "Activé" : "Désactivé"}</button></form>}
        </div>))}</div></Panel>
    </Shell>);
}
