import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { dt } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { Shell } from "@/components/ui";
import { adminNav, merchantNav } from "@/lib/nav";
import { startEnroll, disableMfa, revokeSession, revokeOtherSessions } from "../actions";
export default async function Security({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser(undefined, undefined, { setup: true });
  const { m } = await searchParams; const { t, lang } = await getT();
  const sessions = await q<{ id: string; created_at: string }>("select id,created_at from sessions where user_id=$1 and mfa_ok and expires_at>now() order by created_at desc", [u.id]);
  return (
    <Shell title={t("sec.title")} nav={u.kind === "staff" ? adminNav : merchantNav} user={u}>
      {m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{m}</p>}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="card space-y-3 text-sm"><h2 className="font-medium">{t("sec.mfa")}</h2>
          <p>{u.totp_enabled ? <span className="text-emerald-700">● {t("sec.on")}</span> : <span className="text-amber-700">● {t("sec.off")}</span>}{u.kind === "staff" && ` — ${t("sec.required")}`}</p>
          {!u.totp_enabled && <form action={startEnroll}><button className="btn">{t("sec.enable")}</button></form>}
          {u.totp_enabled && u.kind !== "staff" && <details><summary className="cursor-pointer text-zinc-600">{t("sec.disable")}</summary>
            <form action={disableMfa} className="mt-2 space-y-2"><input className="input" type="password" name="password" placeholder={t("c.password")} required /><input className="input" name="code" placeholder={t("login.code")} required /><button className="btn-ghost">{t("sec.disable")}</button></form></details>}</div>
        <div className="card space-y-2 text-sm"><h2 className="font-medium">{t("sec.sessions")}</h2>
          {sessions.map((s) => <div key={s.id} className="flex items-center justify-between"><span>{dt(s.created_at, lang)}{s.id === u.sid && <b className="text-emerald-700"> · {t("sec.current")}</b>}</span>
            {s.id !== u.sid && <form action={revokeSession.bind(null, s.id)}><button className="text-rose-600 underline">{t("sec.revoke")}</button></form>}</div>)}
          {sessions.length > 1 && <form action={revokeOtherSessions}><button className="btn-ghost">{t("sec.revoke_others")}</button></form>}</div>
      </div>
    </Shell>);
}
