import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { dt } from "@/lib/format";
import { Shell, Badge } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { Panel, RefTable, Cell, LinkBtn, Pills, TD, TDM, TR, KpiStrip } from "@/components/ref";
import { expiringDocs } from "@/lib/kyb";
const FILTERS = ["", "submitted", "under_review", "info_required", "verified", "rejected", "restricted", "draft"];
export default async function KybQueue({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const u = await requireUser("staff", "kyb:review"); const { s } = await searchParams;
  const rows = await q<{ id: string; org: string; status: string; submitted_at: string | null; updated_at: string; reviewer: string | null }>(
    "select c.id,o.name org,c.status,c.submitted_at,c.updated_at,(select name from users where id=c.assigned_to) reviewer from kyb_cases c join organizations o on o.id=c.org_id where ($1::text is null or c.status=$1) order by (c.status='submitted') desc, c.updated_at desc", [s || null]);
  const exp = await expiringDocs(30);
  const ks = (await q<Record<string, string>>("select count(*) filter (where status='submitted') sub, count(*) filter (where status='under_review') rev, count(*) filter (where status='info_required') info, count(*) filter (where status='verified') ok, min(submitted_at) filter (where status in ('submitted','under_review')) oldest from kyb_cases"))[0];
  return (
    <Shell title="Dossiers KYB" sub="File de vérification des entreprises (sandbox)." chip="SANDBOX" nav={adminNav} user={u}>
      <div className="mb-4"><KpiStrip items={[{ label: "Soumis", value: ks.sub, hint: ks.oldest ? `Plus ancien : ${dt(ks.oldest)}` : "Aucun en attente", tone: "warn", delta: Number(ks.sub) ? "à revoir" : undefined }, { label: "En revue", value: ks.rev }, { label: "Infos demandées", value: ks.info }, { label: "Vérifiés", value: ks.ok, tone: "ok" }]} /></div>
      <Panel title="File de revue" sub={`${rows.length} dossier(s)`} flush actions={<Pills items={FILTERS.map((x) => ({ href: x ? `/admin/kyb?s=${x}` : "/admin/kyb", label: x ? x.replaceAll("_", " ") : "tous", active: (s ?? "") === x }))} />}>
        <RefTable heads={["Entreprise", "Statut", "Soumis", "Vérificateur", ["", "right"]]} count={rows.length} empty="Aucun dossier.">
          {rows.map((r, i) => (
            <tr key={r.id} className={TR}>
              <td className={TD}><Cell name={r.org} sub={`kyb_${r.id.replaceAll("-", "").slice(0, 12)}`} i={i} /></td>
              <td className={TD}><Badge s={r.status} /></td>
              <td className={TDM}>{r.submitted_at ? dt(r.submitted_at) : "—"}</td>
              <td className={TDM}>{r.reviewer ?? "—"}</td>
              <td className={`${TD} text-right`}><LinkBtn href={`/admin/kyb/${r.id}`}>Ouvrir</LinkBtn></td>
            </tr>))}
        </RefTable>
      </Panel>
      {exp.length > 0 && (
        <Panel className="mt-space-lg" title="Documents à renouveler" sub="Expirés ou expirant sous 30 jours">
          <div className="divide-y divide-surface-container">{exp.map((e, i) => { const late = new Date(e.expires_on) < new Date(); return <div key={i} className="flex justify-between gap-space-sm py-2.5 font-label-md text-label-md"><span className="text-on-surface">{e.org} · <span className="font-metric-table text-body-sm text-outline">{e.field_key}</span></span><span className={`font-metric-table text-body-sm ${late ? "text-error" : "text-warning"}`}>{String(e.expires_on).slice(0, 10)}</span></div>; })}</div>
        </Panel>)}
    </Shell>);
}
