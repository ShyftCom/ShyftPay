import { q, num } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { money } from "@/lib/format";
import { Shell, Stat, Badge } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import VolumeChart from "@/components/VolumeChart";
import Link from "next/link";
import { getT } from "@/lib/i18n";
import { resendVerification } from "../mail-actions";
export default async function Dash() {
  const u = await requireUser("merchant"); const { t, lang } = await getT();
  const unverified = !(await q<{ v: string | null }>("select email_verified_at v from users where id=$1", [u.id]))[0]?.v;
  const org = (await q<{ name: string; status: string }>("select name,status from organizations where id=$1", [u.org_id]))[0];
  const s = (await q<Record<string, string>>(`select
    coalesce(sum(amount_minor) filter (where status in ('succeeded','partially_refunded','refunded')),0) gross,
    coalesce(sum(fee_minor) filter (where status in ('succeeded','partially_refunded','refunded')),0) fees,
    coalesce(sum(refunded_minor),0) refunded,
    count(*) total, count(*) filter (where status='succeeded' or status like '%refunded') ok, count(*) filter (where status='failed') failed
    from payments where org_id=$1`, [u.org_id]))[0];
  const chart = await q<{ day: string; total: string }>("select to_char(created_at,'DD/MM') as day, sum(amount_minor)/100 as total from payments where org_id=$1 and status in ('succeeded','partially_refunded','refunded') group by 1 order by min(created_at)", [u.org_id]);
  const gross = num(s.gross), fees = num(s.fees), ref = num(s.refunded);
  const rate = num(s.total) ? Math.round((num(s.ok) / num(s.total)) * 100) : 0;
  return (
    <Shell title={org.name} nav={merchantNav} user={u}>
      {unverified && <form action={resendVerification} className="mb-4 flex flex-wrap items-center gap-3 rounded bg-sky-50 p-3 text-sm text-sky-900">{t("ev.banner")} <button className="underline">{t("ev.resend")}</button></form>}
      {org.status !== "verified" && <a href="/dashboard/onboarding" className="mb-4 block rounded bg-amber-50 p-3 text-sm text-amber-800 underline">{t("ob.banner")}</a>}
      <div className="mb-4 text-sm">{t("d.kyb")} <Badge s={org.status} /></div>
      <div className="grid gap-4 md:grid-cols-4">
        <Stat label={t("d.gross")} value={money(gross, "DZD", lang)} /><Stat label={t("d.fees")} value={money(fees, "DZD", lang)} /><Stat label={t("c.refunded")} value={money(ref, "DZD", lang)} />
        <Stat label={t("d.rate")} value={`${rate}%`} hint={`${s.failed} ${t("d.fails")} / ${s.total} ${t("d.payments")}`} />
      </div>
      <div className="card mt-6"><h2 className="mb-3 font-medium">{t("d.volume")}</h2>{chart.length ? <VolumeChart data={chart.map((c) => ({ day: c.day, total: num(c.total) }))} /> : <p className="text-sm text-zinc-500">{t("d.none")}</p>}</div>
      <p className="mt-4 text-xs text-zinc-500">{t("d.internal")} <Link className="text-brand-600" href="/dashboard/payments">{t("d.see")}</Link></p>
    </Shell>);
}
