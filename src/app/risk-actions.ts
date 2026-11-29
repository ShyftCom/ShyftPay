"use server";
import { redirect } from "next/navigation";
import { requireUser, requireStepUp } from "@/lib/auth";
import { q } from "@/lib/db";
import { takeCase, resolveCase, updateRule, addListEntry, removeListEntry, addRestriction, liftRestriction } from "@/lib/risk";
import { resolveScreening, screenOrg } from "@/lib/screening";
import { createRequest, completeRequest, addLegalHold, releaseLegalHold } from "@/lib/privacy";
import type { Perm } from "@/lib/rbac";

const enc = encodeURIComponent; const g = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
async function run(to: string, perm: Perm, fn: (u: { id: string; role: string }) => Promise<unknown>, ok: string, step = false) {
  const u = await requireUser("staff", perm); if (step) await requireStepUp(u);
  let m = ok; try { await fn(u); } catch (e) { m = (e as Error).message; }
  redirect(`${to}${to.includes("?") ? "&" : "?"}m=${enc(m)}`);
}
export async function takeRiskCase(id: string) { await run(`/admin/risk/${id}`, "risk:review", (u) => takeCase(u, id), "Dossier pris en charge"); }
export async function resolveRiskCase(id: string, fd: FormData) {
  const o = g(fd, "outcome"); const outcome = (["false_positive", "confirmed", "escalated"].includes(o) ? o : "false_positive") as "false_positive" | "confirmed" | "escalated";
  await run(`/admin/risk/${id}`, "risk:review", (u) => resolveCase(u, id, outcome, g(fd, "note"), g(fd, "str") || undefined), "Décision enregistrée", outcome !== "false_positive");
}
export async function restrictOrg(fd: FormData) {
  const kind = g(fd, "kind") === "payment_pause" ? "payment_pause" : "settlement_hold";
  await run("/admin/risk/rules", "risk:review", (u) => addRestriction(u, g(fd, "org"), kind, g(fd, "reason"), Number(g(fd, "days")) || undefined), "Restriction appliquée", true);
}
export async function liftOrgRestriction(id: string) { await run("/admin/risk/rules", "risk:review", (u) => liftRestriction(u, id), "Restriction levée", true); }
export async function saveRule(key: string, fd: FormData) {
  await run("/admin/risk/rules", "risk:configure", async (u) => {
    const params: Record<string, number> = {}; for (const [k, v] of fd.entries()) if (k.startsWith("p_")) params[k.slice(2)] = Number(v);
    await updateRule(u, key, { points: Number(g(fd, "points")), params, enabled: fd.get("enabled") === "on" });
  }, "Nouvelle version de la règle publiée", true);
}
export async function addList(fd: FormData) {
  await run("/admin/risk/rules", "risk:configure", (u) => addListEntry(u, g(fd, "kind") === "org" ? "org" : "email", g(fd, "value"), g(fd, "list") === "allow" ? "allow" : "block", g(fd, "reason"), Number(g(fd, "days")) || undefined), "Entrée ajoutée", true);
}
export async function removeList(id: string) { await run("/admin/risk/rules", "risk:configure", (u) => removeListEntry(u, id), "Entrée supprimée", true); }

export async function resolveScreeningAction(id: string, outcome: "false_positive" | "confirmed_match", fd: FormData) { await run("/admin/compliance", "compliance:review", (u) => resolveScreening(u, id, outcome, g(fd, "note")), "Résultat traité", true); }
export async function rescreen(orgId: string) {
  await run("/admin/compliance", "compliance:review", async (u) => { const c = (await q<{ answers: Record<string, unknown> }>("select answers from kyb_cases where org_id=$1", [orgId]))[0]; if (!c) throw new Error("Pas de dossier KYB"); await screenOrg(orgId, c.answers, u); }, "Screening relancé");
}
export async function newDataRequest(fd: FormData) { const t = g(fd, "type"); await run("/admin/compliance", "privacy:handle", (u) => createRequest(u, (["access", "correction", "erasure"].includes(t) ? t : "access") as "access", g(fd, "email"), g(fd, "notes")), "Demande enregistrée"); }
export async function finishRequest(id: string, outcome: "completed" | "rejected", fd: FormData) { await run("/admin/compliance", "privacy:handle", (u) => completeRequest(u, id, outcome, g(fd, "note")), "Demande clôturée", true); }
export async function newHold(fd: FormData) { await run("/admin/compliance", "privacy:handle", (u) => addLegalHold(u, g(fd, "kind") === "org" ? "org" : "email", g(fd, "value"), g(fd, "reason")), "Suspension légale ajoutée", true); }
export async function endHold(id: string) { await run("/admin/compliance", "privacy:handle", (u) => releaseLegalHold(u, id), "Suspension levée", true); }
