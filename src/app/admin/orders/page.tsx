import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { dt } from "@/lib/format";
import { Shell, Badge } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { SHIP_STATUSES } from "@/lib/protection";
import { simulateCarrier, accelerate } from "../../actions";
export default async function AdminOrders({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("staff", "sandbox:tools");
  const { m } = await searchParams;
  const rows = await q<{ id: string; org: string; description: string | null; status: string; ends: string | null; token: string; sid: string | null; carrier: string | null; sstatus: string | null }>(
    `select o.id,g.name org,p.description,o.status,o.protection_ends_at ends,o.access_token token,s.id sid,s.carrier,s.status sstatus from orders o join payments p on p.id=o.payment_id join organizations g on g.id=o.org_id left join shipments s on s.order_id=o.id order by o.created_at desc limit 100`);
  return (
    <Shell title="Commandes — simulateur transporteur (sandbox)" nav={adminNav} user={u}>
      {m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{m}</p>}
      <div className="space-y-3">{rows.map((r) => (
        <div key={r.id + (r.sid ?? "")} className="card text-sm"><div className="flex flex-wrap items-center gap-2"><b>{r.org}</b> · {r.description ?? r.id.slice(0, 8)} · <Badge s={r.status} />{r.ends && <span className="text-zinc-500">protection → {dt(r.ends)}</span>}<a className="ml-auto text-brand-600" href={`/track/${r.token}`} target="_blank">Page client ↗</a></div>
          {r.sid ? <div className="mt-2 flex flex-wrap gap-1"><span className="mr-2 text-zinc-500">{r.carrier} · <Badge s={r.sstatus ?? "unknown"} /></span>
            {SHIP_STATUSES.filter((s) => ["picked_up", "in_transit", "out_for_delivery", "delivered", "failed_delivery", "returned", "lost"].includes(s)).map((s) => <form key={s} action={simulateCarrier.bind(null, r.sid!, r.id, s)}><button className="btn-ghost !px-2 !py-1 text-xs">{s}</button></form>)}</div> : <div className="mt-1 text-zinc-500">Pas encore expédiée.</div>}
          {r.status === "delivered" && <form action={accelerate.bind(null, r.id)} className="mt-2"><button className="btn-ghost !py-1 text-xs">⏩ Écouler la période de protection (sandbox)</button></form>}</div>))}</div>
    </Shell>);
}
