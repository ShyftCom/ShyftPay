import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { dt } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { Shell } from "@/components/ui";
import { adminNav, merchantNav, customerNav } from "@/lib/nav";
import { startEnroll, revokeSession, revokeOtherSessions, removePasskeyAction, changePasswordAction } from "../actions";
import { listPasskeys } from "@/lib/webauthn";
import { PasskeyAdd } from "@/components/PasskeyButtons";
export default async function Security({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser(undefined, undefined, { setup: true });
  const { m } = await searchParams; const { t, lang } = await getT();
  const sessions = await q<{ id: string; created_at: string }>("select id,created_at from sessions where user_id=$1 and mfa_ok and expires_at>now() order by created_at desc", [u.id]);
  const keys = await listPasskeys(u.id);
  const pl = { login: t("pk.login"), add: t("pk.add"), unsupported: t("pk.unsupported"), failed: t("pk.failed"), stepup: t("pk.stepup"), defaultName: `${t("pk.title").split(" ")[0]} ${keys.length + 1}` };
  return (
    <Shell title={t("sec.title")} nav={u.kind === "staff" ? adminNav : u.kind === "customer" ? customerNav : merchantNav} user={u}>
      {m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{m}</p>}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="card space-y-3 text-sm"><h2 className="font-medium">{t("sec.mfa")}</h2>
          <p>{u.totp_enabled ? <span className="text-emerald-700">● {t("sec.on")}</span> : <span className="text-amber-700">● {t("sec.off")}</span>}{` — ${t("sec.required")}`}</p>
          {!u.totp_enabled && <form action={startEnroll}><button className="btn">{t("sec.enable")}</button></form>}</div>
        <div className="card space-y-3 text-sm md:col-span-2"><h2 className="font-medium">{t("pk.title")}</h2><p className="text-zinc-600">{t("pk.desc")}</p>
          {keys.length === 0 ? <p className="text-zinc-500">{t("pk.none")}</p> : keys.map((k) => <div key={k.id} className="flex items-center justify-between border-t py-2"><span><b>{k.name}</b> <span className="text-xs text-zinc-500">{dt(k.created_at, lang)}{k.last_used_at ? ` · ${t("pk.last")} ${dt(k.last_used_at, lang)}` : ""}{k.backed_up ? " · sync" : ""}</span></span><form action={removePasskeyAction.bind(null, k.id)}><button className="text-rose-600 underline">{t("pk.remove")}</button></form></div>)}
          <PasskeyAdd l={pl} /></div>
        <form action={changePasswordAction} className="card space-y-3 text-sm md:col-span-2"><h2 className="font-medium">{t("pw.title")}</h2>
          <div className="grid gap-3 md:grid-cols-3"><div><label className="label" htmlFor="pw-cur">{t("pw.current")}</label><input id="pw-cur" className="input" name="current" type="password" required autoComplete="current-password" /></div>
            <div><label className="label" htmlFor="pw-new">{t("pw.new")}</label><input id="pw-new" className="input" name="next" type="password" required minLength={10} maxLength={200} autoComplete="new-password" /></div>
            <div><label className="label" htmlFor="pw-conf">{t("pw.confirm")}</label><input id="pw-conf" className="input" name="confirm" type="password" required minLength={10} maxLength={200} autoComplete="new-password" /></div></div>
          <div className="flex items-center gap-3"><button className="btn">{t("pw.save")}</button><span className="text-xs text-zinc-500">{t("pw.hint")}</span></div></form>
        <div className="card space-y-2 text-sm"><h2 className="font-medium">{t("sec.sessions")}</h2>
          {sessions.map((s) => <div key={s.id} className="flex items-center justify-between"><span>{dt(s.created_at, lang)}{s.id === u.sid && <b className="text-emerald-700"> · {t("sec.current")}</b>}</span>
            {s.id !== u.sid && <form action={revokeSession.bind(null, s.id)}><button className="text-rose-600 underline">{t("sec.revoke")}</button></form>}</div>)}
          {sessions.length > 1 && <form action={revokeOtherSessions}><button className="btn-ghost">{t("sec.revoke_others")}</button></form>}</div>
      </div>
    </Shell>);
}
