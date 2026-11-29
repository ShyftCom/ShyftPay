import { notFound } from "next/navigation";
import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { dt } from "@/lib/format";
import { Shell, Badge } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import type { Signal } from "@/lib/risk";
import { takeRiskCase, resolveRiskCase } from "../../../risk-actions";
export default async function RiskCase({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("staff", "risk:review"); const { id } = await params; const { m } = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const c = (await q<{ id: string; category: string; subject_type: string; subject_id: string; status: string; note: string | null; str_reference: string | null; org_id: string; org: string; score: number | null; level: string | null; signals: Signal[] | null; created_at: string }>(
    "select c.*,o.name org,e.score,e.level,e.signals from risk_cases c left join organizations o on o.id=c.org_id left join risk_events e on e.id=c.event_id where c.id=$1", [id]))[0]; if (!c) notFound();
  const active = ["open", "in_review", "escalated"].includes(c.status);
  const related = await q<{ subject_type: string; score: number; decision: string; created_at: string }>("select subject_type,score,decision,created_at from risk_events where org_id=$1 order by created_at desc limit 8", [c.org_id]);
  return (
    <Shell title={`Dossier ${c.category.toUpperCase()} · ${c.org}`} nav={adminNav} user={u}>
      {m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{m}</p>}
      <div className="grid gap-4 lg:grid-cols-3"><div className="card space-y-3 text-sm lg:col-span-2">
        <div className="flex flex-wrap items-center gap-3"><Badge s={c.status} /><span>Sujet : <b>{c.subject_type}</b> <code className="text-xs">{c.subject_id.slice(0, 8)}</code></span><span>Score <b className="font-mono tabular-nums">{c.score}</b> ({c.level})</span><span className="text-zinc-500">{dt(c.created_at)}</span></div>
        <h2 className="font-medium">Pourquoi ce dossier ?</h2><ul className="space-y-2">{(c.signals ?? []).map((x, i) => <li key={i} className="rounded border p-2"><div className="flex gap-2"><code className="text-xs">{x.rule}@v{x.version}</code><span className="text-xs text-zinc-500">{x.category}</span><b className="ml-auto">+{x.points}</b></div><div>{x.detail}</div></li>)}</ul>
        <p className="text-xs text-zinc-500">Les signaux statistiques ne déclenchent qu’une revue manuelle et une suspension de règlement ; aucune décision défavorable irréversible n’est prise automatiquement. Le marchand ne voit qu’un message générique.</p>
        {c.note && <div className="rounded bg-zinc-50 p-2"><b>Note :</b> {c.note}{c.str_reference && <> · Réf. STR : <code>{c.str_reference}</code></>}</div>}</div>
      <div className="space-y-4">
        {c.status === "open" && <form action={takeRiskCase.bind(null, id)} className="card"><button className="btn w-full">Prendre en charge</button></form>}
        {active && <form action={resolveRiskCase.bind(null, id)} className="card space-y-2 text-sm"><h2 className="font-medium">Décision</h2>
          <select name="outcome" className="input"><option value="false_positive">Faux positif (rien à signaler)</option><option value="confirmed">Risque confirmé</option><option value="escalated">Escalader (déclaration de soupçon)</option></select>
          <input name="str" className="input" placeholder="Réf. déclaration STR (si transmise par le responsable)" maxLength={80} />
          <textarea name="note" className="input" rows={3} required minLength={5} maxLength={1000} placeholder="Justification obligatoire" />
          <button className="btn w-full">Enregistrer</button><p className="text-xs text-zinc-500">La transmission d’une déclaration de soupçon à l’autorité se fait par le responsable conformité, via le canal officiel. ShyftPay n’envoie rien automatiquement. Ne pas informer le marchand.</p></form>}
        <div className="card space-y-1 text-sm"><h2 className="font-medium">Historique du marchand</h2>{related.map((r, i) => <div key={i} className="flex justify-between border-t py-1 text-xs"><span>{r.subject_type} · {r.decision}</span><span className="font-mono tabular-nums">{r.score} · {dt(r.created_at)}</span></div>)}</div></div></div>
    </Shell>);
}
