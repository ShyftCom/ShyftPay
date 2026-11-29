"use server";
import { redirect } from "next/navigation";
import { requireUser, getUser } from "@/lib/auth";
import { takeTicket, assignTicket, setStatus, setPriority, setDepartment, escalate, closeByRequester, rate, loadByToken, saveCanned, toggleCanned, setSla, type Status, type Priority, type Viewer } from "@/lib/support";

const enc = encodeURIComponent; const g = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
async function staff(to: string, fn: (u: { id: string; role: string }) => Promise<unknown>, ok: string) {
  const u = await requireUser("staff", "support:handle"); let m = ok; try { await fn(u); } catch (e) { m = (e as Error).message; } redirect(`${to}${to.includes("?") ? "&" : "?"}m=${enc(m)}`);
}
export async function takeAction(id: string) { await staff(`/admin/support/${id}`, (u) => takeTicket(u, id), "Ticket pris en charge"); }
export async function assignAction(id: string, fd: FormData) { await staff(`/admin/support/${id}`, (u) => assignTicket(u, id, g(fd, "agent") || null), "Assignation mise à jour"); }
export async function statusAction(id: string, fd: FormData) { await staff(`/admin/support/${id}`, (u) => setStatus(u, id, g(fd, "status") as Status), "Statut mis à jour"); }
export async function priorityAction(id: string, fd: FormData) { await staff(`/admin/support/${id}`, (u) => setPriority(u, id, g(fd, "priority") as Priority), "Priorité mise à jour"); }
export async function deptAction(id: string, fd: FormData) { await staff(`/admin/support/${id}`, (u) => setDepartment(u, id, g(fd, "dept")), "Département mis à jour"); }
export async function escalateAction(id: string, fd: FormData) { await staff(`/admin/support/${id}`, (u) => escalate(u, id, g(fd, "reason")), "Ticket escaladé"); }
export async function cannedSave(fd: FormData) { await staff("/admin/support/settings", (u) => saveCanned(u, { id: g(fd, "id") || undefined, title: g(fd, "title"), body: g(fd, "body"), department: g(fd, "dept") || null }), "Réponse enregistrée"); }
export async function cannedToggle(id: string) { await staff("/admin/support/settings", (u) => toggleCanned(u, id), "Réponse mise à jour"); }
export async function slaSave(fd: FormData) { await staff("/admin/support/settings", (u) => setSla(u, g(fd, "priority") as Priority, Number(g(fd, "first")), Number(g(fd, "res"))), "Politique SLA enregistrée"); }

async function requesterViewer(id: string, token?: string): Promise<{ v: Viewer; back: string }> {
  if (token) { const t = await loadByToken(token); if (t && t.id === id) return { v: { kind: "token", token }, back: `/support/t/${token}` }; }
  const u = await getUser(); if (u?.kind === "merchant" && u.org_id) return { v: { kind: "merchant", id: u.id, role: u.role, orgId: u.org_id }, back: `/dashboard/support/${id}` };
  redirect("/support");
}
export async function closeAction(id: string, token: string | undefined) { const { v, back } = await requesterViewer(id, token); let m = "Demande clôturée"; try { await closeByRequester(v, id); } catch (e) { m = (e as Error).message; } redirect(`${back}?m=${enc(m)}`); }
export async function rateAction(id: string, token: string | undefined, fd: FormData) { const { v, back } = await requesterViewer(id, token); let m = "Merci pour votre avis !"; try { await rate(v, id, Number(g(fd, "score")), g(fd, "comment")); } catch (e) { m = (e as Error).message; } redirect(`${back}?m=${enc(m)}`); }
