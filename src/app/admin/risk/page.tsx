import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { dt } from "@/lib/format";
import { Shell, Stat, Badge } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { Panel, RefTable, Cell, LinkBtn, Pills, TD, TDM, TR, KpiStrip } from "@/components/ref";
import type { Signal } from "@/lib/risk";
const FILTERS = ["", "open", "in_review", "escalated", "confirmed", "false_positive"];
export default async function RiskHome({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const u = await requireUser("staff", "risk:review"); const { s } = await searchParams;
  const st = (await q<Record<string, string>>("select count(*) filter (where status in ('open','in_review')) open, count(*) filter (where status='escalated') esc, count(*) filter (where status='open' and created_at < now()-interval '2 days') stale from risk_cases"))[0];
  const ev = (await q<Record<string, string>>("select count(*) n, count(*) filter (where decision='block') b from risk_events where created_at > now()-interval '24 hours'"))[0];
  const rs = (await q<{ n: string }>("select count(*) n from risk_restrictions where lifted_at is null and (expires_at is null or expires_at>now())"))[0].n;
  const cases = await q<{ id: string; category: string; subject_type: string; status: string; org: string; score: number | null; created_at: string }>(
    "select c.id,c.category,c.subject_type,c.status,o.name org,e.score,c.created_at from risk_cases c left join organizations o on o.id=c.org_id left join risk_events e on e.id=c.event_id where ($1::text is null or c.status=$1) order by (c.status in ('open','in_review','escalated')) desc, e.score desc nulls last, c.created_at desc limit 100", [s || null]);
  const events = await q<{ id: string; subject_type: string; org: string; score: number; level: string; decision: string; signals: Signal[]; created_at: string }>("select e.id,e.subject_type,o.name org,e.score,e.level,e.decision,e.signals,e.created_at from risk_events e left join organizations o on o.id=e.org_id order by e.created_at desc limit 15");
  return (
    <Shell title="Risque & fraude" sub="Dossiers, évaluations et restrictions — les signaux déclenchent une revue humaine, jamais une décision irréversible." chip="SANDBOX" nav={adminNav} user={u}
      actions={<LinkBtn href="/admin/risk/rules">Règles, listes & restrictions <span className="material-symbols-outlined text-[16px]">arrow_forward</span></LinkBtn>}>
      <div className="mb-4"><KpiStrip items={[{ label: "Dossiers ouverts", value: st.open, hint: `${st.stale} de plus de 48 h`, delta: Number(st.stale) ? "en retard" : undefined, tone: "warn" }, { label: "Escaladés (STR)", value: st.esc, tone: "bad", delta: Number(st.esc) ? "STR" : undefined }, { label: "Évaluations · 24 h", value: ev.n, hint: `${ev.b} blocage(s) explicite(s)`, delta: Number(ev.b) ? `${ev.b} bloqués` : undefined, tone: "bad" }, { label: "Restrictions actives", value: rs }]} /></div>
      <Panel title="Dossiers de risque" flush actions={<Pills items={FILTERS.map((x) => ({ href: x ? `/admin/risk?s=${x}` : "/admin/risk", label: x ? x.replaceAll("_", " ") : "tous", active: (s ?? "") === x }))} />}>
        <RefTable heads={["Marchand & sujet", "Catégorie", ["Score", "right"], ["Statut", "center"], "Date", ["", "right"]]} count={cases.length} empty="Aucun dossier de risque.">
          {cases.map((c, i) => (
            <tr key={c.id} className={TR}>
              <td className={TD}><Cell name={c.org ?? "—"} sub={c.subject_type} i={i} /></td>
              <td className={TD}><span className={`inline-flex items-center px-2 py-0.5 rounded font-label-sm text-[11px] font-semibold ${c.category === "aml" ? "bg-error/10 text-error" : "bg-surface-container-highest text-on-surface-variant"}`}>{c.category}</span></td>
              <td className={`${TD} text-right`}>{c.score == null ? "—" : <span className="inline-flex items-center gap-2"><span className="h-1.5 w-14 overflow-hidden rounded-full bg-surface-container-high"><span className={`block h-full ${c.score >= 75 ? "bg-error" : c.score >= 60 ? "bg-warning" : "bg-tertiary"}`} style={{ width: `${Math.min(100, c.score)}%` }} /></span><span className={`mono font-semibold ${c.score >= 75 ? "text-error" : c.score >= 60 ? "text-warning" : "text-on-surface"}`}>{c.score}</span></span>}</td>
              <td className={`${TD} text-center`}><Badge s={c.status} /></td>
              <td className={TDM}>{dt(c.created_at)}</td>
              <td className={`${TD} text-right`}><LinkBtn href={`/admin/risk/${c.id}`}>Ouvrir</LinkBtn></td>
            </tr>))}
        </RefTable>
      </Panel>
      <Panel className="mt-space-lg" title="Dernières évaluations" sub="Explications règle par règle">
        <div className="divide-y divide-surface-container">{events.map((e) => (
          <details key={e.id} className="py-2.5"><summary className="cursor-pointer font-label-md text-label-md text-on-surface"><span className="font-metric-table font-bold">{e.score}</span> · {e.level} · <b>{e.decision}</b> · {e.subject_type} · {e.org} · <span className="font-metric-table text-body-sm text-outline">{dt(e.created_at)}</span></summary>
            <ul className="mt-2 ms-5 list-disc font-metric-table text-body-sm text-on-surface-variant space-y-0.5">{e.signals.map((x, i) => <li key={i}><code>{x.rule}@v{x.version}</code> (+{x.points}) {x.detail}</li>)}</ul></details>))}
          {!events.length && <p className="font-label-md text-label-md text-outline">Aucune évaluation notable.</p>}</div>
      </Panel>
    </Shell>);
}
