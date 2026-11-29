import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { dt } from "@/lib/format";
import { Shell, Stat, Badge } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { Panel, RefTable, Cell, LinkBtn, TD, TDM, TR } from "@/components/ref";
import { inbox, supportStats, DEPARTMENTS, STATUSES } from "@/lib/support";
export default async function SupportInbox({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireUser("staff", "support:handle"); const sp = await searchParams;
  const rows = await inbox({ status: sp.status ?? "active", priority: sp.priority, dept: sp.dept, assignee: sp.assignee, sla: sp.sla, q: sp.q, me: u.id }); const st = await supportStats();
  const done = (x: string) => ["resolved", "closed"].includes(x);
  return (
    <Shell title="Support" sub="Boîte unifiée : tickets marchands et clients, SLA et escalades." chip="SANDBOX" nav={adminNav} user={u}
      actions={can(u.role, "support:manage") ? <LinkBtn href="/admin/support/settings">Réponses types & SLA <span className="material-symbols-outlined text-[16px]">arrow_forward</span></LinkBtn> : undefined}>
      <div className="mb-space-lg grid grid-cols-2 lg:grid-cols-5 gap-gutter"><Stat label="Ouverts" value={st.open} /><Stat label="Non assignés" value={st.unassigned} /><Stat label="Escaladés" value={st.escalated} /><Stat label="SLA dépassé" value={st.breached} /><Stat label="Satisfaction" value={st.csatAvg ? `${st.csatAvg.toFixed(1)} / 5` : "—"} hint={`${st.csatCount} avis`} /></div>
      <form className="bg-surface-container-low rounded-xl shadow-md p-space-md mb-space-md flex flex-wrap items-end gap-space-sm"><input name="q" defaultValue={sp.q} className="input !w-56" placeholder="Recherche (n°, objet, email, message)" />
        <select name="status" defaultValue={sp.status ?? "active"} className="input !w-40"><option value="active">Actifs</option><option value="">Tous</option>{STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}</select>
        <select name="priority" defaultValue={sp.priority ?? ""} className="input !w-32"><option value="">Priorité</option>{["urgent", "high", "normal", "low"].map((p) => <option key={p}>{p}</option>)}</select><select name="dept" defaultValue={sp.dept ?? ""} className="input !w-36"><option value="">Département</option>{DEPARTMENTS.map((d) => <option key={d}>{d}</option>)}</select>
        <select name="assignee" defaultValue={sp.assignee ?? ""} className="input !w-36"><option value="">Tous</option><option value="me">Mes tickets</option><option value="none">Non assignés</option></select><select name="sla" defaultValue={sp.sla ?? ""} className="input !w-36"><option value="">SLA</option><option value="breached">Dépassé</option></select><button className="btn">Filtrer</button></form>
      <Panel flush>
        <RefTable heads={["Ticket", "Demandeur", "Dépt.", ["Priorité", "center"], ["Statut", "center"], "SLA", "Activité"]} count={rows.length} empty="Aucun ticket.">
          {rows.map((r, i) => (
            <tr key={r.id} className={`${TR} align-top`}>
              <td className={TD}><Cell name={r.subject} sub={`${r.number}${r.org ? ` · ${r.org}` : ""}`} i={i} /><div className="mt-1 ms-12"><LinkBtn href={`/admin/support/${r.id}`}>Ouvrir</LinkBtn></div></td>
              <td className={TD}><div className="font-label-md text-label-md text-on-surface">{r.requester_name}</div><div className="font-metric-table text-body-sm text-outline">{r.requester_kind}</div></td>
              <td className={TDM}>{r.department}</td>
              <td className={`${TD} text-center`}><span className={`chip ${r.priority === "urgent" ? "bg-error/10 text-error" : r.priority === "high" ? "bg-warning/15 text-warning" : "bg-surface-container-highest text-on-surface-variant"}`}>{r.priority}</span></td>
              <td className={`${TD} text-center`}><Badge s={done(r.status) ? "succeeded" : r.status === "escalated" ? "failed" : "pending"} /><div className="font-metric-table text-body-sm text-outline mt-0.5">{r.status}{!r.assigned_to && !done(r.status) && " · non assigné"}</div></td>
              <td className={TDM}>{r.sla.firstBreached || r.sla.resolutionBreached ? <span className="font-semibold text-error">dépassé</span> : r.sla.paused ? "en pause" : done(r.status) ? "—" : <span title={`réponse ${dt(r.sla.firstDue)} · résolution ${dt(r.sla.resolutionDue)}`}>{r.sla.firstMet ? "résolution " + dt(r.sla.resolutionDue) : "réponse " + dt(r.sla.firstDue)}</span>}</td>
              <td className={TDM}>{dt(r.last_activity_at)}</td>
            </tr>))}
        </RefTable>
      </Panel>
    </Shell>);
}
