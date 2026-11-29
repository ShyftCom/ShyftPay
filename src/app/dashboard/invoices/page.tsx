import Link from "next/link";
import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { money, dt } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { Shell, Badge } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { newInvoice } from "../../commerce-actions";
export default async function Invoices({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("merchant", "payments:read"); const { t, lang } = await getT(); const { m } = await searchParams;
  const rows = await q<{ id: string; number: string | null; status: string; customer_name: string; total_minor: string; due_date: string | null; created_at: string; subscription_id: string | null }>("select id,number,status,customer_name,total_minor,due_date,created_at,subscription_id from invoices where org_id=$1 order by created_at desc limit 100", [u.org_id]);
  return (
    <Shell title={t("nav.invoices")} nav={merchantNav} user={u}>
      {m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{m}</p>}
      <form action={newInvoice} className="card mb-6 space-y-3 text-sm"><h2 className="font-medium">Nouvelle facture</h2>
        <div className="grid gap-3 md:grid-cols-4"><div><label className="label">Client</label><input className="input" name="name" required minLength={2} /></div><div><label className="label">Email</label><input className="input" name="email" type="email" required /></div>
          <div><label className="label">Échéance (jours)</label><input className="input" name="due" type="number" min="0" max="90" defaultValue={15} /></div><div><label className="label">TVA (%)</label><select className="input" name="tax"><option value="0">0 %</option><option value="9">9 %</option><option value="19">19 %</option></select></div></div>
        {[1, 2, 3].map((i) => <div key={i} className="grid gap-3 md:grid-cols-6"><div className="md:col-span-3"><label className="label">Ligne {i}</label><input className="input" name={`d${i}`} maxLength={200} required={i === 1} /></div><div><label className="label">Qté</label><input className="input" name={`q${i}`} type="number" min="1" defaultValue={1} /></div><div className="md:col-span-2"><label className="label">Prix unitaire (DZD)</label><input className="input" name={`u${i}`} type="number" step="0.01" min="0" required={i === 1} /></div></div>)}
        <div className="grid gap-3 md:grid-cols-4"><div><label className="label">Remise (DZD)</label><input className="input" name="discount" type="number" step="0.01" min="0" /></div><div className="md:col-span-3"><label className="label">Notes</label><input className="input" name="notes" maxLength={500} /></div></div>
        <div className="flex gap-2"><button className="btn-ghost" name="send" value="0">Enregistrer le brouillon</button><button className="btn" name="send" value="1">Émettre la facture</button></div></form>
      <div className="card overflow-x-auto p-0"><table className="w-full text-sm"><thead className="bg-zinc-50 text-left text-xs text-zinc-500"><tr><th className="p-3">N°</th><th>Client</th><th>Total</th><th>Statut</th><th>Échéance</th><th></th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id} className="border-t"><td className="p-3 font-mono text-xs">{r.number ?? "brouillon"}{r.subscription_id && <span className="ml-1 text-zinc-400">↻</span>}</td><td>{r.customer_name}</td><td className="font-mono tabular-nums">{money(r.total_minor, "DZD", lang)}</td><td><Badge s={r.status === "open" ? "open_inv" : r.status} /></td><td>{r.due_date ? dt(r.due_date, lang) : "—"}</td><td className="p-3"><Link className="text-brand-600" href={`/dashboard/invoices/${r.id}`}>{t("c.details")}</Link></td></tr>)}</tbody></table>
        {!rows.length && <p className="p-6 text-sm text-zinc-500">Aucune facture.</p>}</div>
    </Shell>);
}
