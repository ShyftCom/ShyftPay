import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { dt } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { Shell } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { REPORTS } from "@/lib/reports";
import { newSchedule, removeSchedule } from "../../reports-actions";
export default async function Reports({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("merchant", "reports:view"); const { t, lang } = await getT(); const { m } = await searchParams; const exp = can(u.role, "reports:export"), pii = can(u.role, "reports:pii"), sch = can(u.role, "reports:schedule");
  const cat = Object.entries(REPORTS).filter(([, d]) => d.audience === "merchant" && can(u.role, d.perm)); const today = new Date().toISOString().slice(0, 10); const m30 = new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10);
  const schedules = await q<{ id: string; name: string; report_key: string; period: string; frequency: string; format: string; next_run_at: string; last_run_at: string | null }>("select id,name,report_key,period,frequency,format,next_run_at,last_run_at from scheduled_reports where org_id=$1 and active order by created_at desc", [u.org_id]);
  const runs = await q<{ id: string; report_key: string; format: string; rows: number; created_at: string; period_from: string }>("select id,report_key,format,rows,created_at,period_from from report_runs where org_id=$1 order by created_at desc limit 20", [u.org_id]);
  return (
    <Shell title={t("nav.reports")} nav={merchantNav} user={u}>
      {m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{m}</p>}
      {exp ? <form method="get" className="card mb-6 space-y-3 text-sm" action="/api/reports/sales" id="exp"><h2 className="font-medium">Exporter un rapport</h2>
        <div className="grid items-end gap-3 md:grid-cols-5"><div className="md:col-span-2 text-xs text-zinc-500">Période, recherche et option s’appliquent au rapport choisi ci-dessous.</div><div><label className="label">Du</label><input type="date" name="from" defaultValue={m30} className="input" /></div><div><label className="label">Au (inclus)</label><input type="date" name="to" defaultValue={today} className="input" /></div><div><label className="label">Recherche (transactions)</label><input name="q" className="input" maxLength={80} /></div></div>
        {pii && <label className="flex items-center gap-2 text-xs"><input type="checkbox" name="pii" value="1" /> Inclure les emails clients complets (donnée personnelle — export audité)</label>}
        <div className="space-y-2">{cat.map(([k, d]) => <div key={k} className="flex items-center gap-3"><span className="w-56">{d.title}</span>{["csv", "xlsx", "pdf"].map((f) => <button key={f} formAction={`/api/reports/${k}`} name="format" value={f} className="rounded border bg-white px-2 py-0.5 text-xs text-brand-600">{f.toUpperCase()}</button>)}</div>)}</div>
        <p className="text-xs text-zinc-500">Les emails clients sont masqués par défaut (a***@domaine). Les cellules commençant par = + - @ sont neutralisées contre l’injection de formules. Limite : 50 000 lignes (le PDF affiche les 300 premières).</p></form> : <p className="mb-4 rounded bg-amber-50 p-3 text-sm text-amber-800">Votre rôle permet de consulter l’analytique mais pas d’exporter.</p>}
      {sch && <section className="card mb-6 space-y-3 text-sm"><h2 className="font-medium">Rapports programmés</h2>
        <form action={newSchedule} className="grid items-end gap-2 md:grid-cols-6"><input name="name" className="input md:col-span-2" placeholder="Nom (ex: Ventes du mois)" required minLength={3} maxLength={80} /><select name="key" className="input">{cat.map(([k, d]) => <option key={k} value={k}>{d.title}</option>)}</select><select name="period" className="input"><option value="last_7d">7 derniers jours</option><option value="last_30d">30 derniers jours</option><option value="last_month">Mois précédent</option></select><select name="frequency" className="input"><option value="weekly">Chaque lundi</option><option value="monthly">Le 1ᵉʳ du mois</option></select><select name="format" className="input"><option value="csv">CSV</option><option value="xlsx">Excel</option><option value="pdf">PDF</option></select><button className="btn md:col-span-6 md:w-fit">Programmer</button></form>
        <p className="text-xs text-zinc-500">Les rapports programmés ne contiennent jamais de données personnelles en clair et ne sont pas joints aux emails : vous recevez une notification et téléchargez le fichier ici.</p>
        {schedules.map((s) => <div key={s.id} className="flex flex-wrap items-center gap-2 border-t pt-2"><b>{s.name}</b><span className="text-xs text-zinc-500">{REPORTS[s.report_key]?.title} · {s.frequency} · {s.period} · {s.format.toUpperCase()} · prochain {dt(s.next_run_at, lang)}</span><form className="ml-auto" action={removeSchedule.bind(null, s.id)}><button className="text-xs text-rose-600 underline">Supprimer</button></form></div>)}</section>}
      <section className="card text-sm"><h2 className="mb-2 font-medium">Rapports générés</h2>{runs.map((r) => <div key={r.id} className="flex items-center gap-3 border-t py-1"><span>{REPORTS[r.report_key]?.title ?? r.report_key}</span><span className="text-xs text-zinc-500">{dt(r.created_at, lang)} · {r.rows} lignes · {r.format.toUpperCase()}</span><a className="ml-auto text-xs text-brand-600" href={`/api/reports/runs/${r.id}`}>Télécharger</a></div>)}{!runs.length && <p className="text-zinc-500">Aucun rapport généré.</p>}</section>
    </Shell>);
}
