"use server";
import { redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import { requireUser, requireStepUp } from "@/lib/auth";
import type { Perm } from "@/lib/rbac";
import { can } from "@/lib/rbac";
import { q } from "@/lib/db";
import { toMinor } from "@/lib/commerce";
import { linkAccount, verifyAccount, setDefaultAccount, syncAccount, disableAccount, createBeneficiary, approveBeneficiary, updateBeneficiary, disableBeneficiary, createSubAccount, setInstitution, setLimits } from "@/lib/banking";
import { createTransfer, approveTransfer, cancelTransfer, reconcileTransfer, recoverTransfer, runTransferJobs } from "@/lib/transfers";
import { requestCard, approveCard, rejectCard, setCardStatus, replaceCard, updateLimits, authorize, startReveal, activatePhysical } from "@/lib/cards";
import type { SecretState } from "./dev-actions";

const enc = encodeURIComponent; const g = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const money = (fd: FormData, k: string) => (g(fd, k) ? toMinor(g(fd, k)) : null);
async function mrun(perm: Perm, to: string, fn: (u: { id: string; role: string; org_id: string }) => Promise<string | void>, ok: string, step = false) {
  const u = await requireUser("merchant", perm); if (step) await requireStepUp(u);
  let m = ok; let dest = to; try { const r = await fn({ id: u.id, role: u.role, org_id: u.org_id! }); if (typeof r === "string") { dest = r; m = ""; } } catch (e) { m = (e as Error).message; }
  redirect(m ? `${dest}${dest.includes("?") ? "&" : "?"}m=${enc(m)}` : dest);
}
const A = "/dashboard/accounts", T = "/dashboard/transfers", C = "/dashboard/cards";

// ----- accounts -----
export async function linkAccountAction(_p: SecretState, fd: FormData): Promise<SecretState> {
  const u = await requireUser("merchant", "banking:manage"); await requireStepUp(u);
  try { const r = await linkAccount(u.org_id!, u, { institution: g(fd, "institution"), kind: g(fd, "kind") === "ccp" ? "ccp" : "bank", holder: g(fd, "holder"), number: g(fd, "number"), nickname: g(fd, "nickname") || undefined }); return { secret: r.sandboxCode, label: "Code de vérification (SANDBOX — en production, il est envoyé par votre banque)" }; }
  catch (e) { return { error: (e as Error).message }; }
}
export async function verifyAccountAction(id: string, fd: FormData) { await mrun("banking:manage", A, (u) => verifyAccount(u.org_id, u, id, g(fd, "code")), "Compte vérifié"); }
export async function defaultAccountAction(id: string) { await mrun("banking:manage", A, (u) => setDefaultAccount(u.org_id, u, id), "Compte de règlement par défaut mis à jour", true); }
export async function syncAccountAction(id: string) { await mrun("banking:read", A, (u) => syncAccount(u.org_id, id), "Solde partenaire actualisé"); }
export async function disableAccountAction(id: string) { await mrun("banking:manage", A, (u) => disableAccount(u.org_id, u, id), "Compte désactivé", true); }
export async function newSubAccount(fd: FormData) { await mrun("banking:manage", A, async (u) => { await createSubAccount(u.org_id, u, g(fd, "name"), g(fd, "category"), money(fd, "budget") ?? 0); }, "Sous-compte créé"); }

// ----- beneficiaries & transfers -----
export async function newBeneficiary(fd: FormData) { await mrun("banking:manage", T, async (u) => { await createBeneficiary(u.org_id, u, { name: g(fd, "name"), institution: g(fd, "institution"), number: g(fd, "number"), kind: g(fd, "kind") === "ccp" ? "ccp" : "bank" }); }, "Bénéficiaire créé — un autre membre doit l’approuver", true); }
export async function approveBeneficiaryAction(id: string) { await mrun("banking:manage", T, (u) => approveBeneficiary(u.org_id, u, id), "Bénéficiaire approuvé", true); }
export async function editBeneficiary(id: string, fd: FormData) { await mrun("banking:manage", T, (u) => updateBeneficiary(u.org_id, u, id, { name: g(fd, "name") || undefined, number: g(fd, "number") || undefined }), "Bénéficiaire modifié — nouvelle approbation requise", true); }
export async function disableBeneficiaryAction(id: string) { await mrun("banking:manage", T, (u) => disableBeneficiary(u.org_id, u, id), "Bénéficiaire désactivé", true); }
export async function newTransfer(fd: FormData) {
  await mrun("transfers:create", T, async (u) => {
    const when = g(fd, "when"); await createTransfer(u.org_id, u, { accountId: g(fd, "account"), beneficiaryId: g(fd, "beneficiary"), amountMinor: money(fd, "amount") ?? 0, purpose: g(fd, "purpose"), reference: g(fd, "reference"), scheduledFor: when ? new Date(when) : null, subAccountId: g(fd, "sub") || null, idemKey: g(fd, "idem") || randomUUID() });
  }, "Virement préparé — en attente d’approbation par un autre membre", true);
}
export async function approveTransferAction(id: string) { await mrun("transfers:approve", T, async (u) => { const s = await approveTransfer(u.org_id, u, id); return `${T}?m=${enc(`Virement approuvé (${s})`)}`; }, "", true); }
export async function cancelTransferAction(id: string) { await mrun("transfers:create", T, (u) => cancelTransfer(u.org_id, u, id), "Virement annulé"); }
export async function reconcileAction(id: string) { await mrun("transfers:approve", T, async (u) => { const s = await reconcileTransfer(u.org_id, id); return `${T}?m=${enc(`Rapprochement : ${s}`)}`; }, ""); }
export async function recoverAction(id: string) { await mrun("transfers:create", T, async (u) => { await recoverTransfer(u.org_id, u, id, randomUUID()); }, "Nouvelle instruction créée : approbation requise", true); }

// ----- cards -----
export async function newCard(fd: FormData) {
  await mrun("cards:request", C, async (u) => { const id = await requestCard(u.org_id, u, { name: g(fd, "name"), cardholder: g(fd, "cardholder"), holderUserId: g(fd, "holder") || null, type: g(fd, "type") === "physical" ? "physical" : "virtual", usage: (["temporary", "single_use"].includes(g(fd, "usage")) ? g(fd, "usage") : "permanent") as "permanent", perTx: money(fd, "per_tx"), daily: money(fd, "daily"), monthly: money(fd, "monthly"), mcc: g(fd, "mcc").split(/[,\s]+/).filter(Boolean), countries: g(fd, "countries").split(/[,\s]+/).filter(Boolean), validDays: g(fd, "days") ? Number(g(fd, "days")) : undefined, address: g(fd, "address") }); void id; }, "Demande envoyée — un autre membre doit l’approuver");
}
export async function approveCardAction(id: string) { await mrun("cards:approve", C, (u) => approveCard(u.org_id, u, id), "Carte approuvée et émise (sandbox)", true); }
export async function rejectCardAction(id: string) { await mrun("cards:approve", C, (u) => rejectCard(u.org_id, u, id), "Demande rejetée"); }
export async function cardStatusAction(id: string, to: "frozen" | "active" | "terminated") { await mrun("cards:manage", `${C}/${id}`, (u) => setCardStatus(u.org_id, u, id, to), "Statut mis à jour", to === "terminated"); }
export async function replaceCardAction(id: string) { await mrun("cards:manage", C, (u) => replaceCard(u.org_id, u, id), "Remplacement demandé : approbation requise", true); }
export async function activateAction(id: string) { await mrun("cards:manage", `${C}/${id}`, (u) => activatePhysical(u.org_id, u, id), "Carte activée"); }
export async function cardLimitsAction(id: string, fd: FormData) {
  const u0 = await requireUser("merchant", "cards:manage"); const approver = can(u0.role, "cards:approve");
  await mrun("cards:manage", `${C}/${id}`, (u) => updateLimits(u.org_id, u, id, { perTx: money(fd, "per_tx"), daily: money(fd, "daily"), monthly: money(fd, "monthly") }, approver), "Plafonds mis à jour", true);
}
export async function simulatePurchase(id: string, fd: FormData) {
  await mrun("cards:manage", `${C}/${id}`, async (u) => { const own = await q("select 1 from cards where id=$1 and org_id=$2", [id, u.org_id]); if (!own.length) throw new Error("Carte introuvable"); const r = await authorize(id, { amountMinor: money(fd, "amount") ?? 0, merchant: g(fd, "merchant"), mcc: g(fd, "mcc") || undefined, country: g(fd, "country") || undefined }); return `${C}/${id}?m=${enc(r.approved ? "Paiement autorisé (simulation sandbox)" : `Paiement refusé : ${r.reason}`)}`; }, "");
}
export async function revealAction(id: string) {
  const u = await requireUser("merchant", "cards:manage"); await requireStepUp(u);
  let to = `${C}/${id}`; try { const t = await startReveal(u.org_id!, u, id); to = `${C}/${id}/reveal?t=${t}`; } catch (e) { to += `?m=${enc((e as Error).message)}`; }
  redirect(to);
}

// ----- staff -----
async function srun(fn: (u: { id: string; role: string }) => Promise<unknown>, ok: string, to = "/admin/banking") { const u = await requireUser("staff", "banking:admin"); await requireStepUp(u); let m = ok; try { await fn(u); } catch (e) { m = (e as Error).message; } redirect(`${to}?m=${enc(m)}`); }
export async function institutionAction(code: string, fd: FormData) { await srun((u) => setInstitution(u, code, { linking: fd.get("linking") === "on", transfers: fd.get("transfers") === "on", cards: fd.get("cards") === "on" }, (["not_integrated", "sandbox", "live"].includes(g(fd, "status")) ? g(fd, "status") : "not_integrated") as "sandbox"), "Établissement mis à jour"); }
export async function limitsAction(fd: FormData) { await srun((u) => setLimits(u, g(fd, "org"), toMinor(g(fd, "per")), toMinor(g(fd, "daily"))), "Plafonds mis à jour"); }
export async function runJobsAction() { await srun(async () => { await runTransferJobs(); }, "Tâches de virement exécutées (sandbox)"); }
