import { dt } from "@/lib/format";
import type { Msg } from "@/lib/support";
export type Att = { id: string; message_id: string | null; original_name: string; size: number; scan_status: string; restricted: boolean; downloadable: boolean };
export function TicketThread({ messages, attachments, token, lang }: { messages: Msg[]; attachments: Att[]; token?: string; lang: string }) {
  return (
    <div className="space-y-3">{messages.map((m) => {
      const atts = attachments.filter((a) => a.message_id === m.id);
      return (
        <div key={m.id} className={`rounded-xl border p-3 text-sm ${m.internal ? "border-amber-300 bg-amber-50" : m.author_kind === "staff" ? "border-brand-100 bg-brand-50" : "bg-white"}`}>
          <div className="mb-1 flex items-center gap-2 text-xs text-zinc-500"><b className="text-zinc-800">{m.author_name}</b>{m.internal && <span className="rounded bg-amber-200 px-1.5 text-[10px] font-bold text-amber-900">NOTE INTERNE</span>}<span className="ml-auto">{dt(m.created_at, lang)}</span></div>
          <div className="whitespace-pre-wrap break-words">{m.body}</div>
          {atts.length > 0 && <div className="mt-2 flex flex-wrap gap-2">{atts.map((a) => a.scan_status !== "clean" ? <span key={a.id} className="rounded bg-rose-50 px-2 py-0.5 text-xs text-rose-700">⚠ {a.original_name} (refusé : sécurité)</span> : a.downloadable ? <a key={a.id} className="rounded border bg-white px-2 py-0.5 text-xs text-brand-600" href={`/api/support/attachments/${a.id}${token ? `?token=${token}` : ""}`}>📎 {a.original_name} ({Math.ceil(a.size / 1024)} Ko){a.restricted && " 🔒"}</a> : <span key={a.id} className="rounded bg-zinc-100 px-2 py-0.5 text-xs text-zinc-500">🔒 {a.original_name} (accès restreint)</span>)}</div>}
        </div>);
    })}</div>);
}
export function ReplyForm({ ticket, token, staff, canned, children }: { ticket: string; token?: string; staff?: boolean; canned?: string; children?: React.ReactNode }) {
  return (
    <form method="post" action="/api/support/reply" encType="multipart/form-data" className="card space-y-2 text-sm">
      <input type="hidden" name="ticket" value={ticket} />{token && <input type="hidden" name="token" value={token} />}
      <textarea name="body" className="input" rows={5} required maxLength={8000} placeholder="Votre message" defaultValue={canned ?? ""} />
      <div className="flex flex-wrap items-center gap-3"><input type="file" name="files" multiple accept=".pdf,.png,.jpg,.jpeg" className="text-xs" /><label className="flex items-center gap-1 text-xs"><input type="checkbox" name="sensitive" /> pièce sensible (accès restreint)</label>{staff && <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="internal" /> note interne (invisible pour le demandeur)</label>}{children}<button className="btn ml-auto">Envoyer</button></div>
      <p className="text-xs text-zinc-500">PDF, PNG ou JPEG — 5 fichiers de 5 Mo max. Ne partagez jamais de mot de passe ni de numéro de carte complet.</p></form>);
}
