import { notFound } from "next/navigation";
import { q } from "@/lib/db";
import { requireUser, requireStepUp } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { dt } from "@/lib/format";
import { Shell, Badge } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { Notice, Panel } from "@/components/ref";
import { isEnc, plain, mask, isVisible, latestDocs, loadForm, validateAll, type Case } from "@/lib/kyb";
import { takeCase, reviewDoc, requestDoc, noteCase, decideCase } from "../../../kyb-actions";

export default async function CasePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ m?: string; reveal?: string }> }) {
  const u = await requireUser("staff", "kyb:review"); const { id } = await params; const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const c = (await q<Case & { org: string }>("select k.*,o.name org from kyb_cases k join organizations o on o.id=k.org_id where k.id=$1", [id]))[0]; if (!c) notFound();
  const reveal = sp.reveal === "1";
  if (reveal) { await requireStepUp(u); await audit({ actorId: u.id, role: u.role, action: "kyb.sensitive_revealed", resource: "kyb_case", resourceId: id }); }
  const { schema } = await loadForm(c.form_key, c.form_version);
  const docs = await latestDocs(id); const docBy = new Map(docs.map((d) => [d.field_key, d]));
  const history = await q<{ field_key: string; version: number; status: string; created_at: string }>("select field_key,version,status,created_at from kyb_documents where case_id=$1 order by field_key,version", [id]);
  const events = await q<{ kind: string; body: string; actor_role: string | null; visible_to_merchant: boolean; created_at: string }>("select kind,body,actor_role,visible_to_merchant,created_at from kyb_events where case_id=$1 order by id desc", [id]);
  const reqs = await q<{ label: string; status: string }>("select label,status from kyb_requests where case_id=$1", [id]);
  const scr = await q<{ subject_name: string; status: string; sandbox: boolean }>("select subject_name,status,sandbox from screenings where org_id=$1 order by created_at", [c.org_id]);
  const rcases = await q<{ id: string; category: string; status: string }>("select id,category,status from risk_cases where subject_type='kyb' and subject_id=$1", [id]);
  const problems = validateAll(schema, c.answers, docs, "verify");
  const show = (f: { sensitive?: boolean }, v: unknown) => (isEnc(v) ? (reveal ? String(plain(v)) : mask(v)) : Array.isArray(v) ? v.join(", ") : v === true ? "oui" : String(v ?? "—") || "—");
  const act = (to: string, text: string, tone = "btn-ghost") => <form key={to} action={decideCase.bind(null, id, to)} className="flex gap-2"><input name="note" className="input" placeholder="Justification (obligatoire)" required minLength={3} /><button className={tone}>{text}</button></form>;
  return (
    <Shell title={`KYB · ${c.org}`} sub={`Dossier de vérification · formulaire v${c.form_version}`} chip="SANDBOX" nav={adminNav} user={u}
      actions={<>{c.status === "submitted" && <form action={takeCase.bind(null, id)}><button className="btn">Prendre en charge</button></form>}
        <a className="h-10 px-space-md bg-surface-container-low hover:bg-surface-container text-on-surface rounded-lg font-label-md text-label-md flex items-center gap-1.5 transition-colors shadow-sm" href={reveal ? `/admin/kyb/${id}` : `/admin/kyb/${id}?reveal=1`}><span className="material-symbols-outlined text-[18px] text-outline">{reveal ? "visibility_off" : "visibility"}</span>{reveal ? "Masquer les données sensibles" : "Révéler les données sensibles (audité)"}</a></>}>
      {sp.m && <Notice>{sp.m}</Notice>}
      <div className="mb-space-md flex items-center gap-space-sm"><Badge s={c.status} /><span className="font-metric-table text-body-sm text-outline">kyb_{id.replaceAll("-", "").slice(0, 12)}</span></div>
      <div className="grid gap-gutter lg:grid-cols-3">
        <div className="space-y-gutter lg:col-span-2">
          {schema.sections.map((sec) => (
            <Panel key={sec.id} title={sec.title.fr} flush>
              <div className="divide-y divide-surface-container">
                {sec.fields.filter((f) => isVisible(f, c.answers)).map((f) => {
                  if (f.type !== "file") return <div key={f.key} className="flex justify-between gap-space-md px-space-md py-2.5 hover:bg-surface-container transition-colors"><span className="font-label-md text-label-md text-on-surface-variant">{f.label.fr}</span><span className="text-end font-metric-table text-body-sm text-on-surface break-words min-w-0">{show(f, c.answers[f.key])}</span></div>;
                  const d = docBy.get(f.key);
                  return (
                    <div key={f.key} className="px-space-md py-3 hover:bg-surface-container transition-colors">
                      <div className="flex flex-wrap items-center gap-space-sm"><span className="font-label-md text-label-md text-on-surface-variant me-auto">{f.label.fr}{f.required && " *"}</span>
                        {d ? <><Badge s={d.scan_status !== "clean" ? "rejected" : d.status} /><span className="font-metric-table text-body-sm text-outline">v{d.version} · {d.original_name}{d.expires_on ? ` · exp. ${String(d.expires_on).slice(0, 10)}` : ""}</span>
                          {d.scan_status === "clean" && <a className="font-label-sm text-label-sm text-primary hover:underline" href={`/api/kyb/documents/${d.id}`}>Télécharger (audité)</a>}</> : <span className="chip bg-warning/15 text-warning">manquant</span>}</div>
                      {d && c.status === "under_review" && d.scan_status === "clean" && d.status === "pending" && <div className="mt-space-sm flex flex-wrap gap-space-sm"><form action={reviewDoc.bind(null, id, d.id, true)}><button className="btn-ghost !min-h-8 !h-8 !py-0 text-xs">Approuver</button></form>
                        <form action={reviewDoc.bind(null, id, d.id, false)} className="flex gap-1"><input name="reason" className="input !h-8 !py-0 text-xs" placeholder="Motif du rejet" required minLength={3} /><button className="btn-ghost !min-h-8 !h-8 !py-0 text-xs">Rejeter</button></form></div>}
                      {d?.reject_reason && <p className="mt-1 font-label-sm text-label-sm text-error">{d.reject_reason}</p>}
                    </div>);
                })}
              </div>
            </Panel>))}
        </div>
        <div className="space-y-gutter">
          <Panel title="Décision"><div className="space-y-space-sm">
            {Object.keys(problems).length > 0 && <details className="font-label-sm text-label-sm text-warning"><summary className="cursor-pointer">{Object.keys(problems).length} point(s) bloquant la vérification</summary><ul className="list-disc ps-5 mt-1">{Object.entries(problems).map(([k, v]) => <li key={k}>{k} : {v}</li>)}</ul></details>}
            {c.status === "under_review" && <>{act("verified", "Vérifier", "btn")}{act("rejected", "Rejeter")}{act("restricted", "Restreindre")}</>}
            {c.status === "submitted" && act("rejected", "Rejeter")}{c.status === "verified" && act("restricted", "Restreindre")}{c.status === "restricted" && <p className="font-label-sm text-label-sm text-outline">Reprise : à relancer via nouvelle prise en charge.</p>}
            {!["under_review", "submitted", "verified", "restricted"].includes(c.status) && <p className="font-label-sm text-label-sm text-outline">Aucune action possible dans cet état.</p>}</div></Panel>
          <Panel title="Conformité"><div className="space-y-space-xs">{scr.map((x, i) => <div key={i} className="flex items-center justify-between gap-space-sm font-label-md text-label-md text-on-surface"><span>{x.subject_name}</span><span className="flex items-center gap-1"><Badge s={x.status} />{x.sandbox && <span className="chip bg-warning/15 text-warning !text-[10px]">sandbox</span>}</span></div>)}{!scr.length && <p className="font-label-sm text-label-sm text-outline">Pas encore de screening.</p>}{rcases.map((r) => <a key={r.id} className="block font-label-sm text-label-sm text-primary hover:underline" href={`/admin/risk/${r.id}`}>Dossier {r.category} ({r.status}) →</a>)}</div></Panel>
          {["submitted", "under_review", "info_required"].includes(c.status) && <Panel title="Demander un document"><form action={requestDoc.bind(null, id)} className="space-y-space-sm"><input name="label" className="input" placeholder="Ex : relevé bancaire récent" required minLength={3} maxLength={150} /><input name="note" className="input" placeholder="Précisions (optionnel)" maxLength={500} /><button className="btn-ghost w-full">Envoyer au marchand</button>
            {reqs.map((r, i) => <div key={i} className="font-label-sm text-label-sm text-outline">{r.label} — {r.status}</div>)}</form></Panel>}
          <Panel title="Note interne"><form action={noteCase.bind(null, id)} className="space-y-space-sm"><textarea name="body" className="input" rows={2} required maxLength={2000} /><button className="btn-ghost w-full">Ajouter</button></form></Panel>
          <Panel title="Historique"><div className="divide-y divide-surface-container">{events.map((e, i) => <div key={i} className="py-2"><div className="font-metric-table text-body-sm text-outline">{dt(e.created_at)} · {e.actor_role ?? "marchand"} {!e.visible_to_merchant && "· interne"}</div><div className="font-label-md text-label-md text-on-surface">{e.body}</div></div>)}</div>
            {history.length > docs.length && <details className="mt-space-sm font-label-sm text-label-sm text-on-surface-variant"><summary className="cursor-pointer">Versions de documents</summary>{history.map((h, i) => <div key={i} className="font-metric-table text-body-sm">{h.field_key} v{h.version} — {h.status}</div>)}</details>}</Panel>
        </div>
      </div>
    </Shell>);
}
