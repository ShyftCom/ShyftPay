import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { Shell } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { Panel, Notice } from "@/components/ref";
import { slaPolicies, DEPARTMENTS } from "@/lib/support";
import { cannedSave, cannedToggle, slaSave } from "../../../support-actions";
export default async function SupportSettings({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("staff", "support:manage"); const { m } = await searchParams; const pol = await slaPolicies();
  const cans = await q<{ id: string; title: string; body: string; department: string | null; active: boolean }>("select id,title,body,department,active from canned_responses order by title");
  return (
    <Shell title="Réponses types & SLA" sub="Politiques de délai et modèles de réponse du support." chip="SANDBOX" nav={adminNav} user={u}>
      {m && <Notice>{m}</Notice>}
      <Panel className="mb-space-lg" title="Politiques SLA" sub="Minutes, horloge calendaire ; en pause pendant l’attente du demandeur">
        <div className="space-y-space-sm">{(["urgent", "high", "normal", "low"] as const).map((p) => <form key={p} action={slaSave} className="flex flex-wrap items-center gap-space-sm"><input type="hidden" name="priority" value={p} /><b className="w-16 font-headline-sm text-headline-sm text-on-surface">{p}</b><label className="font-label-sm text-label-sm text-on-surface-variant">1ʳᵉ réponse <input className="input !w-24" name="first" type="number" defaultValue={pol[p][0]} min={5} /></label><label className="font-label-sm text-label-sm text-on-surface-variant">résolution <input className="input !w-28" name="res" type="number" defaultValue={pol[p][1]} /></label><button className="btn-ghost">Enregistrer</button></form>)}</div>
      </Panel>
      <Panel title="Réponses types">
        <form action={cannedSave} className="grid gap-space-sm md:grid-cols-4"><input name="title" className="input" placeholder="Titre" required minLength={3} /><select name="dept" className="input"><option value="">Tous départements</option>{DEPARTMENTS.map((d) => <option key={d}>{d}</option>)}</select><textarea name="body" className="input md:col-span-4" rows={3} placeholder="Texte (en français, sans données personnelles)" required minLength={5} maxLength={3000} /><button className="btn md:col-span-4 md:w-fit">Ajouter</button></form>
        <div className="mt-space-md divide-y divide-surface-container">{cans.map((c) => <div key={c.id} className={`py-space-sm ${c.active ? "" : "opacity-50"}`}><div className="flex items-center gap-space-sm"><b className="font-headline-sm text-headline-sm text-on-surface">{c.title}</b><span className="font-metric-table text-body-sm text-outline">{c.department ?? "tous"}</span><form className="ms-auto" action={cannedToggle.bind(null, c.id)}><button className="font-label-sm text-label-sm text-primary hover:underline cursor-pointer">{c.active ? "Désactiver" : "Activer"}</button></form></div><div className="whitespace-pre-wrap font-label-md text-label-md text-on-surface-variant mt-1">{c.body}</div></div>)}</div>
      </Panel>
    </Shell>);
}
