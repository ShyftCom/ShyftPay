import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { dt } from "@/lib/format";
import { Shell, Badge } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { Notice, Panel, RefTable, Cell, TD, TDM, TR } from "@/components/ref";
import { getProvider, type Match } from "@/lib/screening";
import { RETENTION_YEARS } from "@/lib/privacy";
import { resolveScreeningAction, rescreen, newDataRequest, finishRequest, newHold, endHold } from "../../risk-actions";
export default async function Compliance({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("staff", "compliance:review"); const { m } = await searchParams; const priv = can(u.role, "privacy:handle"); const prov = getProvider();
  const scr = await q<{ id: string; org_id: string; org: string; subject_name: string; subject_role: string; status: string; matches: Match[]; sandbox: boolean; provider: string; created_at: string }>("select s.*,o.name org from screenings s join organizations o on o.id=s.org_id order by (s.status in ('potential_match','not_configured')) desc, s.created_at desc limit 60");
  const reqs = priv ? await q<{ id: string; type: string; subject_email: string; status: string; due_at: string; outcome: string | null }>("select id,type,subject_email,status,due_at,outcome from data_requests order by (status in ('open','in_progress')) desc, due_at limit 50") : [];
  const holds = priv ? await q<{ id: string; subject_kind: string; subject_value: string; reason: string; released_at: string | null }>("select id,subject_kind,subject_value,reason,released_at from legal_holds order by created_at desc limit 30") : [];
  const mk = (e: string) => e.replace(/^(.).*(@.*)$/, "$1***$2");
  return (
    <Shell title="Conformité" sub="LCB-FT (sanctions / PEP) et protection des données personnelles." chip="SANDBOX" nav={adminNav} user={u}>
      {m && <Notice>{m}</Notice>}
      <Notice tone={prov?.sandbox ? "warn" : "error"}>{prov?.sandbox ? "Fournisseur de screening : SANDBOX (liste synthétique de test). Ces résultats n’ont aucune valeur réglementaire." : "Aucun fournisseur de screening sanctions/PEP autorisé n’est configuré : les marchands ne peuvent pas être déclarés « clean ». Branchez un fournisseur avant la production."}</Notice>
      <Panel title="Screening sanctions / PEP" sub={`${scr.length} résultat(s)`} flush className="mb-space-lg">
        <RefTable heads={["Marchand & nom filtré", "Rôle", "Résultat", ["Action", "right"]]} count={scr.length} empty="Aucun screening (déclenché à la soumission du dossier KYB).">
          {scr.map((s, i) => (
            <tr key={s.id} className={`${TR} align-top`}>
              <td className={TD}><Cell name={s.subject_name} sub={s.org} i={i} /></td>
              <td className={TDM}>{s.subject_role}</td>
              <td className={TD}><Badge s={s.status} />{s.matches.map((x, k) => <div key={k} className="font-metric-table text-body-sm text-outline mt-0.5">{x.name} ({Math.round(x.score * 100)} %) · {x.list}</div>)}</td>
              <td className={`${TD} text-right`}>
                {s.status === "potential_match" && <div className="space-y-space-xs inline-block text-left">
                  <form action={resolveScreeningAction.bind(null, s.id, "false_positive")} className="flex gap-1"><input name="note" className="input !h-8 !py-0 text-xs" placeholder="Justification" required minLength={5} /><button className="btn-ghost !min-h-8 !h-8 !py-0 text-xs">Faux positif</button></form>
                  <form action={resolveScreeningAction.bind(null, s.id, "confirmed_match")} className="flex gap-1"><input name="note" className="input !h-8 !py-0 text-xs" placeholder="Justification" required minLength={5} /><button className="btn-ghost !min-h-8 !h-8 !py-0 text-xs !text-error">Confirmer (restreint)</button></form></div>}
                {s.status === "not_configured" && <form action={rescreen.bind(null, s.org_id)}><button className="btn-ghost !min-h-8 !h-8 !py-0 text-xs">Relancer</button></form>}
              </td>
            </tr>))}
        </RefTable>
      </Panel>
      {priv && <div className="space-y-gutter">
        <Panel title="Demandes d’exercice de droits" sub="Accès, rectification, effacement — délai légal de 30 jours">
          <form action={newDataRequest} className="grid items-end gap-space-sm md:grid-cols-4"><select name="type" className="input"><option value="access">Accès</option><option value="correction">Rectification</option><option value="erasure">Effacement</option></select><input name="email" type="email" className="input" placeholder="Email de la personne" required /><input name="notes" className="input" placeholder="Notes" /><button className="btn">Enregistrer (délai 30 j)</button></form>
          <div className="mt-space-md divide-y divide-surface-container">{reqs.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-space-sm py-space-sm">
              <span className="chip bg-surface-container-highest text-on-surface-variant">{r.type}</span><span className="font-metric-table text-body-sm text-on-surface">{mk(r.subject_email)}</span>
              <Badge s={r.status === "completed" ? "approved" : r.status === "rejected" ? "rejected" : "pending"} /><span className="font-metric-table text-body-sm text-outline">échéance {dt(r.due_at)}</span><span className="font-label-sm text-label-sm text-on-surface-variant">{r.outcome}</span>
              {["open", "in_progress"].includes(r.status) && <span className="ms-auto flex flex-wrap items-center gap-space-sm">{r.type === "access" && <a className="font-label-sm text-label-sm text-primary hover:underline" href={`/api/privacy/export/${r.id}`}>Exporter les données (audité)</a>}
                <form action={finishRequest.bind(null, r.id, "completed")} className="flex gap-1"><input name="note" className="input !h-8 !py-0 text-xs" placeholder="Justification" required minLength={5} /><button className="btn-ghost !min-h-8 !h-8 !py-0 text-xs">Clôturer</button></form>
                <form action={finishRequest.bind(null, r.id, "rejected")} className="flex gap-1"><input name="note" className="input !h-8 !py-0 text-xs" placeholder="Motif du rejet" required minLength={5} /><button className="font-label-sm text-label-sm text-error hover:underline cursor-pointer">Rejeter</button></form></span>}
            </div>))}{!reqs.length && <p className="py-space-sm font-label-md text-label-md text-outline">Aucune demande.</p>}</div>
          <p className="mt-space-sm font-label-sm text-label-sm text-outline">Effacement : refusé automatiquement pour les enregistrements financiers sous durée de conservation ({RETENTION_YEARS} ans — valeur à faire valider juridiquement) ou sous suspension légale. Aucune donnée de carte n’est stockée.</p>
        </Panel>
        <Panel title="Suspensions légales" sub="Legal holds — bloquent l’effacement">
          <form action={newHold} className="grid items-end gap-space-sm md:grid-cols-4"><select name="kind" className="input"><option value="email">Email</option><option value="org">Marchand (id)</option></select><input name="value" className="input" placeholder="email ou id" required /><input name="reason" className="input" placeholder="Motif" required minLength={5} /><button className="btn">Ajouter (MFA)</button></form>
          <div className="mt-space-md divide-y divide-surface-container">{holds.map((h) => <div key={h.id} className="flex items-center gap-space-sm py-space-sm"><span className="chip bg-surface-container-highest text-on-surface-variant">{h.subject_kind}</span><span className="font-metric-table text-body-sm text-on-surface">{h.subject_kind === "email" ? mk(h.subject_value) : h.subject_value}</span><span className="font-label-sm text-label-sm text-outline">{h.reason}</span>{h.released_at ? <span className="ms-auto font-label-sm text-label-sm text-outline">levée</span> : <form className="ms-auto" action={endHold.bind(null, h.id)}><button className="font-label-sm text-label-sm text-primary hover:underline cursor-pointer">Lever</button></form>}</div>)}{!holds.length && <p className="py-space-sm font-label-md text-label-md text-outline">Aucune suspension.</p>}</div>
        </Panel>
      </div>}
    </Shell>);
}
