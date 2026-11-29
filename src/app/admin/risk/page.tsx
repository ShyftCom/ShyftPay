import Link from "next/link";
import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { dt } from "@/lib/format";
import { Shell, Stat, Badge } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import type { Signal } from "@/lib/risk";
export default async function RiskHome({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const u = await requireUser("staff", "risk:review"); const { s } = await searchParams;
  const st = (await q<Record<string, string>>("select count(*) filter (where status in ('open','in_review')) open, count(*) filter (where status='escalated') esc, count(*) filter (where status='open' and created_at < now()-interval '2 days') stale from risk_cases"))[0];
  const ev = (await q<Record<string, string>>("select count(*) n, count(*) filter (where decision='block') b from risk_events where created_at > now()-interval '24 hours'"))[0];
  const rs = (await q<{ n: string }>("select count(*) n from risk_restrictions where lifted_at is null and (expires_at is null or expires_at>now())"))[0].n;
  const cases = await q<{ id: string; category: string; subject_type: string; status: string; org: string; score: number | null; created_at: string }>(
    "select c.id,c.category,c.subject_type,c.status,o.name org,e.score,c.created_at from risk_cases c left join organizations o on o.id=c.org_id left join risk_events e on e.id=c.event_id where ($1::text is null or c.status=$1) order by (c.status in ('open','in_review','escalated')) desc, e.score desc nulls last, c.created_at desc limit 100", [s || null]);
  const events = await q<{ id: string; subject_type: string; org: string; score: number; level: string; decision: string; signals: Signal[]; created_at: string }>("select e.id,e.subject_type,o.name org,e.score,e.level,e.decision,e.signals,e.created_at from risk_events e left join organizations o on o.id=e.org_id order by e.created_at desc limit 15");
  return (
    <Shell title="Risque & fraude" nav={adminNav} user={u}>
      <div className="mb-4 grid gap-4 md:grid-cols-4"><Stat label="Dossiers ouverts" value={st.open} hint={`${st.stale} > 48 h`} /><Stat label="Escaladés (STR)" value={st.esc} /><Stat label="Évaluations 24 h" value={ev.n} hint={`${ev.b} blocages explicites`} /><Stat label="Restrictions actives" value={rs} /></div>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">{["", "open", "in_review", "escalated", "confirmed", "false_positive"].map((x) => <Link key={x} href={x ? `/admin/risk?s=${x}` : "/admin/risk"} className={`rounded border px-2 py-1 ${(s ?? "") === x ? "bg-brand-600 text-white" : "bg-white"}`}>{x || "tous"}</Link>)}<Link className="ml-auto text-brand-600" href="/admin/risk/rules">Règles, listes & restrictions →</Link></div>
      <div className="card overflow-x-auto p-0"><table className="w-full text-sm"><thead className="bg-zinc-50 text-left text-xs text-zinc-500"><tr><th className="p-3">Date</th><th>Catégorie</th><th>Sujet</th><th>Marchand</th><th>Score</th><th>Statut</th><th></th></tr></thead>
        <tbody>{cases.map((c) => <tr key={c.id} className="border-t"><td className="p-3">{dt(c.created_at)}</td><td><span className={`rounded px-1.5 text-xs ${c.category === "aml" ? "bg-rose-50 text-rose-700" : "bg-zinc-100"}`}>{c.category}</span></td><td>{c.subject_type}</td><td>{c.org}</td><td className="font-mono tabular-nums">{c.score ?? "—"}</td><td><Badge s={c.status} /></td><td className="p-3"><Link className="text-brand-600" href={`/admin/risk/${c.id}`}>Ouvrir</Link></td></tr>)}</tbody></table>
        {!cases.length && <p className="p-6 text-sm text-zinc-500">Aucun dossier de risque.</p>}</div>
      <div className="card mt-4 text-sm"><h2 className="mb-2 font-medium">Dernières évaluations (explications)</h2>{events.map((e) => <details key={e.id} className="border-t py-1"><summary className="cursor-pointer"><span className="font-mono tabular-nums">{e.score}</span> · {e.level} · <b>{e.decision}</b> · {e.subject_type} · {e.org} · <span className="text-xs text-zinc-500">{dt(e.created_at)}</span></summary><ul className="ml-5 list-disc text-xs">{e.signals.map((x, i) => <li key={i}><code>{x.rule}@v{x.version}</code> (+{x.points}) {x.detail}</li>)}</ul></details>)}
        {!events.length && <p className="text-zinc-500">Aucune évaluation notable.</p>}</div>
    </Shell>);
}
