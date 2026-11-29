import { notFound } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { getT } from "@/lib/i18n";
import { Sandbox, LangSwitch, Badge } from "@/components/ui";
import { TicketThread, ReplyForm } from "@/components/TicketThread";
import { attachmentsFor, loadByToken, messagesFor, type Viewer } from "@/lib/support";
import { closeAction, rateAction } from "../../../support-actions";
export default async function PublicTicket({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ m?: string }> }) {
  const { token } = await params; const { m } = await searchParams; const { lang } = await getT(); const tk = await loadByToken(token); if (!tk) notFound();
  const v: Viewer = { kind: "token", token }; const msgs = await messagesFor(tk, v); const atts = await attachmentsFor(tk, v); const done = ["resolved", "closed"].includes(tk.status);
  return (
    <div className="mx-auto mt-10 max-w-2xl space-y-4 px-4 pb-10 text-sm">
      <div className="flex items-center justify-between"><span className="flex items-center gap-2 font-semibold text-brand-700"><ShieldCheck size={18} /> ShyftPay · Support</span><span className="flex items-center gap-2"><LangSwitch /><Sandbox /></span></div>
      {m && <p className="rounded bg-brand-50 p-3">{m}</p>}
      <div className="card flex flex-wrap items-center gap-2"><b>{tk.number}</b><span>{tk.subject}</span><span className="ml-auto flex items-center gap-2"><Badge s={done ? "succeeded" : "pending"} /><span className="text-xs text-zinc-500">{tk.status}</span></span></div>
      <TicketThread messages={msgs} attachments={atts} token={token} lang={lang} />
      <ReplyForm ticket={tk.id} token={token} />
      <div className="flex flex-wrap items-start gap-3">{tk.status !== "closed" && <form action={closeAction.bind(null, tk.id, token)}><button className="btn-ghost">Clôturer ma demande</button></form>}
        {done && !tk.csat_score && <form action={rateAction.bind(null, tk.id, token)} className="card flex flex-wrap items-center gap-2"><select name="score" className="input !w-auto">{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{"★".repeat(n)}{"☆".repeat(5 - n)}</option>)}</select><input name="comment" className="input !w-56" maxLength={500} placeholder="Commentaire (optionnel)" /><button className="btn">Évaluer</button></form>}</div>
      <p className="text-xs text-zinc-500">Ce lien est personnel : ne le partagez pas.</p>
    </div>);
}
