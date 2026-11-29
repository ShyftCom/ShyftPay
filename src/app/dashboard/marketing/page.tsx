import Link from "next/link";
import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { dt } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { Shell, Badge } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { MAX_IMPORT } from "@/lib/marketing";
import { importContacts, newList, newCampaign } from "../../mail-actions";
export default async function Marketing({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("merchant", "payments:read"); const { t, lang } = await getT(); const { m } = await searchParams; const manage = can(u.role, "marketing:manage");
  const lists = await q<{ id: string; name: string; n: string }>("select l.id,l.name,(select count(*) from list_members where list_id=l.id) n from contact_lists l where l.org_id=$1 order by l.name", [u.org_id]);
  const stats = (await q<{ s: string; u: string }>("select count(*) filter (where status='subscribed') s, count(*) filter (where status='unsubscribed') u from contacts where org_id=$1", [u.org_id]))[0];
  const camps = await q<{ id: string; name: string; subject: string; status: string; recipients: number; created_at: string }>("select id,name,subject,status,recipients,created_at from campaigns where org_id=$1 order by created_at desc limit 30", [u.org_id]);
  return (
    <Shell title={t("nav.marketing")} nav={merchantNav} user={u}>
      {m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{m}</p>}
      <p className="mb-4 rounded bg-amber-50 p-3 text-sm text-amber-800">Envoi uniquement aux contacts <b>consentants</b>. Chaque email contient un lien de désabonnement et l’adresse postale de l’expéditeur ; les adresses en rebond dur ou plainte sont exclues automatiquement. Environnement sandbox : voir <a className="underline" href="/dev/mail">/dev/mail</a>.</p>
      <div className="mb-4 grid gap-4 md:grid-cols-3"><div className="card"><div className="text-xs text-zinc-500">Abonnés</div><div className="text-2xl font-semibold tabular-nums">{stats.s}</div></div><div className="card"><div className="text-xs text-zinc-500">Désabonnés</div><div className="text-2xl font-semibold tabular-nums">{stats.u}</div></div><div className="card"><div className="text-xs text-zinc-500">Listes</div><div className="text-2xl font-semibold tabular-nums">{lists.length}</div></div></div>
      {manage && <div className="grid gap-4 lg:grid-cols-2">
        <form action={importContacts} className="card space-y-2 text-sm"><h2 className="font-medium">Importer des contacts</h2><textarea name="emails" className="input font-mono text-xs" rows={5} placeholder={"email@exemple.dz, Prénom Nom\n(max " + MAX_IMPORT + " lignes)"} required />
          <select name="list" className="input"><option value="">— Sans liste —</option>{lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
          <label className="flex items-start gap-2 text-xs"><input type="checkbox" name="attest" required className="mt-0.5" /> J’atteste que ces personnes ont donné leur consentement explicite pour recevoir mes communications marketing (preuve conservée).</label><button className="btn">Importer</button></form>
        <form action={newList} className="card space-y-2 text-sm"><h2 className="font-medium">Nouvelle liste</h2><input name="name" className="input" required minLength={2} maxLength={80} /><button className="btn-ghost">Créer</button>{lists.map((l) => <div key={l.id} className="flex justify-between border-t pt-1"><span>{l.name}</span><span className="text-zinc-500">{l.n} contact(s)</span></div>)}</form>
        <form action={newCampaign} className="card space-y-2 text-sm lg:col-span-2"><h2 className="font-medium">Nouvelle campagne</h2>
          <div className="grid gap-2 md:grid-cols-3"><input name="name" className="input" placeholder="Nom interne" required minLength={2} /><input name="subject" className="input md:col-span-2" placeholder="Objet" required minLength={3} maxLength={150} /></div>
          <textarea name="body" className="input" rows={6} placeholder={"Bonjour {{name}},\n\nVotre message… (texte brut, pas de HTML ; les liens http(s) deviennent cliquables)"} required minLength={10} maxLength={10000} />
          <div className="grid gap-2 md:grid-cols-3"><select name="list" className="input"><option value="">Tous les abonnés</option>{lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select><input name="address" className="input" placeholder="Adresse postale de l’expéditeur (obligatoire)" required minLength={8} /><input name="reply" type="email" className="input" placeholder="Répondre à (optionnel)" /></div><button className="btn">Créer le brouillon</button></form></div>}
      <div className="card mt-4 overflow-x-auto p-0"><table className="w-full text-sm"><thead className="bg-zinc-50 text-left text-xs text-zinc-500"><tr><th className="p-3">Campagne</th><th>Objet</th><th>Statut</th><th>Destinataires</th><th>Créée</th><th></th></tr></thead><tbody>{camps.map((c) => <tr key={c.id} className="border-t"><td className="p-3">{c.name}</td><td>{c.subject}</td><td><Badge s={c.status === "sent" ? "succeeded" : c.status === "draft" ? "draft" : "pending"} /></td><td className="tabular-nums">{c.recipients}</td><td>{dt(c.created_at, lang)}</td><td className="p-3"><Link className="text-brand-600" href={`/dashboard/marketing/${c.id}`}>{t("c.details")}</Link></td></tr>)}</tbody></table>{!camps.length && <p className="p-6 text-sm text-zinc-500">Aucune campagne.</p>}</div>
    </Shell>);
}
