import { notFound } from "next/navigation";
import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { dt } from "@/lib/format";
import { Shell, Badge } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { Panel, Notice } from "@/components/ref";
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
    <Shell title={`Dossier ${c.category.toUpperCase()} · ${c.org}`} sub={`Sujet ${c.subject_type} ${c.subject_id.slice(0, 8)} · ouvert ${dt(c.created_at)}`} chip="SANDBOX" nav={adminNav} user={u}>
      {m && <Notice>{m}</Notice>}
      <div className="grid gap-gutter lg:grid-cols-3">
        <Panel className="lg:col-span-2" title="Pourquoi ce dossier ?" sub={`Score ${c.score ?? "—"} (${c.level ?? "—"})`} actions={<Badge s={c.status} />}>
          <ul className="space-y-space-sm">{(c.signals ?? []).map((x, i) => <li key={i} className="rounded-lg bg-surface-container p-space-sm"><div className="flex gap-space-sm items-center"><code className="font-metric-table text-body-sm text-on-surface">{x.rule}@v{x.version}</code><span className="font-label-sm text-label-sm text-outline">{x.category}</span><b className="ms-auto font-metric-table text-primary">+{x.points}</b></div><div className="font-label-md text-label-md text-on-surface-variant mt-0.5">{x.detail}</div></li>)}</ul>
          <p className="mt-space-sm font-label-sm text-label-sm text-outline">Les signaux statistiques ne déclenchent qu’une revue manuelle et une suspension de règlement ; aucune décision défavorable irréversible n’est prise automatiquement. Le marchand ne voit qu’un message générique.</p>
          {c.note && <div className="mt-space-sm rounded-lg bg-surface-container p-space-sm font-label-md text-label-md"><b>Note :</b> {c.note}{c.str_reference && <> · Réf. STR : <code className="font-metric-table">{c.str_reference}</code></>}</div>}
        </Panel>
        <div className="space-y-gutter">
          {c.status === "open" && <form action={takeRiskCase.bind(null, id)}><button className="btn w-full">Prendre en charge</button></form>}
          {active && <Panel title="Décision"><form action={resolveRiskCase.bind(null, id)} className="space-y-space-sm">
            <select name="outcome" className="input"><option value="false_positive">Faux positif (rien à signaler)</option><option value="confirmed">Risque confirmé</option><option value="escalated">Escalader (déclaration de soupçon)</option></select>
            <input name="str" className="input" placeholder="Réf. déclaration STR (si transmise par le responsable)" maxLength={80} />
            <textarea name="note" className="input" rows={3} required minLength={5} maxLength={1000} placeholder="Justification obligatoire" />
            <button className="btn w-full">Enregistrer</button><p className="font-label-sm text-label-sm text-outline">La transmission d’une déclaration de soupçon à l’autorité se fait par le responsable conformité, via le canal officiel. ShyftPay n’envoie rien automatiquement. Ne pas informer le marchand.</p></form></Panel>}
          <Panel title="Historique du marchand"><div className="divide-y divide-surface-container">{related.map((r, i) => <div key={i} className="flex justify-between gap-space-sm py-2 font-metric-table text-body-sm"><span className="text-on-surface-variant">{r.subject_type} · {r.decision}</span><span className="text-outline">{r.score} · {dt(r.created_at)}</span></div>)}</div></Panel>
        </div>
      </div>
    </Shell>);
}
