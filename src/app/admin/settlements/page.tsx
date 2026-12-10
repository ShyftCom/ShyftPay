import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { money, dt } from "@/lib/format";
import { Shell, Badge } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { Panel, RefTable, Cell, Notice, TD, TDM, TR, KpiStrip } from "@/components/ref";
import { settleConfirm } from "../../actions";
export default async function Settlements({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("staff", "admin:access");
  const { m } = await searchParams;
  const rows = await q<{ id: string; org: string; amount_minor: string; status: string; created_at: string }>("select s.id,g.name org,s.amount_minor,s.status,s.created_at from settlements s join organizations g on g.id=s.org_id order by s.created_at desc");
  const k = (await q<Record<string, string>>(`select coalesce(sum(amount_minor) filter (where status='requested'),0) req, count(*) filter (where status='requested') nreq,
    coalesce(sum(amount_minor) filter (where status='confirmed' and confirmed_at > now()-interval '30 days'),0) conf, count(*) filter (where status='confirmed' and confirmed_at > now()-interval '30 days') nconf from settlements`))[0];
  const held = (await q<{ a: string; n: string }>(`select coalesce(sum(p.amount_minor - p.refunded_minor),0) a, count(*) n from orders o join payments p on p.id=o.payment_id where not exists(select 1 from settlements s where s.order_id=o.id) and o.status not in ('cancelled','refunded','resolved_refund','returned') and p.amount_minor > p.refunded_minor`))[0];
  return (
    <Shell title="Règlements" sub="Confirmation partenaire (sandbox) — la confirmation requiert un second approbateur." chip="SANDBOX" nav={adminNav} user={u}>
      {m && <Notice>{m}</Notice>}
      <div className="mb-4"><KpiStrip items={[{ label: "Sous protection", value: money(held.a), hint: `${held.n} commandes pas encore réglables` }, { label: "Demandés", value: money(k.req), hint: `${k.nreq} demande(s) à confirmer`, tone: "warn", delta: Number(k.nreq) ? "à confirmer" : undefined }, { label: "Confirmés · 30 j", value: money(k.conf), hint: `${k.nconf} règlement(s)`, tone: "ok" }]} /></div>
      <Panel flush title="Demandes de règlement" sub="La confirmation requiert un second approbateur.">
        <RefTable heads={["Marchand & date", ["Montant net", "right"], ["Statut", "center"], ["Action", "right"]]} count={rows.length} empty="Aucune demande.">
          {rows.map((r, i) => (
            <tr key={r.id} className={TR}>
              <td className={TD}><Cell name={r.org} sub={dt(r.created_at)} i={i} /></td>
              <td className={`${TD} text-right font-metric-table text-label-md font-bold text-on-surface whitespace-nowrap`}>{money(r.amount_minor)}</td>
              <td className={`${TD} text-center`}><Badge s={r.status} /></td>
              <td className={`${TD} text-right`}>{r.status === "requested" && can(u.role, "settlements:confirm") && <form action={settleConfirm.bind(null, r.id)}><button className="btn-ghost !min-h-8 !h-8 !py-0 text-xs">Confirmer</button></form>}</td>
            </tr>))}
        </RefTable>
      </Panel>
    </Shell>);
}
