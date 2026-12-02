import { q, withTx } from "./db";
import { audit } from "./audit";
import { hit } from "./ratelimit";
import { verifyPassword } from "./auth-hash";
import { notifyUser, notifyOrg } from "./notify";
import { startWorkflow, signalWorkflow, cancelWorkflow } from "./workflow";

/**
 * Business ownership transfer. Designed so a stolen session cannot silently take over a business:
 *  1. only the current owner can start it, with their PASSWORD re-entered (and fresh 2FA in the server action);
 *  2. the new owner must be an active, email-verified member of the same business WITH two-factor (TOTP or passkey);
 *  3. the new owner must explicitly accept (within OWNERSHIP_TRANSFER_EXPIRY_DAYS, default 7);
 *  4. a cooling-off delay (OWNERSHIP_TRANSFER_DELAY_HOURS, default 24) follows acceptance, during which the owner can cancel; everyone with admin rights is notified at every step;
 *  5. at the moment of application everything is re-validated; the swap is a single locked transaction (the old owner becomes administrator, never loses access abruptly).
 * Timers run on the durable workflow engine (type `ownership_transfer`).
 */
export class OwnershipError extends Error {}
function fail(m: string): never { throw new OwnershipError(m); }
export const DELAY_HOURS = () => Number(process.env.OWNERSHIP_TRANSFER_DELAY_HOURS ?? 24);
export const EXPIRY_DAYS = () => Number(process.env.OWNERSHIP_TRANSFER_EXPIRY_DAYS ?? 7);
type Actor = { id: string; role: string; org_id: string | null };
export type Transfer = { id: string; org_id: string; from_user: string; to_user: string; status: string; created_at: string; expires_at: string; accepted_at: string | null; effective_at: string | null; completed_at: string | null };

const WHAT: Record<string, Record<string, string>> = {
  accepted: { fr: "le transfert a été accepté, il prendra effet après le délai de sécurité", en: "the transfer was accepted and will take effect after the safety delay", ar: "تم قبول النقل وسيسري بعد مهلة الأمان" },
  completed: { fr: "le transfert est terminé", en: "the transfer is complete", ar: "اكتمل النقل" },
  cancelled: { fr: "le transfert a été annulé", en: "the transfer was cancelled", ar: "أُلغي النقل" },
  declined: { fr: "le transfert a été refusé", en: "the transfer was declined", ar: "رُفض النقل" },
  expired: { fr: "le transfert a expiré", en: "the transfer expired", ar: "انتهت صلاحية النقل" },
  initiated: { fr: "un transfert a été demandé", en: "a transfer was requested", ar: "طُلب نقل الملكية" },
};
async function tell(t: Pick<Transfer, "id" | "org_id" | "from_user" | "to_user">, event: keyof typeof WHAT) {
  const biz = (await q<{ name: string }>("select name from organizations where id=$1", [t.org_id]))[0]?.name ?? "";
  const ids = new Set([t.from_user, t.to_user, ...(await q<{ id: string }>("select id from users where org_id=$1 and kind='merchant' and role='administrator' and disabled_at is null", [t.org_id])).map((r) => r.id)]);
  for (const id of ids) { const u = (await q<{ lang: string }>("select lang from users where id=$1", [id]))[0]; await notifyUser(id, { category: "security", template: "ownership_notice", data: { business: biz, what: (WHAT[event][u?.lang ?? "fr"] ?? WHAT[event].fr) }, url: "/dashboard/ownership", dedupeKey: `own:${t.id}:${event}`, inApp: { title: `Propriété : ${WHAT[event].fr}` } }); }
}
const eligibility = async (orgId: string, userId: string) => (await q<{ id: string; name: string; email: string; role: string; verified: boolean; mfa: boolean }>("select u.id,u.name,u.email,u.role, u.email_verified_at is not null verified, (u.totp_enabled or exists(select 1 from webauthn_credentials w where w.user_id=u.id)) mfa from users u where u.id=$1 and u.org_id=$2 and u.kind='merchant' and u.disabled_at is null", [userId, orgId]))[0];
/** Members the owner can pick (active, verified, 2FA on). */
export async function eligibleSuccessors(orgId: string, ownerId: string) {
  const rows = await q<{ id: string; name: string; email: string; role: string; verified: boolean; mfa: boolean }>("select u.id,u.name,u.email,u.role, u.email_verified_at is not null verified, (u.totp_enabled or exists(select 1 from webauthn_credentials w where w.user_id=u.id)) mfa from users u where u.org_id=$1 and u.kind='merchant' and u.disabled_at is null and u.id<>$2 and u.role<>'owner' order by u.name", [orgId, ownerId]);
  return rows.map((r) => ({ ...r, eligible: r.verified && r.mfa }));
}

export async function initiateTransfer(owner: Actor, toUserId: string, password: string, reason = "") {
  if (!owner.org_id || owner.role !== "owner") fail("Seul le propriétaire peut transférer la propriété");
  if (toUserId === owner.id) fail("Choisissez un autre membre");
  if (!(await hit(`owntx:${owner.id}`, 5, 15 * 60_000))) fail("Trop de tentatives, réessayez plus tard");
  const me = (await q<{ password_hash: string; role: string }>("select password_hash,role from users where id=$1 and org_id=$2 and disabled_at is null", [owner.id, owner.org_id]))[0];
  if (!me || me.role !== "owner" || !(await verifyPassword(me.password_hash, password))) { await audit({ actorId: owner.id, role: owner.role, action: "ownership.initiate_denied", resource: "organization", resourceId: owner.org_id }); fail("Mot de passe incorrect"); }
  const t = await eligibility(owner.org_id, toUserId); if (!t) fail("Membre introuvable");
  if (!t!.verified) fail("Le nouveau propriétaire doit avoir vérifié son email"); if (!t!.mfa) fail("Le nouveau propriétaire doit activer l’authentification à deux facteurs (TOTP ou clé d’accès)"); if (t!.role === "owner") fail("Ce membre est déjà propriétaire");
  const id = await withTx(async (tx) => {
    const r = await q<{ id: string }>("insert into ownership_transfers(org_id,from_user,to_user,reason,expires_at) values($1,$2,$3,$4, now() + ($5 || ' days')::interval) on conflict do nothing returning id", [owner.org_id, owner.id, toUserId, reason.trim().slice(0, 200) || null, String(EXPIRY_DAYS())], tx);
    if (!r[0]) fail("Un transfert est déjà en cours pour cette entreprise");
    await startWorkflow("ownership_transfer", r[0].id, {}, { orgId: owner.org_id!, tx, firstStep: "await_accept" });
    await audit({ actorId: owner.id, role: owner.role, action: "ownership.initiated", resource: "ownership_transfer", resourceId: r[0].id, meta: { to: toUserId } }, tx); return r[0].id;
  });
  const biz = (await q<{ name: string }>("select name from organizations where id=$1", [owner.org_id]))[0].name, from = (await q<{ name: string }>("select name from users where id=$1", [owner.id]))[0].name;
  await notifyUser(toUserId, { category: "security", template: "ownership_request", data: { from, business: biz, days: EXPIRY_DAYS(), delay: DELAY_HOURS() }, url: "/dashboard/ownership", dedupeKey: `own:${id}:request`, inApp: { title: "Demande de transfert de propriété" } });
  await tell({ id, org_id: owner.org_id, from_user: owner.id, to_user: toUserId }, "initiated"); return id;
}
const load = async (id: string) => (await q<Transfer>("select * from ownership_transfers where id=$1", [id]))[0] ?? null;
export const activeTransfer = async (orgId: string) => (await q<Transfer & { from_name: string; to_name: string }>("select t.*, f.name from_name, r.name to_name from ownership_transfers t join users f on f.id=t.from_user join users r on r.id=t.to_user where t.org_id=$1 and t.status in ('pending','accepted')", [orgId]))[0] ?? null;

/** The designated successor accepts. Starts the cooling-off period (the workflow applies the swap afterwards). */
export async function acceptTransfer(user: Actor, transferId: string) {
  const t = await load(transferId); if (!t || t.to_user !== user.id || t.status !== "pending" || new Date(t.expires_at) < new Date()) fail("Demande introuvable ou expirée");
  const el = await eligibility(t!.org_id, user.id); if (!el?.verified || !el.mfa) fail("Email vérifié et authentification à deux facteurs requis");
  const r = await q("update ownership_transfers set status='accepted', accepted_at=now(), effective_at=now() + ($2 || ' hours')::interval where id=$1 and status='pending' and to_user=$3 returning id", [transferId, String(DELAY_HOURS()), user.id]);
  if (!r.length) fail("Demande introuvable ou déjà traitée");
  await audit({ actorId: user.id, role: user.role, action: "ownership.accepted", resource: "ownership_transfer", resourceId: transferId });
  const run = (await q<{ id: string }>("select id from workflow_runs where type='ownership_transfer' and key=$1", [transferId]))[0]; if (run) await signalWorkflow(run.id, "accepted");
  await tell(t!, "accepted");
}
async function close(transferId: string, to: "cancelled" | "declined" | "expired", actor: Actor | null, expectFrom: string[]) {
  const r = await q<Transfer>("update ownership_transfers set status=$2, closed_at=now() where id=$1 and status = any($3) returning *", [transferId, to, expectFrom]); if (!r[0]) return false;
  const run = (await q<{ id: string }>("select id from workflow_runs where type='ownership_transfer' and key=$1", [transferId]))[0]; if (run) await cancelWorkflow(run.id, to);
  await audit({ actorId: actor?.id ?? null, role: actor?.role ?? "system", action: `ownership.${to}`, resource: "ownership_transfer", resourceId: transferId }); await tell(r[0], to); return true;
}
export async function cancelTransfer(owner: Actor, transferId: string) {
  const t = await load(transferId); if (!t || t.from_user !== owner.id || owner.role !== "owner" || t.org_id !== owner.org_id) fail("Transfert introuvable");
  if (!(await close(transferId, "cancelled", owner, ["pending", "accepted"]))) fail("Transfert déjà terminé");
}
export async function declineTransfer(user: Actor, transferId: string) {
  const t = await load(transferId); if (!t || t.to_user !== user.id) fail("Demande introuvable");
  if (!(await close(transferId, "declined", user, ["pending"]))) fail("Demande déjà traitée");
}
export const expireTransfer = (id: string) => close(id, "expired", null, ["pending"]);

/** Workflow step. Idempotent: re-validates everything; a transfer that no longer satisfies the rules is cancelled, never half-applied. */
export async function applyTransfer(transferId: string): Promise<"completed" | "cancelled" | "noop"> {
  const out = await withTx(async (tx) => {
    const t = (await q<Transfer>("select * from ownership_transfers where id=$1 for update", [transferId], tx))[0];
    if (!t || t.status !== "accepted") return "noop" as const;
    if (t.effective_at && new Date(t.effective_at) > new Date()) return "noop" as const;
    await q("select id from organizations where id=$1 for update", [t.org_id], tx);
    const users = await q<{ id: string; role: string; disabled_at: string | null; org_id: string | null; verified: boolean; mfa: boolean }>("select u.id,u.role,u.disabled_at,u.org_id, u.email_verified_at is not null verified, (u.totp_enabled or exists(select 1 from webauthn_credentials w where w.user_id=u.id)) mfa from users u where u.id in ($1,$2) for update of u", [t.from_user, t.to_user], tx);
    const from = users.find((u) => u.id === t.from_user), to = users.find((u) => u.id === t.to_user);
    const ok = from && to && from.role === "owner" && !from.disabled_at && from.org_id === t.org_id && !to.disabled_at && to.org_id === t.org_id && to.verified && to.mfa && to.role !== "owner";
    if (!ok) { await q("update ownership_transfers set status='cancelled', closed_at=now() where id=$1", [transferId], tx); await audit({ action: "ownership.cancelled", resource: "ownership_transfer", resourceId: transferId, meta: { reason: "revalidation_failed" } }, tx); return "cancelled" as const; }
    await q("update users set role='administrator' where id=$1", [t.from_user], tx); await q("update users set role='owner' where id=$1", [t.to_user], tx);
    await q("update ownership_transfers set status='completed', completed_at=now(), closed_at=now() where id=$1", [transferId], tx);
    await audit({ action: "ownership.completed", resource: "ownership_transfer", resourceId: transferId, meta: { from: t.from_user, to: t.to_user } }, tx); return "completed" as const;
  });
  if (out !== "noop") { const t = (await load(transferId))!; await tell(t, out === "completed" ? "completed" : "cancelled"); }
  return out;
}
void notifyOrg;
