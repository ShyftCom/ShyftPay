import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { money, dt } from "@/lib/format";
import { Shell, Badge } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { Cell, Notice } from "@/components/ref";
import { staffDispute } from "../../actions";
export default async function Disputes({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("staff", "disputes:resolve");
  const { m } = await searchParams;
  const rows = await q<{ id: string; category: string; status: string; org: string; amount: string; refunded: string; created_at: string }>(
    `select d.id,d.category,d.status,g.name org,p.amount_minor amount,p.refunded_minor refunded,d.created_at from disputes d join orders o on o.id=d.order_id join payments p on p.id=o.payment_id join organizations g on g.id=o.org_id order by (d.status in ('open','under_review')) desc, d.created_at desc`);
  const msgs = await q<{ dispute_id: string; author: string; body: string; created_at: string }>("select dispute_id,author,body,created_at from dispute_messages order by created_at");
  return (
    <Shell title="Litiges" sub="Arbitrage acheteur / marchand : message, remboursement ou rejet." chip="SANDBOX" nav={adminNav} user={u}>
      {m && <Notice>{m}</Notice>}
      <div className="space-y-space-md">{rows.map((d, i) => (
        <div key={d.id} className="bg-surface-container-low rounded-xl shadow-md p-space-md space-y-space-sm">
          <div className="flex flex-wrap items-center justify-between gap-space-sm">
            <div className="flex items-center gap-space-sm flex-wrap"><Cell name={d.org} sub={d.category} i={i} /><span className="font-metric-table text-label-md font-bold text-on-surface">{money(d.amount)}</span><Badge s={d.status} /></div>
            <span className="font-metric-table text-body-sm text-outline">{dt(d.created_at)}</span>
          </div>
          {msgs.filter((x) => x.dispute_id === d.id).map((x, k) => <div key={k} className="rounded-lg bg-surface-container p-space-sm font-label-md text-label-md"><div className="font-metric-table text-body-sm text-outline mb-0.5">{x.author} · {dt(x.created_at)}</div><div className="text-on-surface">{x.body}</div></div>)}
          {["open", "under_review"].includes(d.status) && (
            <form action={staffDispute.bind(null, d.id)} className="grid gap-space-sm md:grid-cols-5"><input name="body" className="input md:col-span-2" placeholder="Note publique (optionnel)" />
              <select name="outcome" className="input"><option value="message">Message seulement</option><option value="full_refund">Remboursement total</option><option value="partial_refund">Remboursement partiel</option><option value="reject">Rejeter</option></select>
              <input name="amount" type="number" step="0.01" className="input" placeholder="Montant partiel (DZD)" /><button className="btn">Valider</button></form>)}
        </div>))}
        {!rows.length && <p className="font-label-md text-label-md text-outline">Aucun litige.</p>}
      </div>
    </Shell>);
}
