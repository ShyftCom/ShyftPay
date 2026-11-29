import Link from "next/link";
import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { dt } from "@/lib/format";
import { Shell, Stat, Badge } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { inbox, supportStats, DEPARTMENTS, STATUSES } from "@/lib/support";
export default async function SupportInbox({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireUser("staff", "support:handle"); const sp = await searchParams;
  const rows = await inbox({ status: sp.status ?? "active", priority: sp.priority, dept: sp.dept, assignee: sp.assignee, sla: sp.sla, q: sp.q, me: u.id }); const st = await supportStats();
  return (
    <Shell title="Support — boîte unifiée" nav={adminNav} user={u}>
      <div className="mb-4 grid gap-4 md:grid-cols-5"><Stat label="Ouverts" value={st.open} /><Stat label="Non assignés" value={st.unassigned} /><Stat label="Escaladés" value={st.escalated} /><Stat label="SLA dépassé" value={st.breached} /><Stat label="Satisfaction" value={st.csatAvg ? `${st.csatAvg.toFixed(1)} / 5` : "—"} hint={`${st.csatCount} avis`} /></div>
      <form className="card mb-3 flex flex-wrap items-end gap-2 text-sm"><input name="q" defaultValue={sp.q} className="input !w-56" placeholder="Recherche (n°, objet, email, message)" />
        <select name="status" defaultValue={sp.status ?? "active"} className="input !w-40"><option value="active">Actifs</option><option value="">Tous</option>{STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}</select>
        <select name="priority" defaultValue={sp.priority ?? ""} className="input !w-32"><option value="">Priorité</option>{["urgent", "high", "normal", "low"].map((p) => <option key={p}>{p}</option>)}</select><select name="dept" defaultValue={sp.dept ?? ""} className="input !w-36"><option value="">Département</option>{DEPARTMENTS.map((d) => <option key={d}>{d}</option>)}</select>
        <select name="assignee" defaultValue={sp.assignee ?? ""} className="input !w-36"><option value="">Tous</option><option value="me">Mes tickets</option><option value="none">Non assignés</option></select><select name="sla" defaultValue={sp.sla ?? ""} className="input !w-36"><option value="">SLA</option><option value="breached">Dépassé</option></select><button className="btn">Filtrer</button>{can(u.role, "support:manage") && <Link className="ml-auto text-brand-600" href="/admin/support/settings">Réponses types & SLA →</Link>}</form>
      <div className="card overflow-x-auto p-0"><table className="w-full text-sm"><thead className="bg-zinc-50 text-left text-xs text-zinc-500"><tr><th className="p-3">N°</th><th>Objet</th><th>Demandeur</th><th>Dépt.</th><th>Priorité</th><th>Statut</th><th>SLA</th><th>Activité</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id} className="border-t align-top"><td className="p-3 font-mono text-xs">{r.number}</td><td><Link className="text-brand-600" href={`/admin/support/${r.id}`}>{r.subject}</Link>{r.org && <div className="text-xs text-zinc-400">{r.org}</div>}</td><td className="text-xs">{r.requester_name}<div className="text-zinc-400">{r.requester_kind}</div></td><td className="text-xs">{r.department}</td>
          <td><span className={`rounded px-1.5 text-xs ${r.priority === "urgent" ? "bg-rose-100 text-rose-800" : r.priority === "high" ? "bg-amber-100 text-amber-800" : "bg-zinc-100"}`}>{r.priority}</span></td><td><Badge s={["resolved", "closed"].includes(r.status) ? "succeeded" : r.status === "escalated" ? "failed" : "pending"} /><div className="text-xs text-zinc-500">{r.status}{!r.assigned_to && !["resolved", "closed"].includes(r.status) && " · non assigné"}</div></td>
          <td className="text-xs">{r.sla.firstBreached || r.sla.resolutionBreached ? <span className="font-medium text-rose-700">dépassé</span> : r.sla.paused ? <span className="text-zinc-500">en pause</span> : ["resolved", "closed"].includes(r.status) ? "—" : <span title={`réponse ${dt(r.sla.firstDue)} · résolution ${dt(r.sla.resolutionDue)}`}>{r.sla.firstMet ? "résolution " + dt(r.sla.resolutionDue) : "réponse " + dt(r.sla.firstDue)}</span>}</td><td className="text-xs whitespace-nowrap">{dt(r.last_activity_at)}</td></tr>)}</tbody></table>
        {!rows.length && <p className="p-6 text-sm text-zinc-500">Aucun ticket.</p>}</div>
    </Shell>);
}
