import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { Shell } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { Panel, Notice } from "@/components/ref";
import { postIncident, updateIncident } from "@/lib/site-actions";
export default async function AdminStatus({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("staff", "site:manage"); const { m } = await searchParams;
  const rows = await q<{ id: string; title: string; severity: string; status: string; started_at: string }>("select id,title,severity,status,started_at from status_incidents order by started_at desc limit 30");
  return (<Shell title="Status page" sub="Incidents publics : ouvrir, mettre à jour, résoudre." nav={adminNav} user={u}><div className="space-y-space-md">
    {m && <Notice tone="error">{m}</Notice>}
    <Panel title="Nouvel incident"><form action={postIncident} className="grid gap-space-sm md:grid-cols-4"><input className="input md:col-span-2" name="title" placeholder="Titre" required minLength={3} maxLength={140} /><select className="input" name="severity"><option value="info">info</option><option value="minor">minor</option><option value="major">major</option></select><button className="btn">Ouvrir un incident</button><textarea className="input md:col-span-4" name="body" rows={2} placeholder="Description publique (pas de données sensibles)" maxLength={2000} /></form></Panel>
    {rows.map((r) => <form key={r.id} action={updateIncident} className="bg-surface-container-low rounded-xl shadow-md p-space-md flex flex-wrap items-center gap-space-sm"><input type="hidden" name="id" value={r.id} /><b className="me-auto font-headline-sm text-headline-sm text-on-surface">{r.title}</b><span className="font-metric-table text-body-sm text-outline">{r.severity} · {r.status}</span><select className="input !w-auto" name="status" defaultValue={r.status}>{["investigating", "identified", "monitoring", "resolved"].map((s) => <option key={s}>{s}</option>)}</select><input className="input !w-64" name="body" placeholder="Mise à jour publique" required minLength={3} /><button className="btn-ghost">Publier</button></form>)}
  </div></Shell>);
}
