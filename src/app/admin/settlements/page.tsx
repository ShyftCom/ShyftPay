import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { money, dt } from "@/lib/format";
import { Shell, Badge } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { Panel, RefTable, Cell, Notice, TD, TDM, TR } from "@/components/ref";
import { settleConfirm } from "../../actions";
export default async function Settlements({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("staff", "admin:access");
  const { m } = await searchParams;
  const rows = await q<{ id: string; org: string; amount_minor: string; status: string; created_at: string }>("select s.id,g.name org,s.amount_minor,s.status,s.created_at from settlements s join organizations g on g.id=s.org_id order by s.created_at desc");
  return (
    <Shell title="Règlements" sub="Confirmation partenaire (sandbox) — la confirmation requiert un second approbateur." chip="SANDBOX" nav={adminNav} user={u}>
      {m && <Notice>{m}</Notice>}
      <Panel flush>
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
