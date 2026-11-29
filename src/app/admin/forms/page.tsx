import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { dt } from "@/lib/format";
import { Shell } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { Notice } from "@/components/ref";
import { loadForm, FORM_KEY } from "@/lib/kyb";
import { addFieldAction, removeFieldAction, toggleRequiredAction, addSectionAction } from "../../kyb-actions";
export default async function Forms({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("staff", "kyb:configure"); const { m } = await searchParams;
  const { version, schema } = await loadForm(FORM_KEY);
  const versions = await q<{ version: number; note: string | null; created_at: string; active: boolean; cases: string }>("select f.version,f.note,f.created_at,f.active,(select count(*) from kyb_cases c where c.form_key=f.key and c.form_version=f.version) cases from form_definitions f where f.key=$1 order by version desc", [FORM_KEY]);
  return (
    <Shell title="Constructeur de formulaire KYB" sub="Chaque modification publie une nouvelle version ; les dossiers déjà ouverts conservent la version sur laquelle ils ont commencé." chip={`v${version}`} nav={adminNav} user={u}>
      {m && <Notice>{m}</Notice>}
      <p className="mb-space-md font-label-md text-label-md text-on-surface-variant">Les champs peuvent être conditionnels (type d’entreprise, nationalité…), sensibles (chiffrés) ou documents avec expiration.</p>
      <div className="grid gap-4 lg:grid-cols-3"><div className="space-y-4 lg:col-span-2">
        {schema.sections.map((s) => <div key={s.id} className="card text-sm"><h2 className="mb-2 font-medium">{s.title.fr} <span className="font-metric-table text-body-sm text-outline">{s.id}</span></h2>
          {s.fields.map((f) => <div key={f.key} className="flex flex-wrap items-center gap-2 border-t py-1.5"><span className="font-metric-table text-body-sm">{f.key}</span><span>{f.label.fr}</span><span className="chip bg-surface-container-highest text-on-surface-variant">{f.type}</span>
            {f.required && <span className="text-xs text-error">obligatoire</span>}{f.sensitive && <span className="text-xs">🔒</span>}{f.expires && <span className="text-xs">⏳</span>}{f.showIf && <span className="text-xs text-secondary">si {f.showIf.field} {f.showIf.in ? `∈ ${f.showIf.in.join("/")}` : f.showIf.notEquals ? `≠ ${f.showIf.notEquals}` : `= ${f.showIf.equals}`}</span>}
            <span className="ms-auto flex gap-2"><form action={toggleRequiredAction.bind(null, f.key)}><button className="text-xs text-primary hover:underline underline">{f.required ? "rendre optionnel" : "rendre obligatoire"}</button></form><form action={removeFieldAction.bind(null, f.key)}><button className="text-xs text-error underline">retirer</button></form></span></div>)}</div>)}
      </div>
      <div className="space-y-4">
        <form action={addFieldAction} className="card space-y-2 text-sm"><h2 className="font-medium">Ajouter un champ</h2>
          <select name="section" className="input">{schema.sections.map((s) => <option key={s.id} value={s.id}>{s.title.fr}</option>)}</select>
          <input name="key" className="input" placeholder="clé (ex: vat_number)" required pattern="[a-z][a-z0-9_]{1,40}" />
          <select name="type" className="input">{["text", "textarea", "number", "date", "select", "multiselect", "checkbox", "file"].map((t) => <option key={t}>{t}</option>)}</select>
          <input name="label_fr" className="input" placeholder="Libellé FR" required /><input name="label_en" className="input" placeholder="Label EN" /><input name="label_ar" className="input" placeholder="التسمية AR" dir="rtl" />
          <textarea name="options" className="input" rows={2} placeholder={"Options (select) : valeur|libellé, une par ligne"} />
          <input name="pattern" className="input" placeholder="Regex de validation (optionnel)" /><input name="pattern_msg" className="input" placeholder="Message d’erreur" />
          <div className="grid grid-cols-2 gap-1"><input name="show_field" className="input" placeholder="Afficher si champ…" /><input name="show_equals" className="input" placeholder="= valeur" /></div><input name="show_in" className="input" placeholder="…ou ∈ (a,b,c)" />
          <div className="flex flex-wrap gap-3 text-xs"><label><input type="checkbox" name="required" /> obligatoire</label><label><input type="checkbox" name="sensitive" /> sensible</label><label><input type="checkbox" name="expires" /> expire (doc)</label></div>
          <button className="btn">Publier une nouvelle version</button></form>
        <form action={addSectionAction} className="card space-y-2 text-sm"><h2 className="font-medium">Ajouter une section</h2><input name="id" className="input" placeholder="id (ex: risk)" required pattern="[a-z][a-z0-9_]{1,40}" /><input name="fr" className="input" placeholder="Titre FR" required /><input name="en" className="input" placeholder="Title EN" /><input name="ar" className="input" placeholder="العنوان" dir="rtl" /><button className="btn-ghost">Ajouter</button></form>
        <div className="card text-sm"><h2 className="mb-2 font-medium">Versions</h2>{versions.map((v) => <div key={v.version} className="border-t py-1 text-xs"><b>v{v.version}</b> {v.active && "(active)"} · {dt(v.created_at)} · {v.cases} dossier(s)<div className="text-outline">{v.note}</div></div>)}</div>
      </div></div>
    </Shell>);
}
