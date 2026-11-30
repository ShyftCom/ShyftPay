import Link from "next/link";
import { login } from "../actions";
import { getT } from "@/lib/i18n";
import AuthShell from "@/components/AuthShell";
import { PasskeyLogin } from "@/components/PasskeyButtons";
export default async function Login({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const { e } = await searchParams; const { t } = await getT();
  return (
    <AuthShell title={t("auth.signin")} error={e} footer={<>{t("auth.newhere")} <Link href="/register">{t("auth.create")}</Link></>}>
      <form action={login} className="space-y-4">
        <div><label className="label" htmlFor="email">{t("c.email")}</label><input id="email" className="input" name="email" type="email" required autoComplete="username" /></div>
        <div><div className="flex items-center justify-between"><label className="label" htmlFor="password">{t("c.password")}</label><Link className="auth-link text-sm" href="/forgot">{t("auth.forgot")}</Link></div><input id="password" className="input" name="password" type="password" required autoComplete="current-password" /></div>
        <button className="btn w-full">{t("auth.continue")}</button>
      </form>
      <div className="mt-3"><PasskeyLogin l={{ login: t("pk.login"), add: t("pk.add"), unsupported: t("pk.unsupported"), failed: t("pk.failed"), stepup: t("pk.stepup"), defaultName: "" }} /></div>
    </AuthShell>);
}
