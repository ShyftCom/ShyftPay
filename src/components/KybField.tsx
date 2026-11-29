import type { Field } from "@/lib/kyb-form";
import { isEnc, mask, label } from "@/lib/kyb";

export function KybField({ f, value, error, lang, disabled }: { f: Field; value: unknown; error?: string; lang: string; disabled?: boolean }) {
  const show = f.sensitive && isEnc(value) ? mask(value) : value;
  const base = "input"; const common = { name: f.key, disabled, id: f.key };
  return (
    <div className={f.type === "textarea" ? "md:col-span-2" : ""}>
      <label className="label" htmlFor={f.key}>{label(f.label, lang)}{f.required && <span className="text-rose-600"> *</span>}</label>
      {f.type === "textarea" && <textarea {...common} className={base} rows={3} maxLength={f.validation?.maxLength ?? 2000} defaultValue={String(show ?? "")} />}
      {(f.type === "text" || f.type === "number" || f.type === "date") && <input {...common} className={base} type={f.type === "text" ? "text" : f.type} step={f.type === "number" ? "any" : undefined} defaultValue={String(show ?? "")} autoComplete="off" />}
      {f.type === "select" && <select {...common} className={base} defaultValue={String(show ?? "")}><option value="">—</option>{f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>}
      {f.type === "multiselect" && <div className="flex flex-wrap gap-3 text-sm">{f.options?.map((o) => <label key={o.value} className="flex items-center gap-1"><input type="checkbox" name={f.key} value={o.value} disabled={disabled} defaultChecked={Array.isArray(show) && show.includes(o.value)} />{o.label}</label>)}</div>}
      {f.type === "checkbox" && <label className="flex items-start gap-2 text-sm"><input type="checkbox" name={f.key} disabled={disabled} defaultChecked={show === true} className="mt-1" /><span>{label(f.label, lang)}</span></label>}
      {f.help && <p className="mt-1 text-xs text-zinc-500">{label(f.help, lang)}</p>}
      {f.sensitive && <p className="mt-1 text-xs text-zinc-400">🔒 chiffré</p>}
      {error && <p className="mt-1 text-xs text-rose-600">{error}</p>}
    </div>);
}
