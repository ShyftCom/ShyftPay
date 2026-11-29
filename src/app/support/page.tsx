import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { q } from "@/lib/db";
import { getT } from "@/lib/i18n";
import { Sandbox, LangSwitch } from "@/components/ui";
import { CATEGORIES } from "@/lib/support";
/** Public support form for buyers (no account). The ticket link is emailed, so only the mailbox owner can follow the thread. */
export default async function PublicSupport({ searchParams }: { searchParams: Promise<{ order?: string; m?: string }> }) {
  const { order, m } = await searchParams; const { t } = await getT();
  const ord = order && /^[0-9a-f]{64}$/.test(order) ? (await q<{ org: string; description: string | null }>("select g.name org, p.description from orders o join payments p on p.id=o.payment_id join organizations g on g.id=o.org_id where o.access_token=$1", [order]))[0] : null;
  return (
    <div className="mx-auto mt-10 max-w-lg space-y-4 px-4 pb-10 text-sm">
      <div className="flex items-center justify-between"><span className="flex items-center gap-2 font-semibold text-brand-700"><ShieldCheck size={18} /> ShyftPay · Support</span><span className="flex items-center gap-2"><LangSwitch /><Sandbox /></span></div>
      {m && <p className="rounded bg-rose-50 p-3 text-rose-700">{m}</p>}
      {ord && <p className="rounded bg-brand-50 p-3">Concernant votre commande chez <b>{ord.org}</b>{ord.description ? ` : ${ord.description}` : ""}</p>}
      <form method="post" action="/api/support/ticket" encType="multipart/form-data" className="card space-y-3">
        {order && <input type="hidden" name="order" value={order} />}<input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
        <div className="grid grid-cols-2 gap-3"><div><label className="label">Votre nom</label><input className="input" name="name" required maxLength={100} /></div><div><label className="label">{t("c.email")}</label><input className="input" name="email" type="email" required autoComplete="email" /></div></div>
        <div><label className="label">Catégorie</label><select className="input" name="category">{Object.entries(CATEGORIES).filter(([k]) => ["general", "payments", "refunds", "disputes", "account", "security"].includes(k)).map(([k, c]) => <option key={k} value={k}>{c.label}</option>)}</select></div>
        <div><label className="label">Objet</label><input className="input" name="subject" required minLength={5} maxLength={140} /></div><div><label className="label">Message</label><textarea className="input" name="body" rows={6} required minLength={10} maxLength={8000} /></div>
        <div><input type="file" name="files" multiple accept=".pdf,.png,.jpg,.jpeg" className="text-xs" /><p className="mt-1 text-xs text-zinc-500">PDF, PNG ou JPEG — 5 fichiers de 5 Mo max.</p></div><button className="btn w-full">Envoyer</button>
        <p className="text-xs text-zinc-500">Vous recevrez un email avec un lien personnel de suivi. Ne partagez jamais de mot de passe ni de numéro de carte complet. <Link className="text-brand-600" href="/">Accueil</Link></p></form>
    </div>);
}
