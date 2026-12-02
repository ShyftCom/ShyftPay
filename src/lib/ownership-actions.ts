"use server";
import { redirect } from "next/navigation";
import { requireUser, requireStepUp } from "./auth";
import { initiateTransfer, cancelTransfer, acceptTransfer, declineTransfer, OwnershipError } from "./ownership";
const go = (m: string, k = "m") => redirect(`/dashboard/ownership?${k}=${encodeURIComponent(m)}`);
const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); } catch (e) { if (e instanceof OwnershipError) go(e.message, "e"); throw e; } go(ok); };
export async function initiateAction(fd: FormData) { const u = await requireUser("merchant"); await requireStepUp(u); await run(() => initiateTransfer(u, String(fd.get("to") ?? ""), String(fd.get("password") ?? ""), String(fd.get("reason") ?? "")), "Demande envoyée : le membre doit accepter, puis un délai de sécurité s’applique"); }
export async function cancelOwnershipAction(fd: FormData) { const u = await requireUser("merchant"); await requireStepUp(u); await run(() => cancelTransfer(u, String(fd.get("id") ?? "")), "Transfert annulé"); }
export async function acceptOwnershipAction(fd: FormData) { const u = await requireUser("merchant"); await requireStepUp(u); await run(() => acceptTransfer(u, String(fd.get("id") ?? "")), "Accepté : le transfert prendra effet après le délai de sécurité"); }
export async function declineOwnershipAction(fd: FormData) { const u = await requireUser("merchant"); await run(() => declineTransfer(u, String(fd.get("id") ?? "")), "Demande refusée"); }
