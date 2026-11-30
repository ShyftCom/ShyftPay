import Link from "next/link";
import { inviteInfo } from "@/lib/team";
import { acceptAction } from "../../team-actions";
import { LangSwitch } from "@/components/ui";
export const dynamic = "force-dynamic";
export default async function Invite({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ e?: string }> }) {
  const { token } = await params; const { e } = await searchParams; const inv = await inviteInfo(token);
  return (<div className="mx-auto mt-24 max-w-sm"><div className="mb-3 flex justify-end"><LangSwitch /></div>
    {!inv ? <div className="card space-y-3 text-sm"><h1 className="text-lg font-semibold">Invitation invalide ou expirée</h1><p>Demandez une nouvelle invitation à l’administrateur de votre entreprise.</p><Link className="text-brand-600" href="/login">Connexion</Link></div> :
      <form action={acceptAction} className="card space-y-4"><input type="hidden" name="token" value={token} />
        <h1 className="text-lg font-semibold">Rejoindre {inv.business}</h1><p className="text-sm text-zinc-600">Vous avez été invité avec le rôle <b>{inv.role}</b>. Compte : <b>{inv.email}</b></p>
        {e && <p role="alert" className="rounded bg-rose-50 p-2 text-sm text-rose-700">{e}</p>}
        <div><label className="label" htmlFor="n">Nom</label><input id="n" className="input" name="name" required minLength={2} maxLength={100} autoComplete="name" /></div>
        <div><label className="label" htmlFor="p">Mot de passe (10 caractères min.)</label><input id="p" className="input" name="password" type="password" required minLength={10} autoComplete="new-password" /></div>
        <button className="btn w-full">Créer mon accès</button></form>}</div>);
}
