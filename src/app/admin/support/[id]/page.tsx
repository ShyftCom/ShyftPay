import { notFound } from "next/navigation";
import Link from "next/link";
import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { dt } from "@/lib/format";
import { Shell, Badge } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { Panel, Notice } from "@/components/ref";
import { TicketThread, ReplyForm } from "@/components/TicketThread";
import { attachmentsFor, eventsFor, loadTicket, messagesFor, slaPolicies, slaState, DEPARTMENTS, STATUSES, type Viewer } from "@/lib/support";
import { takeAction, assignAction, statusAction, priorityAction, deptAction, escalateAction } from "../../../support-actions";
const LINKS: Record<string, (id: string) => string> = { kyb_case: (id) => `/admin/kyb/${id}`, order: () => "/admin/orders", dispute: () => "/admin/disputes", settlement: () => "/admin/settlements" };
export default async function StaffTicket({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ m?: string; canned?: string }> }) {
  const u = await requireUser("staff", "support:handle"); const { id } = await params; const { m, canned } = await searchParams; if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const tk = await loadTicket(id); if (!tk) notFound(); const v: Viewer = { kind: "staff", id: u.id, role: u.role };
  const msgs = await messagesFor(tk, v); const atts = await attachmentsFor(tk, v); const events = await eventsFor(id); const sla = slaState(tk, await slaPolicies());
  const org = tk.org_id ? (await q<{ name: string }>("select name from organizations where id=$1", [tk.org_id]))[0]?.name : null; const agents = (await q<{ id: string; name: string; role: string }>("select id,name,role from users where kind='staff'")).filter((a) => can(a.role, "support:handle"));
  const cans = await q<{ id: string; title: string; body: string }>("select id,title,body from canned_responses where active and (department is null or department=$1) order by title", [tk.department]); const pre = canned ? cans.find((c) => c.id === canned)?.body : undefined;
  const mgr = can(u.role, "support:manage"); const assignee = agents.find((a) => a.id === tk.assigned_to);
  const done = ["resolved", "closed"].includes(tk.status);
  return (
    <Shell title={`${tk.number} · ${tk.subject}`} sub={`${tk.requester_name} · ${tk.requester_kind}${org ? ` · ${org}` : ""}`} chip={tk.priority.toUpperCase()} nav={adminNav} user={u}>
      {m && <Notice>{m}</Notice>}
      <div className="grid gap-gutter lg:grid-cols-3"><div className="space-y-space-md lg:col-span-2"><TicketThread messages={msgs} attachments={atts} lang="fr" />
        {cans.length > 0 && <div className="flex flex-wrap items-center gap-space-sm font-label-sm text-label-sm"><span className="text-outline">Réponses types :</span>{cans.map((c) => <Link key={c.id} className="rounded bg-surface-container-high hover:bg-surface-container-highest px-2.5 py-1 text-primary transition-colors" href={`/admin/support/${id}?canned=${c.id}`}>{c.title}</Link>)}</div>}
        <ReplyForm ticket={id} staff canned={pre}><select name="status" className="input !w-44 !py-1 text-xs" defaultValue=""><option value="">Statut auto (en attente demandeur)</option>{STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}</select></ReplyForm></div>
      <div className="space-y-gutter">
        <Panel title="Ticket" actions={<Badge s={done ? "succeeded" : tk.status === "escalated" ? "failed" : "pending"} />}><div className="space-y-space-xs font-label-md text-label-md text-on-surface-variant">
          <div className="font-metric-table text-body-sm text-outline">{tk.requester_email}{tk.token && " · lien privé"}</div>
          <div>Statut : <b className="text-on-surface">{tk.status}</b></div>
          {tk.resource_type && <div>Lié : {tk.resource_type} <code className="font-metric-table text-body-sm">{tk.resource_id?.slice(0, 8)}</code> {LINKS[tk.resource_type] && <Link className="text-primary hover:underline" href={LINKS[tk.resource_type](tk.resource_id!)}>ouvrir →</Link>}</div>}
          <div>SLA : {sla.paused ? "en pause (attente demandeur)" : <>réponse {sla.firstMet ? "✓" : <span className={sla.firstBreached ? "text-error" : ""}>{dt(sla.firstDue)}</span>} · résolution <span className={sla.resolutionBreached ? "text-error" : ""}>{dt(sla.resolutionDue)}</span></>}</div>
          <div>Assigné : <b className="text-on-surface">{assignee ? assignee.name : "—"}</b> {!tk.assigned_to && tk.status !== "closed" && <form action={takeAction.bind(null, id)} className="inline"><button className="ms-1 text-primary hover:underline cursor-pointer">Prendre</button></form>}</div>
          {tk.csat_score && <div>Satisfaction : {"★".repeat(tk.csat_score)}</div>}</div></Panel>
        <Panel title="Actions"><div className="space-y-space-sm"><form action={statusAction.bind(null, id)} className="flex gap-space-sm"><select name="status" defaultValue={tk.status} className="input">{STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}</select><button className="btn-ghost">OK</button></form>
          <form action={priorityAction.bind(null, id)} className="flex gap-space-sm"><select name="priority" defaultValue={tk.priority} className="input">{["low", "normal", "high", "urgent"].map((p) => <option key={p}>{p}</option>)}</select><button className="btn-ghost">OK</button></form>
          <form action={deptAction.bind(null, id)} className="flex gap-space-sm"><select name="dept" defaultValue={tk.department} className="input">{DEPARTMENTS.map((d) => <option key={d}>{d}</option>)}</select><button className="btn-ghost">OK</button></form>
          {mgr && <form action={assignAction.bind(null, id)} className="flex gap-space-sm"><select name="agent" defaultValue={tk.assigned_to ?? ""} className="input"><option value="">— non assigné —</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select><button className="btn-ghost">Assigner</button></form>}
          {!["resolved", "closed", "escalated"].includes(tk.status) && <form action={escalateAction.bind(null, id)} className="space-y-space-xs"><input name="reason" className="input" placeholder="Motif d’escalade" required minLength={5} /><button className="btn-ghost w-full !text-error">Escalader</button></form>}</div></Panel>
        <Panel title="Historique"><div className="divide-y divide-surface-container font-metric-table text-body-sm">{events.map((e, i) => <div key={i} className="py-1.5"><span className="text-outline">{dt(e.created_at)}</span> <span className="text-on-surface-variant">{e.kind}{e.detail && ` · ${e.detail}`}</span></div>)}</div></Panel>
      </div></div>
    </Shell>);
}
