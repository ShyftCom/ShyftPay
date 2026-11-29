import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { dt } from "@/lib/format";
import { Shell, Badge } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { Cell, Notice, LinkBtn } from "@/components/ref";
import { SHIP_STATUSES } from "@/lib/protection";
import { simulateCarrier, accelerate } from "../../actions";
export default async function AdminOrders({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("staff", "sandbox:tools");
  const { m } = await searchParams;
  const rows = await q<{ id: string; org: string; description: string | null; status: string; ends: string | null; token: string; sid: string | null; carrier: string | null; sstatus: string | null }>(
    `select o.id,g.name org,p.description,o.status,o.protection_ends_at ends,o.access_token token,s.id sid,s.carrier,s.status sstatus from orders o join payments p on p.id=o.payment_id join organizations g on g.id=o.org_id left join shipments s on s.order_id=o.id order by o.created_at desc limit 100`);
  const steps = SHIP_STATUSES.filter((s) => ["picked_up", "in_transit", "out_for_delivery", "delivered", "failed_delivery", "returned", "lost"].includes(s));
  return (
    <Shell title="Commandes" sub="Simulateur transporteur (sandbox) : faites avancer l’expédition et la période de protection." chip="SANDBOX" nav={adminNav} user={u}>
      {m && <Notice>{m}</Notice>}
      <div className="space-y-space-sm">{rows.map((r, i) => (
        <div key={r.id + (r.sid ?? "")} className="bg-surface-container-low rounded-xl shadow-md p-space-md space-y-space-sm">
          <div className="flex flex-wrap items-center gap-space-sm justify-between">
            <div className="flex items-center gap-space-sm flex-wrap"><Cell name={r.org} sub={r.description ?? r.id.slice(0, 8)} i={i} /><Badge s={r.status} />{r.ends && <span className="font-metric-table text-body-sm text-outline">protection → {dt(r.ends)}</span>}</div>
            <LinkBtn href={`/track/${r.token}`} target="_blank">Page client <span className="material-symbols-outlined text-[16px]">open_in_new</span></LinkBtn>
          </div>
          {r.sid ? (
            <div className="flex flex-wrap items-center gap-1.5"><span className="me-2 font-label-sm text-label-sm text-on-surface-variant flex items-center gap-1.5">{r.carrier} <Badge s={r.sstatus ?? "unknown"} /></span>
              {steps.map((s) => <form key={s} action={simulateCarrier.bind(null, r.sid!, r.id, s)}><button className="font-metric-table text-body-sm px-2.5 py-1 rounded bg-surface-container hover:bg-surface-container-high text-on-surface transition-colors cursor-pointer">{s}</button></form>)}</div>
          ) : <div className="font-label-md text-label-md text-outline">Pas encore expédiée.</div>}
          {r.status === "delivered" && <form action={accelerate.bind(null, r.id)}><button className="font-label-sm text-label-sm px-3 py-1.5 rounded bg-surface-container-high hover:bg-surface-container-highest text-primary transition-colors cursor-pointer flex items-center gap-1.5"><span className="material-symbols-outlined text-[16px]">fast_forward</span>Écouler la période de protection (sandbox)</button></form>}
        </div>))}
        {!rows.length && <p className="font-label-md text-label-md text-outline">Aucune commande.</p>}
      </div>
    </Shell>);
}
