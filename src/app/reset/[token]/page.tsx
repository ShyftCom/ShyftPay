import Link from "next/link";
import { tokenValid } from "@/lib/authmail";
import { doReset } from "../../mail-actions";
import { getT } from "@/lib/i18n";
export default async function Reset({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ e?: string }> }) {
  const { token } = await params; const { e } = await searchParams; const { t } = await getT();
  const ok = /^[0-9a-f]{64}$/.test(token) && (await tokenValid(token, "reset"));
  return (
    <div className="mx-auto mt-24 max-w-sm"><div className="card space-y-4"><h1 className="text-lg font-semibold">{t("rs.title")}</h1>
      {!ok ? <><p className="rounded bg-rose-50 p-3 text-sm text-rose-700">{t("rs.invalid")}</p><Link className="text-sm text-brand-600" href="/forgot">{t("fp.title")}</Link></> : (
        <form action={doReset.bind(null, token)} className="space-y-4">{e && <p className="rounded bg-rose-50 p-2 text-sm text-rose-700">{e}</p>}
          <div><label className="label">{t("rs.pw")}</label><input className="input" name="password" type="password" minLength={10} required autoComplete="new-password" /></div><button className="btn w-full">{t("rs.save")}</button></form>)}</div></div>);
}
