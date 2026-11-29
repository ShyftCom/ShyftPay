import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { dt } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { Shell } from "@/components/ui";
import { merchantNav, adminNav } from "@/lib/nav";
import { CATEGORIES } from "@/lib/notify";
import { readAll, prefAction } from "../mail-actions";
const LABEL: Record<string, string> = { security: "Sécurité (toujours activé)", billing: "Facturation & règlements", orders: "Commandes & litiges", compliance: "Conformité & documents", account: "Compte & vérification" };
export default async function Notifications({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser(undefined, undefined, { setup: true }); const { t, lang } = await getT(); const { m } = await searchParams;
  const rows = await q<{ id: string; title: string; body: string | null; link: string | null; category: string; read_at: string | null; created_at: string }>("select id,title,body,link,category,read_at,created_at from notifications where user_id=$1 order by created_at desc limit 100", [u.id]);
  const prefs = new Map((await q<{ category: string; email: boolean }>("select category,email from notification_prefs where user_id=$1", [u.id])).map((p) => [p.category, p.email]));
  return (
    <Shell title={t("nav.notifications")} nav={u.kind === "staff" ? adminNav : merchantNav} user={u}>
      {m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{m}</p>}
      <div className="grid gap-4 lg:grid-cols-3"><div className="card space-y-2 text-sm lg:col-span-2"><div className="flex items-center justify-between"><h2 className="font-medium">Centre de notifications</h2>{rows.some((r) => !r.read_at) && <form action={readAll}><button className="text-xs text-brand-600 underline">Tout marquer comme lu</button></form>}</div>
        {rows.map((r) => <div key={r.id} className={`border-t pt-2 ${r.read_at ? "opacity-60" : ""}`}><div className="flex justify-between gap-2"><b>{r.title}</b><span className="text-xs text-zinc-500">{dt(r.created_at, lang)}</span></div>{r.body && <div className="text-zinc-600">{r.body}</div>}{r.link && <a className="text-xs text-brand-600" href={r.link}>Ouvrir →</a>}</div>)}
        {!rows.length && <p className="text-zinc-500">Aucune notification.</p>}</div>
      <div className="card space-y-2 text-sm"><h2 className="font-medium">Préférences email</h2>{CATEGORIES.map((c) => { const on = prefs.get(c) ?? true; return <div key={c} className="flex items-center justify-between gap-2 border-t pt-2"><span>{LABEL[c]}</span>{c === "security" ? <span className="text-xs text-zinc-500">obligatoire</span> : <form action={prefAction.bind(null, c, !on)}><button className={`rounded border px-2 py-0.5 text-xs ${on ? "bg-emerald-50 text-emerald-700" : "bg-zinc-100"}`}>{on ? "Activé" : "Désactivé"}</button></form>}</div>; })}
        <p className="text-xs text-zinc-500">Les notifications dans l’application restent actives. Les alertes de sécurité ne peuvent pas être désactivées.</p></div></div>
    </Shell>);
}
