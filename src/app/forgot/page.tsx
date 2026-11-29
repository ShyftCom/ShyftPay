import Link from "next/link";
import { forgot } from "../mail-actions";
import { getT } from "@/lib/i18n";
import { LangSwitch } from "@/components/ui";
export default async function Forgot({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const { sent } = await searchParams; const { t } = await getT();
  return (
    <div className="mx-auto mt-24 max-w-sm"><div className="mb-3 flex justify-end"><LangSwitch /></div><form action={forgot} className="card space-y-4">
      <h1 className="text-lg font-semibold">{t("fp.title")}</h1>
      {sent ? <p className="rounded bg-emerald-50 p-3 text-sm text-emerald-800">{t("fp.sent")}</p> : <><p className="text-sm text-zinc-600">{t("fp.hint")}</p>
        <div><label className="label">{t("c.email")}</label><input className="input" name="email" type="email" required autoComplete="username" /></div><button className="btn w-full">{t("fp.send")}</button></>}
      <p className="text-center text-xs"><Link className="text-brand-600" href="/login">{t("c.signin")}</Link></p></form></div>);
}
