import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { Shell } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { slaPolicies, DEPARTMENTS } from "@/lib/support";
import { cannedSave, cannedToggle, slaSave } from "../../../support-actions";
export default async function SupportSettings({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("staff", "support:manage"); const { m } = await searchParams; const pol = await slaPolicies();
  const cans = await q<{ id: string; title: string; body: string; department: string | null; active: boolean }>("select id,title,body,department,active from canned_responses order by title");
  return (
    <Shell title="Support — réponses types & SLA" nav={adminNav} user={u}>
      {m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{m}</p>}
      <section className="card mb-6 space-y-2 text-sm"><h2 className="font-medium">Politiques SLA (minutes, horloge calendaire ; en pause pendant l’attente du demandeur)</h2>
        {(["urgent", "high", "normal", "low"] as const).map((p) => <form key={p} action={slaSave} className="flex flex-wrap items-center gap-2"><input type="hidden" name="priority" value={p} /><b className="w-16">{p}</b><label className="text-xs">1ʳᵉ réponse <input className="input !w-24" name="first" type="number" defaultValue={pol[p][0]} min={5} /></label><label className="text-xs">résolution <input className="input !w-28" name="res" type="number" defaultValue={pol[p][1]} /></label><button className="btn-ghost">Enregistrer</button></form>)}</section>
      <section className="card space-y-3 text-sm"><h2 className="font-medium">Réponses types</h2>
        <form action={cannedSave} className="grid gap-2 md:grid-cols-4"><input name="title" className="input" placeholder="Titre" required minLength={3} /><select name="dept" className="input"><option value="">Tous départements</option>{DEPARTMENTS.map((d) => <option key={d}>{d}</option>)}</select><textarea name="body" className="input md:col-span-4" rows={3} placeholder="Texte (en français, sans données personnelles)" required minLength={5} maxLength={3000} /><button className="btn md:col-span-4 md:w-fit">Ajouter</button></form>
        {cans.map((c) => <div key={c.id} className={`border-t pt-2 ${c.active ? "" : "opacity-50"}`}><div className="flex items-center gap-2"><b>{c.title}</b><span className="text-xs text-zinc-500">{c.department ?? "tous"}</span><form className="ml-auto" action={cannedToggle.bind(null, c.id)}><button className="text-xs text-brand-600 underline">{c.active ? "Désactiver" : "Activer"}</button></form></div><div className="whitespace-pre-wrap text-zinc-600">{c.body}</div></div>)}</section>
    </Shell>);
}
