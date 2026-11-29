import Link from "next/link";
import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { dt } from "@/lib/format";
import { Shell, Badge } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { expiringDocs } from "@/lib/kyb";
export default async function KybQueue({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const u = await requireUser("staff", "kyb:review"); const { s } = await searchParams;
  const rows = await q<{ id: string; org: string; status: string; submitted_at: string | null; updated_at: string; reviewer: string | null }>(
    "select c.id,o.name org,c.status,c.submitted_at,c.updated_at,(select name from users where id=c.assigned_to) reviewer from kyb_cases c join organizations o on o.id=c.org_id where ($1::text is null or c.status=$1) order by (c.status='submitted') desc, c.updated_at desc", [s || null]);
  const exp = await expiringDocs(30);
  return (
    <Shell title="Dossiers KYB" nav={adminNav} user={u}>
      <div className="mb-4 flex flex-wrap gap-2 text-xs">{["", "submitted", "under_review", "info_required", "verified", "rejected", "restricted", "draft"].map((x) => <Link key={x} href={x ? `/admin/kyb?s=${x}` : "/admin/kyb"} className={`rounded border px-2 py-1 ${(s ?? "") === x ? "bg-brand-600 text-white" : "bg-white"}`}>{x || "tous"}</Link>)}</div>
      <div className="card overflow-x-auto p-0"><table className="w-full text-sm"><thead className="bg-zinc-50 text-left text-xs text-zinc-500"><tr><th className="p-3">Entreprise</th><th>Statut</th><th>Soumis</th><th>Vérificateur</th><th></th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id} className="border-t"><td className="p-3">{r.org}</td><td><Badge s={r.status} /></td><td>{r.submitted_at ? dt(r.submitted_at) : "—"}</td><td>{r.reviewer ?? "—"}</td><td className="p-3"><Link className="text-brand-600" href={`/admin/kyb/${r.id}`}>Ouvrir</Link></td></tr>)}</tbody></table>
        {!rows.length && <p className="p-6 text-sm text-zinc-500">Aucun dossier.</p>}</div>
      {exp.length > 0 && <div className="card mt-4 text-sm"><h2 className="mb-2 font-medium">Documents expirés ou expirant sous 30 jours</h2>{exp.map((e, i) => <div key={i} className="flex justify-between border-t py-1"><span>{e.org} · {e.field_key}</span><span className={new Date(e.expires_on) < new Date() ? "text-rose-700" : "text-amber-700"}>{String(e.expires_on).slice(0, 10)}</span></div>)}</div>}
    </Shell>);
}
