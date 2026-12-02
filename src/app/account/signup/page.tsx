import Link from "next/link";
import { customerSignup } from "../../customer-actions";
import { LangSwitch } from "@/components/ui";
export default async function Signup({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const { e } = await searchParams;
  return (<div className="mx-auto mt-20 max-w-sm px-4"><div className="mb-3 flex justify-end"><LangSwitch /></div>
    <form action={customerSignup} className="card space-y-4"><h1 className="text-lg font-semibold">Créer mon compte client</h1><p className="text-xs text-zinc-500">Pour enregistrer vos cartes (marque et 4 derniers chiffres uniquement) et retrouver vos commandes.</p>
      {e && <p role="alert" className="rounded bg-rose-50 p-2 text-sm text-rose-700">{e}</p>}
      <div><label className="label" htmlFor="n">Nom</label><input id="n" className="input" name="name" required minLength={2} maxLength={100} autoComplete="name" /></div>
      <div><label className="label" htmlFor="e">Email</label><input id="e" className="input" name="email" type="email" required autoComplete="email" /></div>
      <div><label className="label" htmlFor="p">Mot de passe (10 caractères min.)</label><input id="p" className="input" name="password" type="password" required minLength={10} autoComplete="new-password" /></div>
      <button className="btn w-full">Créer mon compte</button><p className="text-center text-xs text-zinc-500">Déjà un compte ? <Link className="text-brand-600" href="/login">Connexion</Link></p></form></div>);
}
