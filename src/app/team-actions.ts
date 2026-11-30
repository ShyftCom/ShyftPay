"use server";
import { redirect } from "next/navigation";
import { requireUser, createSession } from "@/lib/auth";
import { getLang } from "@/lib/i18n";
import { inviteMember, revokeInvite, changeRole, removeMember, reactivateMember, acceptInvite, TeamError } from "@/lib/team";
const msg = (e: unknown) => encodeURIComponent(e instanceof TeamError ? e.message : "Erreur inattendue");
const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); } catch (e) { if (!(e instanceof TeamError)) throw e; redirect(`/dashboard/team?e=${msg(e)}`); } redirect(`/dashboard/team?ok=${ok}`); };
const actor = async () => { const u = await requireUser("merchant", "team:manage"); return { id: u.id, role: u.role, org_id: u.org_id, name: u.name }; };
export async function inviteAction(fd: FormData) { const a = await actor(), lang = await getLang(); await run(() => inviteMember(a, String(fd.get("email") ?? ""), String(fd.get("role") ?? ""), lang), "invited"); }
export async function revokeAction(fd: FormData) { const a = await actor(); await run(() => revokeInvite(a, String(fd.get("id"))), "revoked"); }
export async function roleAction(fd: FormData) { const a = await actor(); await run(() => changeRole(a, String(fd.get("id")), String(fd.get("role"))), "role"); }
export async function removeAction(fd: FormData) { const a = await actor(); await run(() => removeMember(a, String(fd.get("id"))), "removed"); }
export async function reactivateAction(fd: FormData) { const a = await actor(); await run(() => reactivateMember(a, String(fd.get("id"))), "reactivated"); }
export async function acceptAction(fd: FormData) {
  const token = String(fd.get("token") ?? ""); let uid: string;
  try { uid = await acceptInvite(token, String(fd.get("name") ?? ""), String(fd.get("password") ?? "")); }
  catch (e) { if (!(e instanceof TeamError)) throw e; redirect(`/invite/${/^[0-9a-f]{64}$/.test(token) ? token : "x"}?e=${msg(e)}`); }
  await createSession(uid); redirect("/dashboard");
}
