import { notFound } from "next/navigation";
import Link from "next/link";
import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { Shell } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { dt } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { retryRunAction, cancelRunAction, resumeRunAction } from "@/lib/workflow-actions";
export default async function Run({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("staff", "workflows:manage"); const { id } = await params; const { m } = await searchParams; const { lang } = await getT();
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const r = (await q<{ id: string; type: string; key: string; status: string; step: string; attempt: number; next_run_at: string; last_error: string | null; created_at: string; finished_at: string | null; state: unknown; input: unknown; waiting_for: string | null }>("select * from workflow_runs where id=$1", [id]))[0]; if (!r) notFound();
  const events = await q<{ id: string; at: string; kind: string; step: string | null; detail: unknown }>("select id,at,kind,step,detail from workflow_events where run_id=$1 order by id", [id]);
  const open = ["pending", "waiting", "running"].includes(r.status);
  return (<Shell title="Workflows" nav={adminNav} user={u}><Link className="mb-3 inline-block text-sm text-brand-600" href="/admin/workflows">← Workflows</Link>
    {m && <p role="status" className="mb-3 rounded bg-brand-50 p-3 text-sm">{m}</p>}
    <div className="card mb-4 space-y-2 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><div><b>{r.type}</b> <span className="font-mono text-xs text-zinc-500">{r.key}</span></div><span className="rounded bg-zinc-100 px-2 py-0.5 text-xs">{r.status}</span></div>
      <div className="grid gap-2 md:grid-cols-4"><div>Étape : <b>{r.step}</b></div><div>Essais : {r.attempt}</div><div>Prochaine : {open ? dt(r.next_run_at, lang) : "—"}</div><div>{r.waiting_for ? `Attend le signal : ${r.waiting_for}` : ""}</div></div>
      {r.last_error && <p className="rounded bg-rose-50 p-2 text-rose-700">{r.last_error}</p>}
      <div className="flex gap-2">{r.status === "cancelled" && r.type.startsWith("job_") && <form action={resumeRunAction}><input type="hidden" name="id" value={r.id} /><button className="btn">Reprendre la tâche</button></form>}{r.status === "failed" && <form action={retryRunAction}><input type="hidden" name="id" value={r.id} /><button className="btn">Relancer</button></form>}{open && <form action={cancelRunAction} className="flex gap-2"><input type="hidden" name="id" value={r.id} /><input className="input" name="reason" placeholder="Motif" maxLength={200} /><button className="btn-ghost">Annuler</button></form>}</div></div>
    <div className="grid gap-4 md:grid-cols-2"><div className="card text-xs"><h3 className="mb-1 font-semibold">État</h3><pre className="whitespace-pre-wrap break-all">{JSON.stringify(r.state, null, 1)}</pre><h3 className="mb-1 mt-3 font-semibold">Entrée</h3><pre className="whitespace-pre-wrap break-all">{JSON.stringify(r.input, null, 1)}</pre></div>
      <div className="card text-sm"><h3 className="mb-2 font-semibold">Historique</h3>{events.map((e) => <div key={e.id} className="border-t py-1.5 first:border-0"><span className="text-xs text-zinc-500">{dt(e.at, lang)}</span> <b>{e.kind}</b>{e.step ? ` · ${e.step}` : ""}<div className="break-all text-xs text-zinc-500">{JSON.stringify(e.detail)}</div></div>)}</div></div>
  </Shell>);
}
