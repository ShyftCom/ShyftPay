import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { money, dt } from "@/lib/format";
import { Shell, Badge } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { staffDispute } from "../../actions";
export default async function Disputes({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("staff", "disputes:resolve");
  const { m } = await searchParams;
  const rows = await q<{ id: string; category: string; status: string; org: string; amount: string; refunded: string; created_at: string }>(
    `select d.id,d.category,d.status,g.name org,p.amount_minor amount,p.refunded_minor refunded,d.created_at from disputes d join orders o on o.id=d.order_id join payments p on p.id=o.payment_id join organizations g on g.id=o.org_id order by (d.status in ('open','under_review')) desc, d.created_at desc`);
  const msgs = await q<{ dispute_id: string; author: string; body: string; created_at: string }>("select dispute_id,author,body,created_at from dispute_messages order by created_at");
  return (
    <Shell title="Litiges" nav={adminNav} user={u}>
      {m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{m}</p>}
      <div className="space-y-4">{rows.map((d) => (
        <div key={d.id} className="card space-y-2 text-sm"><div className="flex items-center gap-2"><b>{d.org}</b> · {d.category} · {money(d.amount)} <Badge s={d.status} /><span className="ml-auto text-zinc-500">{dt(d.created_at)}</span></div>
          {msgs.filter((x) => x.dispute_id === d.id).map((x, i) => <div key={i} className="rounded bg-zinc-50 p-2"><b>{x.author}</b> · {dt(x.created_at)}<div>{x.body}</div></div>)}
          {["open", "under_review"].includes(d.status) && (
            <form action={staffDispute.bind(null, d.id)} className="grid gap-2 md:grid-cols-5"><input name="body" className="input md:col-span-2" placeholder="Note publique (optionnel)" />
              <select name="outcome" className="input"><option value="message">Message seulement</option><option value="full_refund">Remboursement total</option><option value="partial_refund">Remboursement partiel</option><option value="reject">Rejeter</option></select>
              <input name="amount" type="number" step="0.01" className="input" placeholder="Montant partiel (DZD)" /><button className="btn">Valider</button></form>)}</div>))}
        {!rows.length && <p className="text-zinc-500">Aucun litige.</p>}</div>
    </Shell>);
}
