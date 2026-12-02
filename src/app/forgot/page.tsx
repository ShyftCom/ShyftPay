import Link from "next/link";
import { forgot } from "../mail-actions";
import { getT } from "@/lib/i18n";
import AuthShell from "@/components/AuthShell";
export default async function Forgot({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const { sent } = await searchParams; const { t } = await getT();
  return (
    <AuthShell title={t("fp.title")} social={false} notice={sent ? t("fp.sent") : undefined} footer={<Link href="/login">{t("c.signin")}</Link>}>
      {!sent && <form action={forgot} className="space-y-4">
        <p className="text-sm" style={{ color: "var(--auth-muted)" }}>{t("fp.hint")}</p>
        <div><label className="label" htmlFor="email">{t("c.email")}</label><input id="email" className="input" name="email" type="email" required autoComplete="username" /></div>
        <button className="btn w-full">{t("fp.send")}</button>
      </form>}
    </AuthShell>);
}
