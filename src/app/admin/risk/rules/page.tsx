import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { dt } from "@/lib/format";
import { Shell } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { Panel, Notice } from "@/components/ref";
import { activeRules, ruleStats } from "@/lib/risk";
import { saveRule, addList, removeList, restrictOrg, liftOrgRestriction } from "../../../risk-actions";
export default async function Rules({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("staff", "risk:review"); const { m } = await searchParams; const cfg = can(u.role, "risk:configure");
  const rules = await activeRules(); const stats = await ruleStats();
  const lists = await q<{ id: string; kind: string; value: string; list: string; reason: string | null; expires_at: string | null }>("select id,kind,value,list,reason,expires_at from risk_lists order by created_at desc");
  const rest = await q<{ id: string; org: string; kind: string; reason: string; expires_at: string | null }>("select r.id,o.name org,r.kind,r.reason,r.expires_at from risk_restrictions r join organizations o on o.id=r.org_id where r.lifted_at is null and (r.expires_at is null or r.expires_at>now()) order by r.created_at desc");
  const orgs = await q<{ id: string; name: string }>("select id,name from organizations order by name");
  const fb = (k: string) => { const rows = stats.filter((x) => x.rule_key === k); const c = rows.reduce((a, x) => a + Number(x.confirmed), 0), f = rows.reduce((a, x) => a + Number(x.fp), 0); return c + f ? `${c} confirmé(s) / ${f} faux positif(s) — précision ${Math.round((c / (c + f)) * 100)} %` : "pas encore de retours"; };
  return (
    <Shell title="Règles, listes & restrictions" sub="Chaque modification publie une nouvelle version ; les évaluations passées conservent la version qui les a produites." chip="SANDBOX" nav={adminNav} user={u}>
      {m && <Notice>{m}</Notice>}
      <p className="mb-space-md font-label-md text-label-md text-on-surface-variant">Seuils par défaut : moyen ≥ 30, élevé ≥ 60. Seuils monétaires illustratifs, à calibrer avec la conformité.</p>
      <div className="space-y-3">{rules.map((r) => (
        <form key={r.key} action={saveRule.bind(null, r.key)} className="bg-surface-container-low rounded-xl shadow-md p-space-md space-y-space-sm font-label-md text-label-md"><div className="flex flex-wrap items-center gap-space-sm"><b className="font-headline-sm text-headline-sm text-on-surface">{r.name}</b><code className="font-metric-table text-body-sm text-outline">{r.key}@v{r.version}</code><span className={`chip ${r.category === "aml" ? "bg-error/10 text-error" : "bg-surface-container-highest text-on-surface-variant"}`}>{r.category}</span><span className="ms-auto font-metric-table text-body-sm text-outline">{fb(r.key)}</span></div>
          <p className="text-on-surface-variant">{r.description}</p>
          <div className="flex flex-wrap items-end gap-3"><div><label className="label">Points</label><input className="input !w-20" name="points" type="number" min="0" max="100" defaultValue={r.points} disabled={!cfg} /></div>
            {Object.entries(r.params).map(([k, v]) => <div key={k}><label className="label">{k}</label><input className="input !w-32" name={`p_${k}`} type="number" step="any" min="0" defaultValue={v} disabled={!cfg} /></div>)}
            <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="enabled" defaultChecked={r.enabled} disabled={!cfg} /> active</label>{cfg && <button className="btn-ghost">Publier une version</button>}</div></form>))}</div>
      <div className="mt-space-lg grid gap-gutter lg:grid-cols-2">
        <Panel title="Listes d’autorisation / de blocage"><div className="space-y-space-sm font-label-md text-label-md">
          <p className="font-label-sm text-label-sm text-outline">Le blocage est la seule décision automatique défavorable : il doit être posé par un humain, avec motif. Les emails sont masqués dans le journal d’audit.</p>
          {cfg && <form action={addList} className="grid gap-2 md:grid-cols-2"><select name="list" className="input"><option value="block">Blocage</option><option value="allow">Autorisation</option></select><select name="kind" className="input"><option value="email">Email</option><option value="org">Marchand (id)</option></select><input name="value" className="input md:col-span-2" placeholder="email ou identifiant marchand" required /><input name="reason" className="input" placeholder="Motif" required minLength={3} /><input name="days" className="input" type="number" min="1" placeholder="Expire (jours)" /><button className="btn md:col-span-2">Ajouter</button></form>}
          {lists.map((l) => <div key={l.id} className="flex items-center gap-space-sm border-t border-surface-container pt-space-sm"><span className={`chip ${l.list === "block" ? "bg-error/10 text-error" : "bg-tertiary/10 text-tertiary"}`}>{l.list}</span><span className="break-all font-metric-table text-body-sm text-on-surface">{l.kind === "email" ? l.value.replace(/^(.).*(@.*)$/, "$1***$2") : l.value}</span><span className="font-label-sm text-label-sm text-outline">{l.reason}{l.expires_at ? ` · exp. ${dt(l.expires_at)}` : ""}</span>{cfg && <form className="ms-auto" action={removeList.bind(null, l.id)}><button className="font-label-sm text-label-sm text-error hover:underline cursor-pointer">Retirer</button></form>}</div>)}</div></Panel>
        <Panel title="Restrictions temporaires"><div className="space-y-space-sm font-label-md text-label-md">
          <form action={restrictOrg} className="grid gap-2 md:grid-cols-2"><select name="org" className="input md:col-span-2" required>{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select><select name="kind" className="input"><option value="settlement_hold">Suspension des règlements</option><option value="payment_pause">Pause des paiements</option></select><input name="days" className="input" type="number" min="1" placeholder="Durée (jours)" /><input name="reason" className="input md:col-span-2" placeholder="Motif (obligatoire)" required minLength={5} /><button className="btn md:col-span-2">Appliquer (MFA)</button></form>
          {rest.map((r) => <div key={r.id} className="flex items-center gap-space-sm border-t border-surface-container pt-space-sm"><b className="text-on-surface">{r.org}</b><span className="font-metric-table text-body-sm text-on-surface-variant">{r.kind}</span><span className="font-label-sm text-label-sm text-outline">{r.reason}{r.expires_at ? ` · jusqu’au ${dt(r.expires_at)}` : ""}</span><form className="ms-auto" action={liftOrgRestriction.bind(null, r.id)}><button className="font-label-sm text-label-sm text-primary hover:underline cursor-pointer">Lever</button></form></div>)}</div></Panel></div>
    </Shell>);
}
