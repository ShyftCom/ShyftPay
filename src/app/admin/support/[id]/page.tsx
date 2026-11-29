import { notFound } from "next/navigation";
import Link from "next/link";
import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { dt } from "@/lib/format";
import { Shell, Badge } from "@/components/ui";
import { adminNav } from "@/lib/nav";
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
  return (
    <Shell title={`${tk.number} · ${tk.subject}`} nav={adminNav} user={u}>
      {m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{m}</p>}
      <div className="grid gap-4 lg:grid-cols-3"><div className="space-y-4 lg:col-span-2"><TicketThread messages={msgs} attachments={atts} lang="fr" />
        {cans.length > 0 && <div className="flex flex-wrap gap-2 text-xs"><span className="text-zinc-500">Réponses types :</span>{cans.map((c) => <Link key={c.id} className="rounded border bg-white px-2 py-0.5 text-brand-600" href={`/admin/support/${id}?canned=${c.id}`}>{c.title}</Link>)}</div>}
        <ReplyForm ticket={id} staff canned={pre}><select name="status" className="input !w-44 !py-1 text-xs" defaultValue=""><option value="">Statut auto (en attente demandeur)</option>{STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}</select></ReplyForm></div>
      <div className="space-y-4"><div className="card space-y-2 text-sm"><div className="flex items-center gap-2"><Badge s={["resolved", "closed"].includes(tk.status) ? "succeeded" : tk.status === "escalated" ? "failed" : "pending"} /><b>{tk.status}</b></div>
        <div className="text-xs text-zinc-500">{tk.requester_name} · {tk.requester_email} · {tk.requester_kind}{tk.token && " · lien privé"}</div>{org && <div className="text-xs">Marchand : <b>{org}</b></div>}
        {tk.resource_type && <div className="text-xs">Lié : {tk.resource_type} <code>{tk.resource_id?.slice(0, 8)}</code> {LINKS[tk.resource_type] && <Link className="text-brand-600" href={LINKS[tk.resource_type](tk.resource_id!)}>ouvrir →</Link>}</div>}
        <div className="text-xs">SLA : {sla.paused ? "en pause (attente demandeur)" : <>réponse {sla.firstMet ? "✓" : <span className={sla.firstBreached ? "text-rose-700" : ""}>{dt(sla.firstDue)}</span>} · résolution <span className={sla.resolutionBreached ? "text-rose-700" : ""}>{dt(sla.resolutionDue)}</span></>}</div>
        <div className="text-xs">Assigné : {assignee ? assignee.name : "—"} {!tk.assigned_to && tk.status !== "closed" && <form action={takeAction.bind(null, id)} className="inline"><button className="ml-1 text-brand-600 underline">Prendre</button></form>}</div>
        {tk.csat_score && <div className="text-xs">Satisfaction : {"★".repeat(tk.csat_score)}</div>}</div>
        <div className="card space-y-2 text-sm"><form action={statusAction.bind(null, id)} className="flex gap-2"><select name="status" defaultValue={tk.status} className="input">{STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}</select><button className="btn-ghost">OK</button></form>
          <form action={priorityAction.bind(null, id)} className="flex gap-2"><select name="priority" defaultValue={tk.priority} className="input">{["low", "normal", "high", "urgent"].map((p) => <option key={p}>{p}</option>)}</select><button className="btn-ghost">OK</button></form>
          <form action={deptAction.bind(null, id)} className="flex gap-2"><select name="dept" defaultValue={tk.department} className="input">{DEPARTMENTS.map((d) => <option key={d}>{d}</option>)}</select><button className="btn-ghost">OK</button></form>
          {mgr && <form action={assignAction.bind(null, id)} className="flex gap-2"><select name="agent" defaultValue={tk.assigned_to ?? ""} className="input"><option value="">— non assigné —</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select><button className="btn-ghost">Assigner</button></form>}
          {!["resolved", "closed", "escalated"].includes(tk.status) && <form action={escalateAction.bind(null, id)} className="space-y-1"><input name="reason" className="input" placeholder="Motif d’escalade" required minLength={5} /><button className="btn-ghost w-full text-rose-700">Escalader</button></form>}</div>
        <div className="card space-y-1 text-xs"><h2 className="mb-1 text-sm font-medium">Historique</h2>{events.map((e, i) => <div key={i} className="border-t pt-1"><span className="text-zinc-500">{dt(e.created_at)}</span> {e.kind}{e.detail && ` · ${e.detail}`}</div>)}</div></div></div>
    </Shell>);
}
