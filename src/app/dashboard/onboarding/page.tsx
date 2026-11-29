import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { dt } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { Shell, Badge } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { KybField } from "@/components/KybField";
import { EDITABLE, getCaseByOrg, isVisible, label, latestDocs, loadForm, validateAll } from "@/lib/kyb";
import { startOnboarding, saveStep, submitOnboarding } from "../../kyb-actions";

export default async function Onboarding({ searchParams }: { searchParams: Promise<{ step?: string; m?: string }> }) {
  const u = await requireUser("merchant", "kyb:submit"); const { t, lang } = await getT(); const sp = await searchParams;
  const c = await getCaseByOrg(u.org_id!);
  if (!c) return (
    <Shell title={t("ob.title")} nav={merchantNav} user={u}><div className="card max-w-xl space-y-4"><p className="text-sm text-zinc-600">{t("ob.intro")}</p>
      <form action={startOnboarding}><button className="btn">{t("ob.start")}</button></form></div></Shell>);

  const { schema } = await loadForm(c.form_key, c.form_version);
  const docs = await latestDocs(c.id); const docBy = new Map(docs.map((d) => [d.field_key, d]));
  const errors = validateAll(schema, c.answers, docs, "submit");
  const reqs = await q<{ id: string; label: string; note: string | null; status: string }>("select id,label,note,status from kyb_requests where case_id=$1 order by created_at", [c.id]);
  const events = await q<{ kind: string; body: string; created_at: string }>("select kind,body,created_at from kyb_events where case_id=$1 and visible_to_merchant order by id desc limit 30", [c.id]);
  const n = schema.sections.length; const review = sp.step === "99" || Number(sp.step) >= n; const step = review ? n : Math.max(0, Number(sp.step) || 0);
  const editable = EDITABLE.includes(c.status); const sec = review ? null : schema.sections[step];
  const fields = sec ? sec.fields.filter((f) => isVisible(f, c.answers)) : [];
  const plainFields = fields.filter((f) => f.type !== "file"), fileFields = fields.filter((f) => f.type === "file");
  const upload = (key: string, name: string, expires: boolean, existing?: (typeof docs)[number]) => (
    <div key={key} className="rounded-lg border border-zinc-200 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2"><b>{name}</b>{existing ? <><Badge s={existing.scan_status !== "clean" ? "rejected" : existing.status} /><span className="text-xs text-zinc-500">v{existing.version} · {existing.original_name}{existing.expires_on ? ` · exp. ${existing.expires_on}` : ""}</span></> : <span className="text-xs text-amber-700">{t("ob.missing")}</span>}</div>
      {existing?.reject_reason && <p className="mt-1 text-xs text-rose-600">{existing.reject_reason}</p>}
      {errors[key] && <p className="mt-1 text-xs text-rose-600">{errors[key]}</p>}
      {editable && <form method="post" action="/api/kyb/upload" encType="multipart/form-data" className="mt-2 flex flex-wrap items-end gap-2">
        <input type="hidden" name="field" value={key} /><input type="hidden" name="step" value={step} />
        <input className="input !w-auto" type="file" name="file" required accept=".pdf,.png,.jpg,.jpeg" />
        {expires && <div><label className="label">{t("ob.expires")}</label><input className="input" type="date" name="expires_on" required /></div>}
        <button className="btn-ghost">{t("ob.upload")}</button><span className="text-xs text-zinc-500">{t("ob.formats")}</span></form>}</div>);
  return (
    <Shell title={t("ob.title")} nav={merchantNav} user={u}>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm"><Badge s={c.status} /><span className="text-zinc-500">v{c.form_version}</span>
        <div className="ml-auto flex flex-wrap gap-1">{[...schema.sections.map((s, i) => [i, label(s.title, lang)] as const), [n, t("ob.review")] as const].map(([i, name]) => <a key={i} href={`/dashboard/onboarding?step=${i}`} className={`rounded px-2 py-1 text-xs ${i === step ? "bg-brand-600 text-white" : "bg-white text-zinc-600 border"}`}>{i + 1}. {name}</a>)}</div></div>
      {sp.m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{sp.m}</p>}
      {!editable && <p className="mb-4 rounded bg-amber-50 p-3 text-sm text-amber-800">{t("ob.locked")}</p>}
      {reqs.filter((r) => r.status === "open").length > 0 && <div className="card mb-4 space-y-2"><h2 className="font-medium">{t("ob.requests")}</h2>{reqs.filter((r) => r.status === "open").map((r) => <div key={r.id}>{upload(`req:${r.id}`, r.label, false)}{r.note && <p className="text-xs text-zinc-500">{r.note}</p>}</div>)}</div>}
      <div className="grid gap-4 lg:grid-cols-3"><div className="lg:col-span-2 space-y-4">
        {sec && <div className="card space-y-4"><h2 className="font-medium">{label(sec.title, lang)}</h2>
          {plainFields.length > 0 && <form className="grid gap-4 md:grid-cols-2">{plainFields.map((f) => <KybField key={f.key} f={f} value={c.answers[f.key]} error={sp.m ? errors[f.key] : undefined} lang={lang} disabled={!editable} />)}
            {editable && <div className="flex gap-2 md:col-span-2"><button className="btn-ghost" formAction={saveStep.bind(null, sec.id, step, "stay")}>{t("ob.save")}</button><button className="btn" formAction={saveStep.bind(null, sec.id, step, "next")}>{t("ob.next")}</button></div>}</form>}
          {fileFields.map((f) => upload(f.key, label(f.label, lang) + (f.required ? " *" : ""), !!f.expires, docBy.get(f.key)))}
          {fileFields.length > 0 && editable && <a className="btn w-fit" href={`/dashboard/onboarding?step=${step + 1}`}>{t("ob.next")} →</a>}</div>}
        {review && <div className="card space-y-3 text-sm"><h2 className="font-medium">{t("ob.review")}</h2>
          {Object.keys(errors).length ? <ul className="list-disc space-y-1 pl-5 text-rose-700">{Object.entries(errors).map(([k, v]) => { const f = schema.sections.flatMap((s) => s.fields).find((x) => x.key === k); return <li key={k}>{f ? label(f.label, lang) : k} — {v}</li>; })}</ul> : <p className="text-emerald-700">✓ OK</p>}
          {editable && <form action={submitOnboarding}><button className="btn" disabled={Object.keys(errors).length > 0}>{t("ob.submit")}</button></form>}</div>}
      </div>
      <div className="card h-fit space-y-2 text-sm"><h2 className="font-medium">{t("ob.timeline")}</h2>{events.map((e, i) => <div key={i} className="border-t pt-2 first:border-0 first:pt-0"><div className="text-xs text-zinc-500">{dt(e.created_at, lang)}</div>{e.body}</div>)}</div></div>
    </Shell>);
}
