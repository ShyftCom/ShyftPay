import Link from "next/link";
import { register } from "../actions";
import { getT } from "@/lib/i18n";
import { LangSwitch } from "@/components/ui";
export default async function Register({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const { e } = await searchParams; const { t } = await getT();
  return (
    <div className="mx-auto mt-16 max-w-sm"><div className="mb-3 flex justify-end"><LangSwitch /></div><form action={register} className="card space-y-4">
      <h1 className="text-lg font-semibold">{t("reg.title")}</h1>
      {e && <p className="rounded bg-rose-50 p-2 text-sm text-rose-700">{e}</p>}
      <div><label className="label">{t("reg.name")}</label><input className="input" name="name" required /></div>
      <div><label className="label">{t("reg.business")}</label><input className="input" name="business" required /></div>
      <div><label className="label">{t("c.email")}</label><input className="input" name="email" type="email" required /></div>
      <div><label className="label">{t("reg.pw")}</label><input className="input" name="password" type="password" minLength={10} required autoComplete="new-password" /></div>
      <button className="btn w-full">{t("reg.create")}</button>
      <p className="text-center text-xs text-zinc-500">{t("reg.have")} <Link className="text-brand-600" href="/login">{t("c.signin")}</Link></p>
    </form></div>);
}
