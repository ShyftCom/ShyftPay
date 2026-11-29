import SiteLayout, { PageHead } from "@/components/SiteLayout";
import { getLang } from "@/lib/i18n";
import { q } from "@/lib/db";
import { dt } from "@/lib/format";
import { pick, type L3 } from "@/lib/site";
export const dynamic = "force-dynamic";
const l = (fr: string, en: string, ar: string): L3 => ({ fr, en, ar });
export default async function Status() {
  const lang = await getLang(); const t = (v: L3) => pick(v, lang);
  let dbOk = true; try { await q("select 1"); } catch { dbOk = false; }
  const inc = dbOk ? await q<{ id: string; title: string; severity: string; status: string; started_at: string; resolved_at: string | null }>("select id,title,severity,status,started_at,resolved_at from status_incidents order by started_at desc limit 20") : [];
  const ups = inc.length ? await q<{ incident_id: string; status: string; body: string; created_at: string }>("select incident_id,status,body,created_at from status_updates where incident_id = any($1::uuid[]) order by created_at desc", [inc.map((i) => i.id)]) : [];
  const open = inc.filter((i) => i.status !== "resolved");
  const comp = [[l("Application et API", "Application and API", "التطبيق والواجهة"), true], [l("Base de données", "Database", "قاعدة البيانات"), dbOk]] as const;
  return (<SiteLayout><PageHead title={t(l("État du système", "System status", "حالة النظام"))} sub={open.length ? t(l("Incident en cours", "Incident in progress", "حادثة جارية")) : t(l("Tous les systèmes fonctionnent", "All systems operational", "جميع الأنظمة تعمل"))} />
    <div className="mx-auto max-w-2xl space-y-4 px-4 pb-16 text-sm">
      <p className="rounded bg-amber-50 p-3 text-amber-800 dark:bg-amber-950 dark:text-amber-200">{t(l("Environnement sandbox : cette page décrit la disponibilité de la plateforme de test, sans engagement de niveau de service.", "Sandbox environment: this page describes the test platform’s availability, with no service-level commitment.", "بيئة تجريبية: تصف هذه الصفحة توفر المنصة التجريبية دون التزام بمستوى خدمة."))}</p>
      <div className="card divide-y">{comp.map(([n, ok], i) => <div key={i} className="flex justify-between py-2"><span>{t(n)}</span><span className={ok ? "text-emerald-600" : "text-rose-600"}>{ok ? t(l("Opérationnel", "Operational", "يعمل")) : t(l("Indisponible", "Down", "متوقف"))}</span></div>)}</div>
      <h2 className="font-semibold">{t(l("Incidents récents", "Recent incidents", "الحوادث الأخيرة"))}</h2>
      {inc.length === 0 && <p className="text-zinc-500">{t(l("Aucun incident enregistré.", "No incidents recorded.", "لا حوادث مسجلة."))}</p>}
      {inc.map((i) => <div key={i.id} className="card"><div className="flex justify-between"><b>{i.title}</b><span className="text-xs uppercase text-zinc-500">{i.severity} · {i.status}</span></div><div className="text-xs text-zinc-500">{dt(i.started_at, lang)}</div><ul className="mt-2 space-y-1">{ups.filter((u) => u.incident_id === i.id).map((u, k) => <li key={k}><span className="text-xs text-zinc-500">{dt(u.created_at, lang)} · {u.status}</span><div>{u.body}</div></li>)}</ul></div>)}
    </div></SiteLayout>);
}
