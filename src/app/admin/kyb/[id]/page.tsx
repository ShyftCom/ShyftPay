import { notFound } from "next/navigation";
import { q } from "@/lib/db";
import { requireUser, requireStepUp } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { dt } from "@/lib/format";
import { Shell, Badge } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { Notice } from "@/components/ref";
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
    <Shell title={`KYB · ${c.org}`} sub={`Dossier de vérification · formulaire v${c.form_version}`} chip="SANDBOX" nav={adminNav} user={u}>
      {sp.m && <Notice>{sp.m}</Notice>}
      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm"><Badge s={c.status} /><span className="text-outline">formulaire v{c.form_version}</span>
        {c.status === "submitted" && <form action={takeCase.bind(null, id)}><button className="btn">Prendre en charge</button></form>}
        <a className="ms-auto text-primary hover:underline" href={reveal ? `/admin/kyb/${id}` : `/admin/kyb/${id}?reveal=1`}>{reveal ? "Masquer les données sensibles" : "Révéler les données sensibles (audité)"}</a></div>
      <div className="grid gap-4 lg:grid-cols-3"><div className="space-y-4 lg:col-span-2">
        {schema.sections.map((sec) => (
          <div key={sec.id} className="card space-y-2 text-sm"><h2 className="font-medium">{sec.title.fr}</h2>
            {sec.fields.filter((f) => isVisible(f, c.answers)).map((f) => {
              if (f.type !== "file") return <div key={f.key} className="flex justify-between gap-4 border-t pt-1"><span className="text-outline">{f.label.fr}</span><span className="text-right">{show(f, c.answers[f.key])}</span></div>;
              const d = docBy.get(f.key);
              return <div key={f.key} className="border-t pt-2"><div className="flex flex-wrap items-center gap-2"><span className="text-outline">{f.label.fr}{f.required && " *"}</span>
                {d ? <><Badge s={d.scan_status !== "clean" ? "rejected" : d.status} /><span className="text-xs">v{d.version} · {d.original_name}{d.expires_on ? ` · exp. ${String(d.expires_on).slice(0, 10)}` : ""}</span>
                  {d.scan_status === "clean" && <a className="text-xs text-primary hover:underline" href={`/api/kyb/documents/${d.id}`}>Télécharger (audité)</a>}</> : <span className="text-xs text-warning">manquant</span>}</div>
                {d && c.status === "under_review" && d.scan_status === "clean" && d.status === "pending" && <div className="mt-1 flex flex-wrap gap-2"><form action={reviewDoc.bind(null, id, d.id, true)}><button className="btn-ghost !py-1 text-xs">Approuver</button></form>
                  <form action={reviewDoc.bind(null, id, d.id, false)} className="flex gap-1"><input name="reason" className="input !py-1 text-xs" placeholder="Motif du rejet" required minLength={3} /><button className="btn-ghost !py-1 text-xs">Rejeter</button></form></div>}
                {d?.reject_reason && <p className="text-xs text-error">{d.reject_reason}</p>}</div>;
            })}</div>))}
      </div>
      <div className="space-y-4">
        <div className="card space-y-2 text-sm"><h2 className="font-medium">Décision</h2>
          {Object.keys(problems).length > 0 && <details className="text-xs text-warning"><summary className="cursor-pointer">{Object.keys(problems).length} point(s) bloquant la vérification</summary><ul className="list-disc pl-5">{Object.entries(problems).map(([k, v]) => <li key={k}>{k} : {v}</li>)}</ul></details>}
          {c.status === "under_review" && <>{act("verified", "Vérifier", "btn")}{act("rejected", "Rejeter")}{act("restricted", "Restreindre")}</>}
          {c.status === "submitted" && act("rejected", "Rejeter")}{c.status === "verified" && act("restricted", "Restreindre")}{c.status === "restricted" && <p className="text-xs text-outline">Reprise : à relancer via nouvelle prise en charge.</p>}
          {!["under_review", "submitted", "verified", "restricted"].includes(c.status) && <p className="text-xs text-outline">Aucune action possible dans cet état.</p>}</div>
        <div className="card space-y-1 text-sm"><h2 className="font-medium">Conformité</h2>{scr.map((x, i) => <div key={i} className="flex items-center justify-between"><span>{x.subject_name}</span><span className="flex items-center gap-1"><Badge s={x.status} />{x.sandbox && <span className="chip bg-warning/15 text-warning !text-[10px]">sandbox</span>}</span></div>)}{!scr.length && <p className="text-xs text-outline">Pas encore de screening.</p>}{rcases.map((r) => <a key={r.id} className="block text-xs text-primary hover:underline" href={`/admin/risk/${r.id}`}>Dossier {r.category} ({r.status}) →</a>)}</div>
        {["submitted", "under_review", "info_required"].includes(c.status) && <form action={requestDoc.bind(null, id)} className="card space-y-2 text-sm"><h2 className="font-medium">Demander un document</h2><input name="label" className="input" placeholder="Ex : relevé bancaire récent" required minLength={3} maxLength={150} /><input name="note" className="input" placeholder="Précisions (optionnel)" maxLength={500} /><button className="btn-ghost">Envoyer au marchand</button>
          {reqs.map((r, i) => <div key={i} className="text-xs text-outline">{r.label} — {r.status}</div>)}</form>}
        <form action={noteCase.bind(null, id)} className="card space-y-2 text-sm"><h2 className="font-medium">Note interne</h2><textarea name="body" className="input" rows={2} required maxLength={2000} /><button className="btn-ghost">Ajouter</button></form>
        <div className="card space-y-2 text-sm"><h2 className="font-medium">Historique</h2>{events.map((e, i) => <div key={i} className="border-t pt-1"><div className="text-xs text-outline">{dt(e.created_at)} · {e.actor_role ?? "marchand"} {!e.visible_to_merchant && "· interne"}</div>{e.body}</div>)}
          {history.length > docs.length && <details className="text-xs"><summary className="cursor-pointer">Versions de documents</summary>{history.map((h, i) => <div key={i}>{h.field_key} v{h.version} — {h.status}</div>)}</details>}</div>
      </div></div>
    </Shell>);
}
