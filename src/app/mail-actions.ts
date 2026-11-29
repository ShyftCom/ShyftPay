"use server";
import { redirect } from "next/navigation";
import { requireUser, getUser } from "@/lib/auth";
import { requestReset, resetPassword, verifyEmail, sendVerification } from "@/lib/authmail";
import { unsubscribe } from "@/lib/marketing";
import { addContacts, createList, createCampaign, sendCampaign, sendTest } from "@/lib/marketing";
import { retryMessage, suppress, unsuppress, checkDomain } from "@/lib/mail";
import { markRead, setPref } from "@/lib/notify";
import type { Perm } from "@/lib/rbac";

const enc = encodeURIComponent; const g = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
export async function forgot(fd: FormData) { await requestReset(g(fd, "email")); redirect("/forgot?sent=1"); }
export async function doReset(token: string, fd: FormData) {
  try { await resetPassword(token, String(fd.get("password") ?? "")); } catch (e) { redirect(`/reset/${token}?e=${enc((e as Error).message)}`); }
  redirect("/login?e=" + enc("Mot de passe modifié. Reconnectez-vous."));
}
export async function doVerify(token: string) { let ok = true; try { await verifyEmail(token); } catch { ok = false; } redirect(`/verify/${token}?${ok ? "done=1" : "bad=1"}`); }
export async function resendVerification() { const u = await getUser(); if (u) await sendVerification(u.id); redirect("/dashboard?m=" + enc("Email de confirmation renvoyé")); }
export async function doUnsubscribe(token: string) { let ok = true; try { await unsubscribe(token); } catch { ok = false; } redirect(`/unsubscribe/${token}?${ok ? "done=1" : "bad=1"}`); }

export async function readAll() { const u = await requireUser(); await markRead(u.id); redirect("/notifications"); }
export async function prefAction(cat: string, on: boolean) { const u = await requireUser(); let m = "Préférence enregistrée"; try { await setPref(u.id, cat, on); } catch (e) { m = (e as Error).message; } redirect(`/notifications?m=${enc(m)}`); }

// ----- staff email admin -----
async function staff(perm: Perm, fn: (u: { id: string; role: string }) => Promise<unknown>, ok: string, to = "/admin/email") {
  const u = await requireUser("staff", perm); let m = ok; try { await fn(u); } catch (e) { m = (e as Error).message; } redirect(`${to}?m=${enc(m)}`);
}
export async function retryMail(id: string) { await staff("email:manage", (u) => retryMessage(u.id, id), "Message remis en file"); }
export async function addSuppression(fd: FormData) { await staff("email:manage", (u) => suppress(g(fd, "email"), g(fd, "scope") === "marketing" ? "marketing" : "all", `manual:${g(fd, "reason") || "admin"}`, u.id), "Adresse supprimée des envois"); }
export async function removeSuppression(email: string, scope: string) { await staff("email:manage", (u) => unsuppress(u.id, email, scope), "Suppression levée"); }
export async function domainCheck(fd: FormData) {
  const u = await requireUser("staff", "email:manage"); let m = "";
  try { const r = await checkDomain(g(fd, "domain"), g(fd, "selector") || undefined, g(fd, "include") || undefined); m = `${r.domain} — SPF: ${r.spf ? "ok" : "absent"}${r.spfIncludesProvider === null ? "" : ` (fournisseur ${r.spfIncludesProvider ? "inclus" : "non inclus"})`} · DKIM: ${r.dkim === null ? "sélecteur non fourni" : r.dkim ? "ok" : "absent"} · DMARC: ${r.dmarc ?? "absent"}`; } catch (e) { m = (e as Error).message; }
  void u; redirect(`/admin/email?m=${enc(m)}`);
}

// ----- merchant marketing -----
async function merch(fn: (u: { id: string; role: string; org_id: string }) => Promise<string | void>, ok: string, to = "/dashboard/marketing") {
  const u = await requireUser("merchant", "marketing:manage"); let m = ok; let dest = to; try { const r = await fn({ id: u.id, role: u.role, org_id: u.org_id! }); if (typeof r === "string") dest = r; } catch (e) { m = (e as Error).message; }
  redirect(`${dest}${dest.includes("?") ? "&" : "?"}m=${enc(m)}`);
}
export async function importContacts(fd: FormData) { await merch(async (u) => { const r = await addContacts(u.org_id, u, g(fd, "emails"), fd.get("attest") === "on", g(fd, "list") || undefined); return `/dashboard/marketing?m=${enc(`${r.added} ajouté(s), ${r.skipped} ignoré(s)`)}`; }, ""); }
export async function newList(fd: FormData) { await merch(async (u) => { await createList(u.org_id, g(fd, "name")); }, "Liste créée"); }
export async function newCampaign(fd: FormData) { await merch(async (u) => { const id = await createCampaign(u.org_id, u, { name: g(fd, "name"), subject: g(fd, "subject"), body: g(fd, "body"), listId: g(fd, "list") || undefined, postalAddress: g(fd, "address"), replyTo: g(fd, "reply") || undefined }); return `/dashboard/marketing/${id}`; }, "Campagne créée"); }
export async function testCampaign(id: string, fd: FormData) { await merch(async (u) => { await sendTest(u.org_id, u, id, g(fd, "to")); }, "Email de test mis en file", `/dashboard/marketing/${id}`); }
export async function launchCampaign(id: string) { await merch(async (u) => { const r = await sendCampaign(u.org_id, u, id); return `/dashboard/marketing/${id}?m=${enc(`${r.queued} email(s) mis en file`)}`; }, "", `/dashboard/marketing/${id}`); }
