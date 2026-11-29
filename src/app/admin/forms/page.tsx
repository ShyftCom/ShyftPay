import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { dt } from "@/lib/format";
import { Shell } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { Notice, Panel } from "@/components/ref";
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
      <div className="grid gap-gutter lg:grid-cols-3">
        <div className="space-y-gutter lg:col-span-2">
          {schema.sections.map((sec) => (
            <Panel key={sec.id} title={sec.title.fr} sub={sec.id} flush>
              <div className="divide-y divide-surface-container">
                {sec.fields.map((f) => (
                  <div key={f.key} className="flex flex-wrap items-center gap-space-sm px-space-md py-3 hover:bg-surface-container transition-colors">
                    <div className="min-w-0 me-auto"><div className="font-label-md text-label-md text-on-surface font-semibold">{f.label.fr}</div><div className="font-metric-table text-body-sm text-outline">{f.key}</div></div>
                    <span className="chip bg-surface-container-highest text-on-surface-variant">{f.type}</span>
                    {f.required && <span className="chip bg-error/10 text-error">obligatoire</span>}
                    {f.sensitive && <span className="chip bg-primary-container/20 text-primary inline-flex gap-1"><span className="material-symbols-outlined text-[14px]">lock</span>chiffré</span>}
                    {f.expires && <span className="chip bg-warning/15 text-warning inline-flex gap-1"><span className="material-symbols-outlined text-[14px]">hourglass_top</span>expire</span>}
                    {f.showIf && <span className="chip bg-secondary-container/30 text-secondary">si {f.showIf.field} {f.showIf.in ? `∈ ${f.showIf.in.join("/")}` : f.showIf.notEquals ? `≠ ${f.showIf.notEquals}` : `= ${f.showIf.equals}`}</span>}
                    <span className="flex gap-space-sm">
                      <form action={toggleRequiredAction.bind(null, f.key)}><button className="font-label-sm text-label-sm text-primary hover:underline cursor-pointer">{f.required ? "rendre optionnel" : "rendre obligatoire"}</button></form>
                      <form action={removeFieldAction.bind(null, f.key)}><button className="font-label-sm text-label-sm text-error hover:underline cursor-pointer">retirer</button></form>
                    </span>
                  </div>))}
              </div>
            </Panel>))}
        </div>
        <div className="space-y-gutter">
          <Panel title="Ajouter un champ"><form action={addFieldAction} className="space-y-space-sm">
            <select name="section" className="input">{schema.sections.map((sec) => <option key={sec.id} value={sec.id}>{sec.title.fr}</option>)}</select>
            <input name="key" className="input" placeholder="clé (ex: vat_number)" required pattern="[a-z][a-z0-9_]{1,40}" />
            <select name="type" className="input">{["text", "textarea", "number", "date", "select", "multiselect", "checkbox", "file"].map((t) => <option key={t}>{t}</option>)}</select>
            <input name="label_fr" className="input" placeholder="Libellé FR" required /><input name="label_en" className="input" placeholder="Label EN" /><input name="label_ar" className="input" placeholder="التسمية AR" dir="rtl" />
            <textarea name="options" className="input" rows={2} placeholder={"Options (select) : valeur|libellé, une par ligne"} />
            <input name="pattern" className="input" placeholder="Regex de validation (optionnel)" /><input name="pattern_msg" className="input" placeholder="Message d’erreur" />
            <div className="grid grid-cols-2 gap-space-xs"><input name="show_field" className="input" placeholder="Afficher si champ…" /><input name="show_equals" className="input" placeholder="= valeur" /></div><input name="show_in" className="input" placeholder="…ou ∈ (a,b,c)" />
            <div className="flex flex-wrap gap-space-md font-label-sm text-label-sm text-on-surface-variant"><label className="flex items-center gap-1.5"><input type="checkbox" name="required" /> obligatoire</label><label className="flex items-center gap-1.5"><input type="checkbox" name="sensitive" /> sensible</label><label className="flex items-center gap-1.5"><input type="checkbox" name="expires" /> expire (doc)</label></div>
            <button className="btn w-full">Publier une nouvelle version</button></form></Panel>
          <Panel title="Ajouter une section"><form action={addSectionAction} className="space-y-space-sm"><input name="id" className="input" placeholder="id (ex: risk)" required pattern="[a-z][a-z0-9_]{1,40}" /><input name="fr" className="input" placeholder="Titre FR" required /><input name="en" className="input" placeholder="Title EN" /><input name="ar" className="input" placeholder="العنوان" dir="rtl" /><button className="btn-ghost w-full">Ajouter</button></form></Panel>
          <Panel title="Versions"><div className="divide-y divide-surface-container">{versions.map((v) => <div key={v.version} className="py-2"><div className="flex items-center gap-space-sm"><b className="font-metric-table text-label-md text-on-surface">v{v.version}</b>{v.active && <span className="chip bg-tertiary/10 text-tertiary">active</span>}<span className="ms-auto font-metric-table text-body-sm text-outline">{v.cases} dossier(s)</span></div><div className="font-metric-table text-body-sm text-outline">{dt(v.created_at)}</div>{v.note && <div className="font-label-sm text-label-sm text-on-surface-variant">{v.note}</div>}</div>)}</div></Panel>
        </div>
      </div>
    </Shell>);
}
