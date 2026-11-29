import { redirect } from "next/navigation";
import { getPending } from "@/lib/auth";
import { verifyLoginMfa } from "../../actions";
import { getT } from "@/lib/i18n";
export default async function Mfa({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const u = await getPending(); if (!u) redirect("/login");
  const { e } = await searchParams; const { t } = await getT();
  return (
    <div className="mx-auto mt-24 max-w-sm"><form action={verifyLoginMfa} className="card space-y-4">
      <h1 className="text-lg font-semibold">{t("login.mfa_title")}</h1><p className="text-sm text-zinc-600">{t("login.mfa_hint")}</p>
      {e && <p className="rounded bg-rose-50 p-2 text-sm text-rose-700">{t("err.mfa")}</p>}
      <div><label className="label">{t("login.code")}</label><input className="input tracking-widest" name="code" required autoFocus autoComplete="one-time-code" inputMode="text" maxLength={16} /></div>
      <button className="btn w-full">{t("login.verify")}</button></form></div>);
}
