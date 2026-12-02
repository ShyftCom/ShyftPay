import Link from "next/link";
import { tokenValid } from "@/lib/authmail";
import { doReset } from "../../mail-actions";
import { getT } from "@/lib/i18n";
import AuthShell from "@/components/AuthShell";
export default async function Reset({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ e?: string }> }) {
  const { token } = await params; const { e } = await searchParams; const { t } = await getT();
  const ok = /^[0-9a-f]{64}$/.test(token) && (await tokenValid(token, "reset"));
  return (
    <AuthShell title={t("rs.title")} social={false} error={!ok ? t("rs.invalid") : e} footer={<Link href={ok ? "/login" : "/forgot"}>{ok ? t("c.signin") : t("fp.title")}</Link>}>
      {ok && <form action={doReset.bind(null, token)} className="space-y-4">
        <div><label className="label" htmlFor="password">{t("rs.pw")}</label><input id="password" className="input" name="password" type="password" minLength={10} required autoComplete="new-password" /></div>
        <button className="btn w-full">{t("rs.save")}</button>
      </form>}
    </AuthShell>);
}
