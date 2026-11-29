import SiteLayout, { PageHead } from "@/components/SiteLayout";
import { getLang } from "@/lib/i18n";
import { q } from "@/lib/db";
import { pick, type L3 } from "@/lib/site";
const l = (fr: string, en: string, ar: string): L3 => ({ fr, en, ar });
export const dynamic = "force-dynamic";
export default async function Integrations() {
  const lang = await getLang(); const t = (v: L3) => pick(v, lang);
  const rows = await q<{ code: string; name: string; type: string; integration_status: string }>("select code,name,type,integration_status from institutions order by integration_status desc, name");
  const label = (s: string) => s === "live" ? t(l("Actif", "Live", "فعّال")) : s === "sandbox" ? "Sandbox" : t(l("Non intégré", "Not integrated", "غير مدمج"));
  return (<SiteLayout><PageHead title={t(l("Intégrations", "Integrations", "التكاملات"))} sub={t(l("Seuls les établissements marqués « Sandbox » sont connectés, et uniquement à un simulateur. Aucune intégration réelle n’est active.", "Only institutions marked “Sandbox” are connected, and only to a simulator. No real integration is active.", "المؤسسات المعلّمة «Sandbox» فقط متصلة وبمحاكٍ فقط. لا يوجد تكامل حقيقي فعّال."))} />
    <div className="mx-auto max-w-3xl px-4 pb-16"><div className="card divide-y text-sm">{rows.map((r) => <div key={r.code} className="flex items-center justify-between py-2"><span>{r.name} <span className="text-xs text-zinc-500">({r.type})</span></span><span className={r.integration_status === "not_integrated" ? "text-zinc-500" : "rounded bg-amber-100 px-1.5 text-xs font-bold text-amber-800"}>{label(r.integration_status)}</span></div>)}</div></div></SiteLayout>);
}
