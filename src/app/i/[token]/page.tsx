import { notFound } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { q } from "@/lib/db";
import { money, dt } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { Sandbox, LangSwitch, Badge } from "@/components/ui";
import { invoicePay } from "../../commerce-actions";
export default async function PublicInvoice({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ e?: string }> }) {
  const { token } = await params; const { e } = await searchParams; const { t, lang } = await getT();
  if (!/^[0-9a-f]{64}$/.test(token)) notFound();
  const i = (await q<Record<string, string | number | null>>("select i.*,o.name org from invoices i join organizations o on o.id=i.org_id where i.token=$1 and i.status<>'draft'", [token]))[0]; if (!i) notFound();
  const lines = await q<{ description: string; quantity: number; unit_amount_minor: string }>("select description,quantity,unit_amount_minor from invoice_lines where invoice_id=$1", [i.id]);
  const cns = await q<{ id: string; number: string; amount_minor: string }>("select id,number,amount_minor from credit_notes where invoice_id=$1 and status='issued' order by number", [i.id]);
  const M = (v: unknown) => money(String(v ?? 0), "DZD", lang); const st = String(i.status);
  return (
    <div className="mx-auto mt-10 max-w-lg space-y-4 px-4 pb-10 text-sm">
      <div className="flex items-center justify-between"><span className="flex items-center gap-2 font-semibold text-brand-700"><ShieldCheck size={18} /> ShyftPay</span><span className="flex items-center gap-2"><LangSwitch /><Sandbox /></span></div>
      <div className="card space-y-2"><div className="flex items-center justify-between"><div><div className="text-zinc-500">{String(i.org)}</div><div className="font-mono text-xs">{String(i.number)}</div></div><Badge s={st === "open" ? "open_inv" : st} /></div>
        <div className="text-3xl font-semibold font-mono tabular-nums">{M(i.total_minor)}</div>{i.due_date && <div className="text-zinc-500">Échéance : {dt(String(i.due_date), lang)}</div>}
        <div className="space-y-1 border-t pt-2">{lines.map((l, k) => <div key={k} className="flex justify-between gap-3"><span>{l.description}{l.quantity > 1 ? ` × ${l.quantity}` : ""}</span><span className="font-mono tabular-nums">{M(l.quantity * Number(l.unit_amount_minor))}</span></div>)}
          {Number(i.discount_minor) > 0 && <div className="flex justify-between"><span>Remise</span><span className="font-mono tabular-nums">-{M(i.discount_minor)}</span></div>}{Number(i.tax_bps) > 0 && <div className="flex justify-between"><span>TVA {Number(i.tax_bps) / 100}%</span><span className="font-mono tabular-nums">{M(i.tax_minor)}</span></div>}</div>
        <a className="text-brand-600" href={`/api/i/${token}/pdf`}>Télécharger le PDF</a>
        {cns.map((c) => <div key={c.id} className="flex justify-between gap-3 border-t pt-1"><a className="text-brand-600" href={`/api/i/${token}/credit-notes/${c.id}/pdf`}>Avoir {c.number} (PDF)</a><span className="font-mono tabular-nums">-{M(c.amount_minor)}</span></div>)}</div>
      {e && <p className="rounded bg-rose-50 p-3 text-rose-700">{e}</p>}
      {st === "open" && <form action={invoicePay.bind(null, token)}><button className="btn w-full">{t("ck.pay")} {M(i.total_minor)}</button></form>}
      {st === "paid" && <p className="card text-emerald-700">✓ Facture payée.</p>}{["void", "uncollectible"].includes(st) && <p className="card text-zinc-600">Cette facture n’est plus payable.</p>}
    </div>);
}
