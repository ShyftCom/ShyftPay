import Link from "next/link";
import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { Shell } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { dt } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { workflowStats } from "@/lib/workflow";
const STATUSES = ["pending", "running", "waiting", "succeeded", "failed", "cancelled"];
const tone: Record<string, string> = { failed: "bg-rose-100 text-rose-800", succeeded: "bg-emerald-100 text-emerald-800", cancelled: "bg-zinc-200 text-zinc-700", running: "bg-sky-100 text-sky-800", waiting: "bg-amber-100 text-amber-800", pending: "bg-violet-100 text-violet-800" };
/** Durable workflow runs: state machine position, timers and history. Failed runs are dead-lettered and need an operator. */
export default async function Workflows({ searchParams }: { searchParams: Promise<{ status?: string; type?: string }> }) {
  const u = await requireUser("staff", "workflows:manage"); const { lang } = await getT(); const f = await searchParams;
  const status = STATUSES.includes(f.status ?? "") ? f.status! : null, type = /^[a-z_]{1,40}$/.test(f.type ?? "") ? f.type! : null;
  const [rows, stats, types] = await Promise.all([
    q<{ id: string; type: string; key: string; status: string; step: string; attempt: number; next_run_at: string; last_error: string | null; created_at: string }>("select id,type,key,status,step,attempt,next_run_at,last_error,created_at from workflow_runs where ($1::text is null or status=$1) and ($2::text is null or type=$2) order by (status='failed') desc, created_at desc limit 200", [status, type]),
    workflowStats(), q<{ type: string }>("select distinct type from workflow_runs order by 1")]);
  return (<Shell title="Workflows" nav={adminNav} user={u}>
    <div className="mb-4 flex flex-wrap gap-2 text-sm">{STATUSES.map((s) => <Link key={s} href={`/admin/workflows?status=${s}`} className={`rounded px-2 py-1 ${tone[s]}`}>{s} · {stats.byStatus[s] ?? 0}</Link>)}{(status || type) && <Link className="px-2 py-1 underline" href="/admin/workflows">tout</Link>}<span className="ml-auto text-xs text-zinc-500">retard max : {stats.overdueSeconds}s</span></div>
    <form className="card mb-4 flex flex-wrap items-end gap-3 text-sm"><div><label className="label">Type</label><select className="input" name="type" defaultValue={type ?? ""}><option value="">Tous</option>{types.map((t) => <option key={t.type}>{t.type}</option>)}</select></div><div><label className="label">Statut</label><select className="input" name="status" defaultValue={status ?? ""}><option value="">Tous</option>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select></div><button className="btn">Filtrer</button></form>
    <div className="card overflow-x-auto p-0"><table className="w-full text-sm"><thead className="bg-zinc-50 text-left text-xs text-zinc-500"><tr><th className="p-3">Créé</th><th>Type</th><th>Clé</th><th>Étape</th><th>Statut</th><th>Prochaine exécution</th><th>Essais</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.id} className="border-t"><td className="p-3 whitespace-nowrap"><Link className="text-brand-600" href={`/admin/workflows/${r.id}`}>{dt(r.created_at, lang)}</Link></td><td>{r.type}</td><td className="font-mono text-xs">{r.key.slice(0, 8)}</td><td>{r.step}</td><td><span className={`rounded px-1.5 py-0.5 text-xs ${tone[r.status]}`}>{r.status}</span></td><td className="whitespace-nowrap">{["pending", "waiting", "running"].includes(r.status) ? dt(r.next_run_at, lang) : "—"}</td><td>{r.attempt}{r.last_error ? <span className="ml-2 text-xs text-rose-600" title={r.last_error}>⚠</span> : null}</td></tr>)}</tbody></table>{!rows.length && <p className="p-6 text-sm text-zinc-500">Aucun run.</p>}</div>
  </Shell>);
}
