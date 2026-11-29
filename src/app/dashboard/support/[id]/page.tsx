import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { Shell, Badge } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { TicketThread, ReplyForm } from "@/components/TicketThread";
import { attachmentsFor, canView, eventsFor, loadTicket, messagesFor, type Viewer } from "@/lib/support";
import { closeAction, rateAction } from "../../../support-actions";
import { dt } from "@/lib/format";
export default async function Ticket({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("merchant"); const { t, lang } = await getT(); const { id } = await params; const { m } = await searchParams; if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const v: Viewer = { kind: "merchant", id: u.id, role: u.role, orgId: u.org_id! }; const tk = await loadTicket(id); if (!tk || !(await canView(tk, v))) notFound();
  const msgs = await messagesFor(tk, v); const atts = await attachmentsFor(tk, v); const events = await eventsFor(id); const done = ["resolved", "closed"].includes(tk.status);
  return (
    <Shell title={`${tk.number} · ${tk.subject}`} nav={merchantNav} user={u}>
      {m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{m}</p>}
      <div className="grid gap-4 lg:grid-cols-3"><div className="space-y-4 lg:col-span-2"><TicketThread messages={msgs} attachments={atts} lang={lang} />
        {tk.status !== "closed" || true ? <ReplyForm ticket={id} /> : null}</div>
        <div className="space-y-4"><div className="card space-y-2 text-sm"><div className="flex items-center gap-2"><Badge s={done ? "succeeded" : tk.status === "escalated" ? "failed" : "pending"} /><span className="text-xs">{tk.status}</span></div><div className="text-xs text-zinc-500">Priorité {tk.priority} · {tk.category}</div>{tk.resource_type && <div className="text-xs">Concerne : {tk.resource_type} <code>{tk.resource_id?.slice(0, 8)}</code></div>}
          {tk.status !== "closed" && <form action={closeAction.bind(null, id, undefined)}><button className="btn-ghost w-full">Clôturer la demande</button></form>}</div>
          {done && !tk.csat_score && <form action={rateAction.bind(null, id, undefined)} className="card space-y-2 text-sm"><h2 className="font-medium">Votre avis</h2><select name="score" className="input">{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{"★".repeat(n)}{"☆".repeat(5 - n)}</option>)}</select><input name="comment" className="input" maxLength={500} placeholder="Commentaire (optionnel)" /><button className="btn w-full">Envoyer</button></form>}
          {tk.csat_score && <div className="card text-sm">Votre note : {"★".repeat(tk.csat_score)}</div>}
          <div className="card space-y-1 text-xs"><h2 className="mb-1 text-sm font-medium">Historique</h2>{events.map((e, i) => <div key={i} className="border-t pt-1"><span className="text-zinc-500">{dt(e.created_at, lang)}</span> {e.kind}{e.detail && ` · ${e.detail}`}</div>)}</div></div></div>
    </Shell>);
}
