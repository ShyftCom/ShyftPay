import { redirect } from "next/navigation";
import { getPending } from "@/lib/auth";
import { verifyLoginMfa } from "../../actions";
import { getT } from "@/lib/i18n";
import AuthShell from "@/components/AuthShell";
export default async function Mfa({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const u = await getPending(); if (!u) redirect("/login");
  const { e } = await searchParams; const { t } = await getT();
  return (
    <AuthShell title={t("login.mfa_title")} social={false} error={e ? t("err.mfa") : undefined} footer={<a href="/login">{t("c.signin")}</a>}>
      <form action={verifyLoginMfa} className="space-y-4">
        <p className="text-sm" style={{ color: "var(--auth-muted)" }}>{t("login.mfa_hint")}</p>
        <div><label className="label" htmlFor="code">{t("login.code")}</label><input id="code" className="input tracking-widest" name="code" required autoFocus autoComplete="one-time-code" inputMode="text" maxLength={16} /></div>
        <button className="btn w-full">{t("login.verify")}</button>
      </form>
    </AuthShell>);
}
