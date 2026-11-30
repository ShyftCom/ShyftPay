import Link from "next/link";
import { register } from "../actions";
import { getT } from "@/lib/i18n";
import AuthShell from "@/components/AuthShell";
export default async function Register({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const { e } = await searchParams; const { t } = await getT();
  return (
    <AuthShell title={t("auth.signup")} error={e} footer={<>{t("reg.have")} <Link href="/login">{t("c.signin")}</Link></>}>
      <form action={register} className="space-y-4">
        <div><label className="label" htmlFor="name">{t("reg.name")}</label><input id="name" className="input" name="name" required autoComplete="name" /></div>
        <div><label className="label" htmlFor="business">{t("reg.business")}</label><input id="business" className="input" name="business" required autoComplete="organization" /></div>
        <div><label className="label" htmlFor="email">{t("c.email")}</label><input id="email" className="input" name="email" type="email" required autoComplete="email" /></div>
        <div><label className="label" htmlFor="password">{t("reg.pw")}</label><input id="password" className="input" name="password" type="password" minLength={10} required autoComplete="new-password" /></div>
        <button className="btn w-full">{t("reg.create")}</button>
      </form>
    </AuthShell>);
}
