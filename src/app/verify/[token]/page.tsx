import Link from "next/link";
import { tokenValid } from "@/lib/authmail";
import { doVerify } from "../../mail-actions";
import { getT } from "@/lib/i18n";
import { getUser } from "@/lib/auth";
import { homeFor } from "@/lib/redirect";
/** The link only shows a button: mail scanners that prefetch URLs cannot consume the single-use token. */
export default async function Verify({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ done?: string; bad?: string }> }) {
  const { token } = await params; const { done, bad } = await searchParams; const { t } = await getT();
  const me = await getUser(); const home = homeFor(me?.kind); // customers go to /account, merchants to /dashboard, staff to /admin, signed-out visitors to /login
  const ok = /^[0-9a-f]{64}$/.test(token) && (await tokenValid(token, "verify"));
  return (
    <div className="mx-auto mt-24 max-w-sm"><div className="card space-y-4"><h1 className="text-lg font-semibold">{t("ev.title")}</h1>
      {done ? <p className="rounded bg-emerald-50 p-3 text-sm text-emerald-800">{t("ev.done")}</p> : bad || !ok ? <p className="rounded bg-rose-50 p-3 text-sm text-rose-700">{t("rs.invalid")}</p> : <form action={doVerify.bind(null, token)}><button className="btn w-full">{t("ev.confirm")}</button></form>}
      <Link className="text-sm text-brand-600" href={home}>{me ? t("nav.overview") : t("c.signin")}</Link></div></div>);
}
