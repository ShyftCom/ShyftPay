import Link from "next/link";
import { login } from "../actions";
import { getT } from "@/lib/i18n";
import { LangSwitch } from "@/components/ui";
export default async function Login({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const { e } = await searchParams; const { t } = await getT();
  return (
    <div className="mx-auto mt-24 max-w-sm"><div className="mb-3 flex justify-end"><LangSwitch /></div><form action={login} className="card space-y-4">
      <h1 className="text-lg font-semibold">{t("login.title")}</h1>
      {e && <p className="rounded bg-rose-50 p-2 text-sm text-rose-700">{e}</p>}
      <div><label className="label">{t("c.email")}</label><input className="input" name="email" type="email" required autoComplete="username" /></div>
      <div><label className="label">{t("c.password")}</label><input className="input" name="password" type="password" required autoComplete="current-password" /></div>
      <button className="btn w-full">{t("c.signin")}</button>
      <p className="text-center text-xs"><Link className="text-brand-600" href="/forgot">{t("login.forgot")}</Link></p>
      <p className="text-center text-xs text-zinc-500">{t("login.noaccount")} <Link className="text-brand-600" href="/register">{t("login.registerlink")}</Link></p>
    </form></div>);
}
