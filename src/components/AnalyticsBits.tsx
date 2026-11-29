import type { ReactNode } from "react";
import { pct } from "@/lib/analytics";
/** Filter bar (GET form): preset or custom dates, comparison mode. */
export function FilterBar({ sp, action }: { sp: Record<string, string | undefined>; action: string }) {
  return (
    <form action={action} className="card mb-4 flex flex-wrap items-end gap-3 text-sm">
      <div><label className="label">Période</label><select name="preset" defaultValue={sp.preset ?? "30d"} className="input"><option value="7d">7 derniers jours</option><option value="30d">30 derniers jours</option><option value="90d">90 derniers jours</option><option value="365d">12 derniers mois</option></select></div>
      <div><label className="label">Du</label><input type="date" name="from" defaultValue={sp.from} className="input" /></div><div><label className="label">Au (inclus)</label><input type="date" name="to" defaultValue={sp.to} className="input" /></div>
      <div><label className="label">Comparer à</label><select name="compare" defaultValue={sp.compare ?? "none"} className="input"><option value="none">—</option><option value="previous">Période précédente</option><option value="year">Même période, an passé</option></select></div>
      <button className="btn">Appliquer</button><span className="text-xs text-zinc-500">Dates personnalisées prioritaires sur la période prédéfinie.</span></form>);
}
export function Delta({ cur, prev, invert }: { cur: number | null; prev: number | null | undefined; invert?: boolean }) {
  if (cur === null || prev === null || prev === undefined) return null; const d = pct(cur, prev); if (d === null) return <span className="text-xs text-zinc-400">nouveau</span>;
  const good = invert ? d <= 0 : d >= 0; return <span className={`text-xs font-medium ${Math.abs(d) < 0.05 ? "text-zinc-500" : good ? "text-emerald-600" : "text-rose-600"}`}>{d >= 0 ? "▲" : "▼"} {Math.abs(d).toFixed(1)} %</span>;
}
export const Kpi = ({ label, value, delta, hint }: { label: string; value: ReactNode; delta?: ReactNode; hint?: string }) => (
  <div className="card"><div className="text-xs text-zinc-500">{label}</div><div className="mt-1 flex items-baseline gap-2"><span className="font-mono text-xl font-semibold tabular-nums">{value}</span>{delta}</div>{hint && <div className="mt-1 text-xs text-zinc-400">{hint}</div>}</div>);
export const qs = (sp: Record<string, string | undefined>, extra: Record<string, string> = {}) => new URLSearchParams(Object.entries({ ...sp, ...extra }).filter(([k, v]) => v && ["preset", "from", "to", "compare", "q", "format", "pii"].includes(k)) as [string, string][]).toString();
export function ExportLinks({ report, sp, formats = ["csv", "xlsx", "pdf"] }: { report: string; sp: Record<string, string | undefined>; formats?: string[] }) {
  return <span className="inline-flex gap-1">{formats.map((f) => <a key={f} className="rounded border bg-white px-2 py-0.5 text-xs text-brand-600" href={`/api/reports/${report}?${qs(sp, { format: f })}`}>{f.toUpperCase()}</a>)}</span>;
}
