import { requireUser } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { stepUp } from "../../actions";
export default async function StepUp({ searchParams }: { searchParams: Promise<{ next?: string; e?: string }> }) {
  await requireUser(undefined, undefined, { setup: true });
  const { next, e } = await searchParams; const { t } = await getT();
  return (
    <div className="mx-auto mt-24 max-w-sm"><form action={stepUp} className="card space-y-4">
      <h1 className="text-lg font-semibold">{t("sec.stepup")}</h1><p className="text-sm text-zinc-600">{t("sec.stepup_hint")}</p>
      {e && <p className="rounded bg-rose-50 p-2 text-sm text-rose-700">{t("err.mfa")}</p>}
      <input type="hidden" name="next" value={next ?? "/security"} />
      <input className="input tracking-widest" name="code" required autoFocus autoComplete="one-time-code" maxLength={16} />
      <button className="btn w-full">{t("login.verify")}</button></form></div>);
}
