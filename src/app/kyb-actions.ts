"use server";
import { redirect } from "next/navigation";
import { requireUser, requireStepUp } from "@/lib/auth";
import { q } from "@/lib/db";
import { audit } from "@/lib/audit";
import { addNote, assignToMe, decide, getCaseByOrg, publishVersion, requestDocument, reviewDocument, saveSection, startCase, submitCase, loadForm, validateSchema, type Case, type Status } from "@/lib/kyb";
import type { Field } from "@/lib/kyb-form";

const enc = encodeURIComponent;
async function merchantCase() { const u = await requireUser("merchant", "kyb:submit"); const c = await getCaseByOrg(u.org_id!); return { u, c }; }
async function run(to: string, fn: () => Promise<unknown>, ok: string) { let m = ok; try { await fn(); } catch (e) { m = (e as Error).message; } redirect(`${to}${to.includes("?") ? "&" : "?"}m=${enc(m)}`); }

export async function startOnboarding() { const u = await requireUser("merchant", "kyb:submit"); await startCase(u.org_id!, u); redirect("/dashboard/onboarding"); }
export async function saveStep(sectionId: string, index: number, dir: "stay" | "next", fd: FormData) {
  const { u, c } = await merchantCase(); if (!c) redirect("/dashboard/onboarding");
  let m = "Enregistré"; let go = index;
  try {
    const r = await saveSection(c, u, sectionId, fd);
    const n = Object.keys(r.errors).filter((k) => !k.startsWith("doc_")).length;
    if (dir === "next") { if (n) m = `${n} champ(s) à corriger`; else go = index + 1; }
  } catch (e) { m = (e as Error).message; }
  redirect(`/dashboard/onboarding?step=${go}&m=${enc(m)}`);
}
export async function submitOnboarding() { const { u, c } = await merchantCase(); await run("/dashboard/onboarding?step=99", async () => { if (!c) throw new Error("Dossier introuvable"); await submitCase(c, u); }, "Dossier soumis pour vérification"); }

// ----- staff review -----
async function staffCase(id: string) {
  const u = await requireUser("staff", "kyb:review"); if (!/^[0-9a-f-]{36}$/.test(id)) redirect("/admin/kyb");
  const c = (await q<Case>("select * from kyb_cases where id=$1", [id]))[0]; if (!c) redirect("/admin/kyb"); return { u, c };
}
export async function takeCase(id: string) { const { u, c } = await staffCase(id); await run(`/admin/kyb/${id}`, () => assignToMe(c, u), "Dossier pris en charge"); }
export async function reviewDoc(caseId: string, docId: string, approve: boolean, fd: FormData) {
  const { u } = await staffCase(caseId); await requireStepUp(u);
  await run(`/admin/kyb/${caseId}`, () => reviewDocument(u, docId, approve, String(fd.get("reason") ?? "")), approve ? "Document approuvé" : "Document rejeté");
}
export async function requestDoc(caseId: string, fd: FormData) { const { u, c } = await staffCase(caseId); await run(`/admin/kyb/${caseId}`, () => requestDocument(u, c, String(fd.get("label") ?? ""), String(fd.get("note") ?? "")), "Demande envoyée au marchand"); }
export async function noteCase(caseId: string, fd: FormData) { const { u } = await staffCase(caseId); await run(`/admin/kyb/${caseId}`, () => addNote(u, caseId, String(fd.get("body") ?? "")), "Note interne ajoutée"); }
export async function decideCase(caseId: string, to: string, fd: FormData) {
  const { u, c } = await staffCase(caseId); await requireStepUp(u);
  await run(`/admin/kyb/${caseId}`, () => decide(u, c, to as Status, String(fd.get("note") ?? "")), `Décision : ${to}`);
}

// ----- form builder (versioned, no code changes) -----
async function builder() { const u = await requireUser("staff", "kyb:configure"); await requireStepUp(u); return u; }
export async function addFieldAction(fd: FormData) {
  const u = await builder(); const g = (k: string) => String(fd.get(k) ?? "").trim();
  await run("/admin/forms", async () => {
    const type = g("type") as Field["type"];
    const f: Field = { key: g("key"), type, required: fd.get("required") === "on", sensitive: fd.get("sensitive") === "on" || undefined, expires: type === "file" && fd.get("expires") === "on" ? true : undefined,
      label: { fr: g("label_fr"), en: g("label_en") || g("label_fr"), ar: g("label_ar") || g("label_fr") } };
    if (type === "select" || type === "multiselect") f.options = g("options").split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const [v, ...r] = l.split("|"); return { value: v.trim(), label: (r.join("|") || v).trim() }; });
    if (g("pattern")) f.validation = { pattern: g("pattern"), patternMessage: g("pattern_msg") || undefined };
    if (g("show_field")) f.showIf = g("show_in") ? { field: g("show_field"), in: g("show_in").split(",").map((x) => x.trim()) } : { field: g("show_field"), equals: g("show_equals") };
    await publishVersion(u, (s) => { const sec = s.sections.find((x) => x.id === g("section")); if (!sec) throw new Error("Section inconnue"); sec.fields.push(f); }, `Ajout du champ ${f.key}`);
  }, "Nouvelle version publiée");
}
export async function removeFieldAction(key: string) { const u = await builder(); await run("/admin/forms", () => publishVersion(u, (s) => { for (const sec of s.sections) sec.fields = sec.fields.filter((f) => f.key !== key); }, `Retrait du champ ${key}`), "Nouvelle version publiée"); }
export async function toggleRequiredAction(key: string) { const u = await builder(); await run("/admin/forms", () => publishVersion(u, (s) => { for (const f of s.sections.flatMap((x) => x.fields)) if (f.key === key) f.required = !f.required; }, `Obligatoire basculé : ${key}`), "Nouvelle version publiée"); }
export async function addSectionAction(fd: FormData) {
  const u = await builder(); const g = (k: string) => String(fd.get(k) ?? "").trim();
  await run("/admin/forms", () => publishVersion(u, (s) => { s.sections.push({ id: g("id"), title: { fr: g("fr"), en: g("en") || g("fr"), ar: g("ar") || g("fr") }, fields: [] }); }, `Ajout de la section ${g("id")}`), "Nouvelle version publiée");
}
void audit; void loadForm; void validateSchema;
