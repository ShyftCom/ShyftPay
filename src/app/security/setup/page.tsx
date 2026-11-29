import QRCode from "qrcode";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { decrypt } from "@/lib/crypto";
import { otpauth } from "@/lib/totp";
import { getT } from "@/lib/i18n";
import { Shell } from "@/components/ui";
import { adminNav, merchantNav } from "@/lib/nav";
import SetupForm from "@/components/SetupForm";
import { startEnroll } from "../../actions";
export default async function Setup() {
  const u = await requireUser(undefined, undefined, { setup: true }); const { t } = await getT();
  if (u.totp_enabled) redirect("/security");
  const row = (await q<{ totp_secret: string | null }>("select totp_secret from users where id=$1", [u.id]))[0];
  const L = { codes: t("sec.codes"), warn: t("sec.codes_warn"), done: t("sec.done"), confirm: t("sec.confirm") };
  const secret = row.totp_secret ? decrypt(row.totp_secret) : null;
  const svg = secret ? await QRCode.toString(otpauth(secret, u.email), { type: "svg", margin: 1, width: 192 }) : "";
  return (
    <Shell title={t("sec.setup")} nav={u.kind === "staff" ? adminNav : merchantNav} user={u}>
      {u.kind === "staff" && <p className="mb-4 rounded bg-amber-50 p-3 text-sm text-amber-800">{t("sec.staff_forced")}</p>}
      {!secret ? <form action={startEnroll}><button className="btn">{t("sec.enable")}</button></form> : (
        <div className="max-w-md space-y-4"><div className="card space-y-3 text-sm"><p>{t("sec.scan")}</p>
          <div className="w-48 rounded bg-white" dangerouslySetInnerHTML={{ __html: svg }} />
          <p>{t("sec.secret")} <span className="font-mono break-all">{secret}</span></p></div>
          <SetupForm L={L} /></div>)}
    </Shell>);
}
