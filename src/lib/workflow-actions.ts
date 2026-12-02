"use server";
import { redirect } from "next/navigation";
import { requireUser, requireStepUp } from "./auth";
import { cancelWorkflow, retryWorkflow, resumeJob } from "./workflow";
export async function retryRunAction(fd: FormData) {
  const u = await requireUser("staff", "workflows:manage"); await requireStepUp(u); const id = String(fd.get("id") ?? "");
  const ok = /^[0-9a-f-]{36}$/.test(id) && await retryWorkflow(id, u);
  redirect(`/admin/workflows/${id}?m=${encodeURIComponent(ok ? "Relancé" : "Impossible : seuls les runs en échec peuvent être relancés")}`);
}
export async function cancelRunAction(fd: FormData) {
  const u = await requireUser("staff", "workflows:manage"); await requireStepUp(u); const id = String(fd.get("id") ?? "");
  const ok = /^[0-9a-f-]{36}$/.test(id) && await cancelWorkflow(id, String(fd.get("reason") ?? "operator").slice(0, 200) || "operator", u);
  redirect(`/admin/workflows/${id}?m=${encodeURIComponent(ok ? "Annulé" : "Impossible : run déjà terminé")}`);
}
export async function resumeRunAction(fd: FormData) {
  const u = await requireUser("staff", "workflows:manage"); await requireStepUp(u); const id = String(fd.get("id") ?? "");
  const ok = /^[0-9a-f-]{36}$/.test(id) && await resumeJob(id, u);
  redirect(`/admin/workflows/${id}?m=${encodeURIComponent(ok ? "Tâche reprise" : "Impossible : seules les tâches récurrentes annulées peuvent être reprises")}`);
}
