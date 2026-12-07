import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { Shell } from "@/components/ui";
import { Panel, Notice } from "@/components/ref";
import { merchantNav } from "@/lib/nav";
import { listOrigins, MAX_ORIGINS } from "@/lib/embed";
import { addOriginAction, removeOriginAction } from "./actions";
export default async function EmbedSettings({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("merchant", "developers:manage"); const { m } = await searchParams; const origins = await listOrigins(u.org_id!);
  return (
    <Shell title="Champs carte intégrés" sub="Sites autorisés à afficher le formulaire de carte ShyftPay dans une iframe (SDK navigateur)." chip="SANDBOX" nav={merchantNav} user={u}>
      {m && <Notice>{m}</Notice>}
      <Notice tone="warn">Sans domaine enregistré, personne ne peut intégrer vos champs carte (seule la page hébergée <code>/pay/…</code> fonctionne). N’ajoutez que des sites que vous contrôlez : un site autorisé peut afficher votre formulaire de paiement.</Notice>
      <Panel title="Domaines autorisés" sub={`${origins.length}/${MAX_ORIGINS} · HTTPS uniquement, sans chemin ni joker`}>
        <div className="divide-y divide-surface-container">
          {origins.map((o) => <div key={o} className="flex items-center justify-between gap-space-sm py-2.5"><span className="font-metric-table text-body-sm text-on-surface">{o}</span><form action={removeOriginAction.bind(null, o)}><button className="font-label-sm text-label-sm text-error hover:underline cursor-pointer">Retirer (MFA)</button></form></div>)}
          {!origins.length && <p className="py-2 font-label-md text-label-md text-outline">Aucun domaine autorisé.</p>}
        </div>
        <form action={addOriginAction} className="mt-space-md flex flex-wrap items-end gap-space-sm"><div className="min-w-64 flex-1"><label className="label" htmlFor="origin">Nouvelle origine</label><input id="origin" name="origin" className="input" placeholder="https://boutique.example.dz" required maxLength={200} inputMode="url" autoComplete="off" /></div><button className="btn">Ajouter (MFA)</button></form>
      </Panel>
      <p className="mt-space-sm font-label-sm text-label-sm text-outline">Voir <Link className="text-primary hover:underline" href="/developers/sdk">la documentation du SDK</Link>.</p>
    </Shell>);
}
