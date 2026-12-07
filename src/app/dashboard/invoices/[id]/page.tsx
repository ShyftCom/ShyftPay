import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { money, dt } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { Shell, Badge } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { sendInvoice, voidInv, creditNote } from "../../../commerce-actions";
export default async function InvoicePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("merchant", "payments:read"); const { t, lang } = await getT(); const { id } = await params; const { m } = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const i = (await q<Record<string, string | number | null>>("select * from invoices where id=$1 and org_id=$2", [id, u.org_id]))[0]; if (!i) notFound();
  const lines = await q<{ description: string; quantity: number; unit_amount_minor: string }>("select description,quantity,unit_amount_minor from invoice_lines where invoice_id=$1", [id]);
  const events = await q<{ kind: string; body: string; created_at: string }>("select kind,body,created_at from invoice_events where invoice_id=$1 order by id desc", [id]);
  const cns = await q<{ id: string; number: string; amount_minor: string; reason: string; status: string }>("select id,number,amount_minor,reason,status from credit_notes where invoice_id=$1 order by created_at", [id]);
  const h = await headers(); const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`; const M = (v: unknown) => money(String(v ?? 0), "DZD", lang);
  const status = String(i.status); const manage = can(u.role, "commerce:manage");
  return (
    <Shell title={`Facture ${i.number ?? "(brouillon)"}`} nav={merchantNav} user={u}>
      {m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{m}</p>}
      <div className="grid gap-4 lg:grid-cols-3"><div className="card space-y-3 text-sm lg:col-span-2">
        <div className="flex flex-wrap items-center gap-3"><Badge s={status === "open" ? "open_inv" : status} /><span>{String(i.customer_name)} · {String(i.customer_email)}</span><a className="ml-auto text-brand-600" href={`/api/invoices/${id}/pdf`}>PDF (FR)</a><a className="text-brand-600" href={`/api/invoices/${id}/pdf?lang=en`}>PDF (EN)</a></div>
        <table className="w-full"><thead className="text-left text-xs text-zinc-500"><tr><th className="py-1">Description</th><th>Qté</th><th>PU</th><th className="text-right">Montant</th></tr></thead><tbody>{lines.map((l, k) => <tr key={k} className="border-t"><td className="py-1">{l.description}</td><td>{l.quantity}</td><td className="font-mono tabular-nums">{M(l.unit_amount_minor)}</td><td className="text-right font-mono tabular-nums">{M(l.quantity * Number(l.unit_amount_minor))}</td></tr>)}</tbody></table>
        <div className="ml-auto w-64 space-y-1 font-mono tabular-nums"><div className="flex justify-between"><span>Sous-total</span><span>{M(i.subtotal_minor)}</span></div>{Number(i.discount_minor) > 0 && <div className="flex justify-between"><span>Remise</span><span>-{M(i.discount_minor)}</span></div>}{Number(i.tax_bps) > 0 && <div className="flex justify-between"><span>TVA {Number(i.tax_bps) / 100}%</span><span>{M(i.tax_minor)}</span></div>}<div className="flex justify-between border-t pt-1 font-semibold"><span>Total</span><span>{M(i.total_minor)}</span></div></div>
        {i.due_date && <div className="text-zinc-500">Échéance : {dt(String(i.due_date), lang)}</div>}
        {status !== "draft" && <div className="rounded bg-zinc-50 p-2 text-xs">Lien de paiement client : <a className="font-mono text-brand-600 break-all" href={`/i/${i.token}`} target="_blank">{origin}/i/{String(i.token)}</a></div>}
        <div className="flex flex-wrap gap-2">{manage && status === "draft" && <form action={sendInvoice.bind(null, id)}><button className="btn">Émettre la facture</button></form>}{manage && ["draft", "open"].includes(status) && <form action={voidInv.bind(null, id)}><button className="btn-ghost">Annuler</button></form>}</div>
        {status === "paid" && can(u.role, "payments:refund") && <form action={creditNote.bind(null, id)} className="mt-2 flex flex-wrap items-end gap-2 border-t pt-3"><div><label className="label">Avoir — montant (DZD)</label><input className="input" name="amount" type="number" step="0.01" min="1" required /></div><div className="grow"><label className="label">Motif</label><input className="input" name="reason" required minLength={3} maxLength={200} /></div><button className="btn-ghost">Émettre l’avoir + rembourser</button></form>}
        {cns.map((c) => <div key={c.number} className="flex justify-between border-t pt-1 text-xs"><span>{c.number} — {c.reason}{c.status === "issued" && <> · <a className="text-brand-600" href={`/api/credit-notes/${c.id}/pdf`}>PDF (FR)</a> · <a className="text-brand-600" href={`/api/credit-notes/${c.id}/pdf?lang=en`}>PDF (EN)</a></>}</span><span className="font-mono tabular-nums">-{M(c.amount_minor)} ({c.status})</span></div>)}</div>
      <div className="card space-y-2 text-sm"><h2 className="font-medium">Historique</h2>{events.map((e, k) => <div key={k} className="border-t pt-1"><div className="text-xs text-zinc-500">{dt(e.created_at, lang)}</div>{e.body}</div>)}</div></div>
    </Shell>);
}
