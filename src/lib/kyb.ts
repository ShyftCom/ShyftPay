import { randomUUID } from "node:crypto";
import { q, withTx, type Tx } from "./db";
import { audit } from "./audit";
import { encrypt, decrypt, encryptFile, decryptFile, blindIndex } from "./crypto";
import { evaluate } from "./risk";
import { screenOrg, screeningBlockers } from "./screening";
import { notifyOrg } from "./notify";
import { putObject, getObject } from "./storage";
import { MAX_BYTES, sniff, scan, sha256, safeName } from "./scan";
import { DEFAULT_FORM, type Cond, type Field, type FormSchema, type L3 } from "./kyb-form";

export type Status = "draft" | "submitted" | "under_review" | "info_required" | "verified" | "rejected" | "restricted";
export type Case = { id: string; org_id: string; form_key: string; form_version: number; status: Status; answers: Record<string, unknown>; assigned_to: string | null; submitted_at: string | null; created_at: string };
export type Doc = { id: string; case_id: string; field_key: string; version: number; original_name: string; mime: string; size: number; status: "pending" | "approved" | "rejected"; reject_reason: string | null; scan_status: string; expires_on: string | null; created_at: string; storage_key: string; dek_enc: string };
type Actor = { id: string; role: string };
export const FORM_KEY = "kyb_default";
export const EDITABLE: Status[] = ["draft", "info_required"];
export const label = (l: L3, lang: string) => l[lang as keyof L3] || l.fr;

// ---------- forms (versioned) ----------
export async function ensureDefaultForm() {
  const has = await q("select 1 from form_definitions where key=$1", [FORM_KEY]);
  if (!has.length) await q("insert into form_definitions(key,version,schema,active,note) values($1,1,$2,true,'Formulaire par défaut')", [FORM_KEY, JSON.stringify(DEFAULT_FORM)]);
}
export async function loadForm(key: string, version?: number): Promise<{ version: number; schema: FormSchema }> {
  const r = (await q<{ version: number; schema: FormSchema }>(version ? "select version,schema from form_definitions where key=$1 and version=$2" : "select version,schema from form_definitions where key=$1 and active order by version desc limit 1", version ? [key, version] : [key]))[0];
  if (!r) throw new Error("Formulaire introuvable");
  const codes = (await q<{ code: string; name: string }>("select code,name from institutions order by name"));
  const schema: FormSchema = JSON.parse(JSON.stringify(r.schema));
  for (const s of schema.sections) for (const f of s.fields) if (f.optionsFrom === "institutions") f.options = codes.map((c) => ({ value: c.code, label: c.name }));
  return { version: r.version, schema };
}
/** Builder operations are copy-on-write: they publish a new version; cases already opened keep the version they started on. */
export async function publishVersion(actor: Actor, mutate: (s: FormSchema) => void, note: string) {
  return withTx(async (tx) => {
    const cur = (await q<{ version: number; schema: FormSchema }>("select version,schema from form_definitions where key=$1 and active order by version desc limit 1 for update", [FORM_KEY], tx))[0];
    const schema: FormSchema = JSON.parse(JSON.stringify(cur.schema)); mutate(schema);
    validateSchema(schema);
    const v = cur.version + 1;
    await q("update form_definitions set active=false where key=$1", [FORM_KEY], tx);
    await q("insert into form_definitions(key,version,schema,active,created_by,note) values($1,$2,$3,true,$4,$5)", [FORM_KEY, v, JSON.stringify(schema), actor.id, note], tx);
    await audit({ actorId: actor.id, role: actor.role, action: "kyb_form.published", resource: "form", resourceId: `${FORM_KEY}@${v}`, meta: { note } }, tx);
    return v;
  });
}
const KEY = /^[a-z][a-z0-9_]{1,40}$/;
export function validateSchema(s: FormSchema) {
  const keys = new Set<string>(), secs = new Set<string>();
  for (const sec of s.sections) {
    if (!KEY.test(sec.id) || secs.has(sec.id)) throw new Error(`Section invalide ou dupliquée : ${sec.id}`); secs.add(sec.id);
    for (const f of sec.fields) {
      if (!KEY.test(f.key) || keys.has(f.key)) throw new Error(`Champ invalide ou dupliqué : ${f.key}`); keys.add(f.key);
      if (!f.label?.fr?.trim()) throw new Error(`Libellé FR requis : ${f.key}`);
      if ((f.type === "select" || f.type === "multiselect") && !f.options?.length && !f.optionsFrom) throw new Error(`Options requises : ${f.key}`);
      if (f.validation?.pattern) { try { new RegExp(f.validation.pattern); } catch { throw new Error(`Expression régulière invalide : ${f.key}`); } if (f.validation.pattern.length > 200) throw new Error("Pattern trop long"); }
    }
  }
  for (const sec of s.sections) for (const f of sec.fields) if (f.showIf && !keys.has(f.showIf.field)) throw new Error(`Condition vers un champ inconnu : ${f.key}`);
}

// ---------- conditions & validation ----------
export function isVisible(f: Field, a: Record<string, unknown>): boolean {
  const c: Cond | undefined = f.showIf; if (!c) return true;
  const v = String(a[c.field] ?? "");
  if (c.equals !== undefined) return v === c.equals;
  if (c.notEquals !== undefined) return v !== c.notEquals;
  if (c.in) return c.in.includes(v);
  if (c.notIn) return !c.notIn.includes(v);
  return true;
}
const asText = (v: unknown) => (typeof v === "string" ? v : "");
export const isEnc = (v: unknown) => typeof v === "string" && v.startsWith("enc:");
export const plain = (v: unknown) => (isEnc(v) ? decrypt((v as string).slice(4)) : v);
export const mask = (v: unknown) => { const p = String(plain(v) ?? ""); return p.length > 4 ? "•".repeat(Math.min(12, p.length - 4)) + p.slice(-4) : "••••"; };

export function validateField(f: Field, raw: unknown, now = new Date()): string | null {
  const v = plain(raw); const empty = v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length) || v === false;
  if (empty) return f.required ? "Obligatoire" : null;
  const val = f.validation ?? {};
  switch (f.type) {
    case "text": case "textarea": {
      const s = asText(v); if (s.length > (val.maxLength ?? 2000)) return `Maximum ${val.maxLength ?? 2000} caractères`;
      if (val.minLength && s.length < val.minLength) return `Minimum ${val.minLength} caractères`;
      if (val.pattern && !new RegExp(val.pattern).test(s)) return val.patternMessage ?? "Format invalide"; return null;
    }
    case "number": { const n = Number(v); if (!Number.isFinite(n)) return "Nombre invalide"; if (val.min !== undefined && n < val.min) return `Minimum ${val.min}`; if (val.max !== undefined && n > val.max) return `Maximum ${val.max}`; return null; }
    case "date": {
      const s = asText(v); if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) return "Date invalide";
      if (val.minAge) { const lim = new Date(now); lim.setFullYear(lim.getFullYear() - val.minAge); if (new Date(s) > lim) return `Âge minimum : ${val.minAge} ans`; }
      return null;
    }
    case "select": return f.options?.some((o) => o.value === v) ? null : "Choix invalide";
    case "multiselect": return Array.isArray(v) && v.every((x) => f.options?.some((o) => o.value === x)) ? null : "Choix invalide";
    case "checkbox": return v === true ? null : "Obligatoire";
    default: return null;
  }
}
/** Extracts submitted values for one section; hidden fields are dropped; sensitive values are encrypted before storage. */
export function parseSection(schema: FormSchema, sectionId: string, fd: FormData, prior: Record<string, unknown>) {
  const sec = schema.sections.find((s) => s.id === sectionId); if (!sec) throw new Error("Étape inconnue");
  const next = { ...prior };
  for (const f of sec.fields) {
    if (f.type === "file") continue;
    let v: unknown;
    if (f.type === "checkbox") v = fd.get(f.key) === "on";
    else if (f.type === "multiselect") v = fd.getAll(f.key).map(String);
    else v = String(fd.get(f.key) ?? "").trim().slice(0, 2000);
    if (f.sensitive && typeof v === "string" && v) {
      const existing = prior[f.key];
      v = isEnc(existing) && v === mask(existing) ? existing : `enc:${encrypt(v)}`; // unchanged masked value keeps stored ciphertext
    }
    next[f.key] = v;
  }
  for (const s of schema.sections) for (const f of s.fields) if (!isVisible(f, next)) delete next[f.key]; // never keep answers to hidden questions
  return next;
}
export function validateAll(schema: FormSchema, a: Record<string, unknown>, docs: Doc[], mode: "submit" | "verify" = "submit", sectionId?: string, now = new Date()) {
  const errors: Record<string, string> = {}; const latest = new Map(docs.map((d) => [d.field_key, d]));
  for (const sec of schema.sections) {
    if (sectionId && sec.id !== sectionId) continue;
    for (const f of sec.fields) {
      if (!isVisible(f, a)) continue;
      if (f.type === "file") {
        const d = latest.get(f.key);
        if (!d) { if (f.required) errors[f.key] = "Document requis"; continue; }
        if (d.scan_status !== "clean") errors[f.key] = "Fichier mis en quarantaine";
        else if (d.status === "rejected") errors[f.key] = `Document rejeté${d.reject_reason ? ` : ${d.reject_reason}` : ""}`;
        else if (d.expires_on && new Date(d.expires_on) < now) errors[f.key] = "Document expiré";
        else if (mode === "verify" && d.status !== "approved" && f.required) errors[f.key] = "Document non approuvé";
        continue;
      }
      const e = validateField(f, a[f.key], now); if (e) errors[f.key] = e;
    }
  }
  return errors;
}

// ---------- cases ----------
export const getCaseByOrg = async (orgId: string) => (await q<Case>("select * from kyb_cases where org_id=$1", [orgId]))[0] ?? null;
export const latestDocs = (caseId: string, tx?: Tx) => q<Doc>("select distinct on (field_key) * from kyb_documents where case_id=$1 order by field_key, version desc", [caseId], tx);
export async function addEvent(caseId: string, kind: string, body: string | null, actor: { id?: string; role?: string } | null, visible: boolean, tx?: Tx) {
  await q("insert into kyb_events(case_id,kind,body,actor_id,actor_role,visible_to_merchant) values($1,$2,$3,$4,$5,$6)", [caseId, kind, body, actor?.id ?? null, actor?.role ?? null, visible], tx);
}
export async function startCase(orgId: string, actor: Actor) {
  const f = await loadForm(FORM_KEY);
  const r = await q<{ id: string }>("insert into kyb_cases(org_id,form_key,form_version) values($1,$2,$3) on conflict (org_id) do nothing returning id", [orgId, FORM_KEY, f.version]);
  if (r[0]) { await addEvent(r[0].id, "status", "Dossier créé", actor, true); await audit({ actorId: actor.id, role: actor.role, action: "kyb.case_created", resource: "kyb_case", resourceId: r[0].id }); }
}
export async function saveSection(c: Case, actor: Actor, sectionId: string, fd: FormData) {
  if (!EDITABLE.includes(c.status)) throw new Error("Dossier non modifiable");
  const { schema } = await loadForm(c.form_key, c.form_version);
  const next = parseSection(schema, sectionId, fd, c.answers);
  const errors = validateAll(schema, next, await latestDocs(c.id), "submit", sectionId);
  const fileErrs = Object.keys(errors).filter((k) => schema.sections.find((s) => s.id === sectionId)?.fields.find((f) => f.key === k)?.type === "file");
  await q("update kyb_cases set answers=$2, updated_at=now() where id=$1", [c.id, JSON.stringify(next)]); // drafts persist even if incomplete
  for (const k of ["nif", "nis", "rc_number", "rib"]) { const v = next[k]; if (v) await q("insert into kyb_identifiers(org_id,field_key,hash) values($1,$2,$3) on conflict (org_id,field_key) do update set hash=excluded.hash", [c.org_id, k, blindIndex(k, String(plain(v)))]); else await q("delete from kyb_identifiers where org_id=$1 and field_key=$2", [c.org_id, k]); }
  return { errors: Object.fromEntries(Object.entries(errors).filter(([k]) => !fileErrs.includes(k) || true)) };
}
const SYNC: Record<Status, string> = { draft: "draft", info_required: "draft", submitted: "submitted", under_review: "submitted", verified: "verified", rejected: "rejected", restricted: "restricted" };
async function setStatus(tx: Tx, c: { id: string; org_id: string }, to: Status) {
  await q("update kyb_cases set status=$2, updated_at=now(), decided_at = case when $2 in ('verified','rejected','restricted') then now() else decided_at end where id=$1", [c.id, to], tx);
  await q("update organizations set status=$2 where id=$1", [c.org_id, SYNC[to]], tx);
}
export async function submitCase(c: Case, actor: Actor) {
  if (!EDITABLE.includes(c.status)) throw new Error("Dossier déjà soumis");
  const { schema } = await loadForm(c.form_key, c.form_version);
  const errors = validateAll(schema, c.answers, await latestDocs(c.id), "submit");
  if (Object.keys(errors).length) throw new Error(`Dossier incomplet : ${Object.keys(errors).length} champ(s) à corriger`);
  const open = await q("select 1 from kyb_requests where case_id=$1 and status='open'", [c.id]);
  if (open.length) throw new Error("Des documents demandés par l’équipe de vérification sont en attente");
  await withTx(async (tx) => {
    await setStatus(tx, c, "submitted"); await q("update kyb_cases set submitted_at=now() where id=$1", [c.id], tx);
    await addEvent(c.id, "status", "Dossier soumis", actor, true, tx);
    await audit({ actorId: actor.id, role: actor.role, action: "kyb.submitted", resource: "kyb_case", resourceId: c.id }, tx);
    await evaluate({ type: "kyb", id: c.id, orgId: c.org_id }, tx); // duplicate-identity check; may open a compliance case
  });
  await screenOrg(c.org_id, c.answers, actor); // sanctions/PEP screening via the configured provider (never auto-"clear" without one)
}

// ---------- documents ----------
export async function addDocument(c: Case, actor: Actor, fieldKey: string, file: { name: string; data: Buffer }, expiresOn?: string | null) {
  if (!EDITABLE.includes(c.status)) throw new Error("Dossier non modifiable");
  const { schema } = await loadForm(c.form_key, c.form_version);
  const reqMatch = /^req:([0-9a-f-]{36})$/.exec(fieldKey); let field: Field | undefined;
  if (reqMatch) { const r = await q("select 1 from kyb_requests where id=$1 and case_id=$2 and status='open'", [reqMatch[1], c.id]); if (!r.length) throw new Error("Demande introuvable"); }
  else { field = schema.sections.flatMap((s) => s.fields).find((f) => f.key === fieldKey && f.type === "file"); if (!field || !isVisible(field, c.answers)) throw new Error("Champ document inconnu"); }
  if (file.data.length === 0) throw new Error("Fichier vide"); if (file.data.length > MAX_BYTES) throw new Error("Fichier trop volumineux (5 Mo max)");
  const kind = sniff(file.data); if (!kind) throw new Error("Type de fichier non autorisé (PDF, PNG ou JPEG)");
  let exp: string | null = null;
  if (expiresOn) { if (!/^\d{4}-\d{2}-\d{2}$/.test(expiresOn) || Number.isNaN(Date.parse(expiresOn))) throw new Error("Date d’expiration invalide"); exp = expiresOn; }
  if (field?.expires && (!exp || new Date(exp) < new Date())) throw new Error("Date d’expiration valide requise pour ce document");
  const sc = await scan(file.data, kind.mime); const key = randomUUID(); const { blob, dekEnc } = encryptFile(file.data); await putObject(key, blob);
  const res = await withTx(async (tx) => {
    const ver = Number((await q<{ v: string }>("select coalesce(max(version),0)+1 v from kyb_documents where case_id=$1 and field_key=$2", [c.id, fieldKey], tx))[0].v);
    const id = (await q<{ id: string }>("insert into kyb_documents(case_id,field_key,version,original_name,mime,size,sha256,storage_key,dek_enc,scan_status,expires_on,uploaded_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id",
      [c.id, fieldKey, ver, `${safeName(file.name.replace(/\.[^.]*$/, ""))}.${kind.ext}`, kind.mime, file.data.length, sha256(file.data), key, dekEnc, sc.clean ? "clean" : "quarantined", exp, actor.id], tx))[0].id;
    if (reqMatch && sc.clean) await q("update kyb_requests set status='fulfilled' where id=$1", [reqMatch[1]], tx);
    await addEvent(c.id, "document", `Document ${fieldKey} v${ver} ${sc.clean ? "déposé" : "mis en quarantaine"}`, actor, true, tx);
    await audit({ actorId: actor.id, role: actor.role, action: sc.clean ? "kyb.document_uploaded" : "kyb.document_quarantined", resource: "kyb_document", resourceId: id, meta: { field: fieldKey, reason: sc.reason } }, tx);
    return id;
  });
  if (!sc.clean) throw new Error(`Fichier refusé par l’analyse de sécurité (${sc.reason})`); // recorded (quarantined) before refusing
  return res;
}
export async function readDocument(user: { id: string; role: string; kind: string; org_id: string | null }, docId: string) {
  const d = (await q<Doc & { org_id: string }>("select d.*,c.org_id from kyb_documents d join kyb_cases c on c.id=d.case_id where d.id=$1", [docId]))[0];
  if (!d) return null;
  const allowed = user.kind === "staff" ? (await import("./rbac")).can(user.role, "kyb:review") : user.org_id === d.org_id;
  if (!allowed) return null; // same response as missing: no existence oracle
  if (d.scan_status !== "clean") throw new Error("Fichier en quarantaine");
  await audit({ actorId: user.id, role: user.role, action: "kyb.document_accessed", resource: "kyb_document", resourceId: d.id, meta: { field: d.field_key } });
  return { doc: d, data: decryptFile(await getObject(d.storage_key), d.dek_enc) };
}

// ---------- review ----------
const MOVES: Record<Status, Status[]> = { draft: [], submitted: ["under_review", "info_required", "rejected"], under_review: ["verified", "rejected", "restricted", "info_required"], info_required: [], verified: ["restricted"], rejected: [], restricted: ["under_review"] };
export async function assignToMe(c: Case, actor: Actor) {
  if (c.status !== "submitted") throw new Error("Dossier non en attente");
  await withTx(async (tx) => { await setStatus(tx, c, "under_review"); await q("update kyb_cases set assigned_to=$2 where id=$1", [c.id, actor.id], tx); await addEvent(c.id, "status", "Prise en charge par un vérificateur", actor, true, tx); await audit({ actorId: actor.id, role: actor.role, action: "kyb.assigned", resource: "kyb_case", resourceId: c.id }, tx); });
}
export async function reviewDocument(actor: Actor, docId: string, approve: boolean, reason?: string) {
  if (!approve && (!reason || reason.trim().length < 3)) throw new Error("Motif de rejet requis");
  const d = (await q<{ case_id: string; status: string; field_key: string; cstatus: Status }>("select d.case_id,d.status,d.field_key,c.status cstatus from kyb_documents d join kyb_cases c on c.id=d.case_id where d.id=$1", [docId]))[0];
  if (!d) throw new Error("Document introuvable"); if (d.cstatus !== "under_review") throw new Error("Le dossier doit être en cours d’examen");
  const latest = (await q<{ id: string }>("select id from kyb_documents where case_id=$1 and field_key=$2 order by version desc limit 1", [d.case_id, d.field_key]))[0];
  if (latest.id !== docId) throw new Error("Seule la dernière version peut être évaluée");
  await withTx(async (tx) => {
    await q("update kyb_documents set status=$2, reject_reason=$3, reviewed_by=$4, reviewed_at=now() where id=$1", [docId, approve ? "approved" : "rejected", approve ? null : reason!.trim(), actor.id], tx);
    await addEvent(d.case_id, "doc_review", `${d.field_key} : ${approve ? "approuvé" : `rejeté (${reason})`}`, actor, true, tx);
    await audit({ actorId: actor.id, role: actor.role, action: approve ? "kyb.document_approved" : "kyb.document_rejected", resource: "kyb_document", resourceId: docId }, tx);
  });
}
export async function requestDocument(actor: Actor, c: Case, text: string, note?: string) {
  if (!["submitted", "under_review", "info_required"].includes(c.status)) throw new Error("Dossier non éligible");
  if (text.trim().length < 3 || text.length > 150) throw new Error("Libellé invalide");
  await withTx(async (tx) => {
    await q("insert into kyb_requests(case_id,label,note,created_by) values($1,$2,$3,$4)", [c.id, text.trim(), note?.slice(0, 500) ?? null, actor.id], tx);
    if (c.status !== "info_required") await setStatus(tx, c, "info_required");
    await addEvent(c.id, "info_request", `Document demandé : ${text.trim()}`, actor, true, tx);
    await notifyOrg(c.org_id, { category: "account", template: "kyb_info_request", data: { label: text.trim() }, url: "/dashboard/onboarding", dedupeKey: `kyb-req:${c.id}:${Date.now()}`, inApp: { title: "Document demandé", body: text.trim() } }, tx);
    await audit({ actorId: actor.id, role: actor.role, action: "kyb.info_requested", resource: "kyb_case", resourceId: c.id }, tx);
  });
}
export async function addNote(actor: Actor, caseId: string, body: string) {
  if (!body.trim() || body.length > 2000) throw new Error("Note invalide");
  await addEvent(caseId, "note", body.trim(), actor, false); // internal: never shown to the merchant
}
export async function decide(actor: Actor, c: Case, to: Status, note: string) {
  if (!MOVES[c.status]?.includes(to)) throw new Error(`Transition impossible : ${c.status} → ${to}`);
  if (note.trim().length < 3) throw new Error("Une justification est requise");
  if (to === "verified") {
    const { schema } = await loadForm(c.form_key, c.form_version);
    const errors = validateAll(schema, c.answers, await latestDocs(c.id), "verify");
    if (Object.keys(errors).length) throw new Error(`Vérification impossible : ${Object.entries(errors).map(([k, v]) => `${k} (${v})`).join(", ")}`);
    if ((await q("select 1 from kyb_requests where case_id=$1 and status='open'", [c.id])).length) throw new Error("Demandes de documents en attente");
    if ((await q("select 1 from risk_cases where subject_type='kyb' and subject_id=$1 and status in ('open','in_review','escalated')", [c.id])).length) throw new Error("Un dossier de conformité est ouvert pour ce marchand");
    const req = (await q<{ enabled: boolean }>("select enabled from feature_flags where key='sanctions_screening_required'"))[0]?.enabled ?? false;
    const blockers = await screeningBlockers(c.org_id, req); if (blockers.length) throw new Error(`Screening : ${blockers.join(", ")}`);
  }
  await withTx(async (tx) => {
    await setStatus(tx, c, to);
    await addEvent(c.id, "decision", `${to} — ${note.trim()}`, actor, true, tx); // append-only history; earlier decisions are never overwritten
    const biz = (await q<{ name: string }>("select name from organizations where id=$1", [c.org_id], tx))[0]?.name ?? "";
    await notifyOrg(c.org_id, { category: "account", template: "kyb_status", data: { business: biz, status: to, note: "" }, url: "/dashboard/onboarding", dedupeKey: `kyb-status:${c.id}:${to}:${Date.now()}`, inApp: { title: `Vérification : ${to}` } }, tx); // note deliberately omitted (no tipping-off)
    await audit({ actorId: actor.id, role: actor.role, action: `kyb.${to}`, resource: "kyb_case", resourceId: c.id, meta: { note } }, tx);
  });
}
export const expiringDocs = (days = 30) => q<{ case_id: string; field_key: string; expires_on: string; org: string }>(
  "select d.case_id,d.field_key,d.expires_on,o.name org from (select distinct on (case_id,field_key) * from kyb_documents order by case_id,field_key,version desc) d join kyb_cases c on c.id=d.case_id join organizations o on o.id=c.org_id where d.expires_on is not null and d.expires_on < current_date + make_interval(days=>$1) order by d.expires_on", [days]);
