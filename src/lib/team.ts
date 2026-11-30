import { createHash, randomBytes } from "node:crypto";
import { q, withTx } from "./db";
import { audit } from "./audit";
import { can, MERCHANT_ROLES } from "./rbac";
import { hit } from "./ratelimit";
import { hashPassword } from "./auth-hash";
import { emailTo, notifyOrg } from "./notify";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export type Actor = { id: string; role: string; org_id: string | null; name?: string };
export const INVITE_DAYS = 7;
/** Roles that can be handed out by invitation. Ownership is never granted this way. */
export const INVITABLE = MERCHANT_ROLES.filter((r) => r !== "owner");
export class TeamError extends Error {}
const fail = (m: string): never => { throw new TeamError(m); };

/** Who may grant or touch which role: owner can manage everything but owners; administrators cannot create/modify administrators or owners. */
export function canManageRole(actorRole: string, targetRole: string) {
  if (!can(actorRole, "team:manage") || targetRole === "owner") return false;
  return targetRole === "administrator" ? actorRole === "owner" : true;
}
const guard = (a: Actor) => { if (!a.org_id || !can(a.role, "team:manage")) fail("Action non autorisée"); return a.org_id!; };
const email = (s: string) => { const e = s.trim().toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || e.length > 254) fail("Email invalide"); return e; };

export async function listTeam(orgId: string) {
  const members = await q<{ id: string; email: string; name: string; role: string; disabled_at: string | null; created_at: string; totp_enabled: boolean }>("select id,email,name,role,disabled_at,created_at,totp_enabled from users where org_id=$1 and kind='merchant' order by created_at", [orgId]);
  const invites = await q<{ id: string; email: string; role: string; expires_at: string; created_at: string }>("select id,email,role,expires_at,created_at from team_invitations where org_id=$1 and status='pending' and expires_at>now() order by created_at desc", [orgId]);
  return { members, invites };
}

export async function inviteMember(actor: Actor, emailIn: string, role: string, lang = "fr") {
  const org = guard(actor), to = email(emailIn);
  if (!(INVITABLE as readonly string[]).includes(role)) fail("Rôle invalide");
  if (!canManageRole(actor.role, role)) fail("Vous ne pouvez pas attribuer ce rôle");
  if (!(await hit(`invite:${org}`, 20, 3_600_000))) fail("Trop d’invitations : réessayez plus tard");
  if ((await q("select 1 from users where lower(email)=$1", [to])).length) fail("Un compte existe déjà avec cet email");
  const token = randomBytes(32).toString("hex");
  const { id, business } = await withTx(async (tx) => {
    await q("update team_invitations set status='revoked' where org_id=$1 and lower(email)=$2 and status='pending'", [org, to], tx); // re-inviting replaces (and invalidates) the previous link
    const id = (await q<{ id: string }>("insert into team_invitations(org_id,email,role,lang,token_hash,invited_by,expires_at) values($1,$2,$3,$4,$5,$6, now() + ($7 || ' days')::interval) returning id", [org, to, role, lang, sha(token), actor.id, String(INVITE_DAYS)], tx))[0].id;
    const business = (await q<{ name: string }>("select name from organizations where id=$1", [org], tx))[0].name;
    await audit({ actorId: actor.id, role: actor.role, action: "team.invited", resource: "team_invitation", resourceId: id, meta: { role } }, tx);
    return { id, business };
  });
  await emailTo({ to, template: "team_invite", lang, data: { inviter: actor.name ?? "Un administrateur", business, role }, url: `/invite/${token}`, orgId: org, dedupeKey: `invite:${id}` });
  return id;
}

export async function revokeInvite(actor: Actor, inviteId: string) {
  const org = guard(actor);
  const r = await q<{ role: string }>("update team_invitations set status='revoked' where id=$1 and org_id=$2 and status='pending' returning role", [inviteId, org]);
  if (!r.length) fail("Invitation introuvable"); if (!canManageRole(actor.role, r[0].role)) fail("Vous ne pouvez pas révoquer cette invitation");
  await audit({ actorId: actor.id, role: actor.role, action: "team.invite_revoked", resource: "team_invitation", resourceId: inviteId });
}

export async function inviteInfo(token: string) {
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  return (await q<{ id: string; email: string; role: string; business: string; lang: string }>("select i.id,i.email,i.role,i.lang,o.name business from team_invitations i join organizations o on o.id=i.org_id where i.token_hash=$1 and i.status='pending' and i.expires_at>now()", [sha(token)]))[0] ?? null;
}

/** Atomic: the invitation is consumed by compare-and-set in the same transaction that creates the account, so a link cannot be used twice. The mailbox owner is the invitee, hence the email is marked verified. */
export async function acceptInvite(token: string, name: string, password: string) {
  if (!/^[0-9a-f]{64}$/.test(token)) fail("Invitation invalide ou expirée");
  const nm = name.trim(); if (nm.length < 2 || nm.length > 100) fail("Nom invalide");
  if (password.length < 10 || password.length > 200) fail("Mot de passe : 10 caractères minimum");
  const h = await hashPassword(password);
  const r = await withTx(async (tx) => {
    const inv = (await q<{ id: string; org_id: string; email: string; role: string; lang: string; invited_by: string }>("update team_invitations set status='accepted', accepted_at=now() where token_hash=$1 and status='pending' and expires_at>now() returning id,org_id,email,role,lang,invited_by", [sha(token)], tx))[0];
    if (!inv) return fail("Invitation invalide ou expirée");
    if ((await q("select 1 from users where lower(email)=$1", [inv.email], tx)).length) return fail("Un compte existe déjà avec cet email");
    const uid = (await q<{ id: string }>("insert into users(email,name,password_hash,kind,role,org_id,lang,email_verified_at) values($1,$2,$3,'merchant',$4,$5,$6,now()) returning id", [inv.email, nm, h, inv.role, inv.org_id, inv.lang], tx))[0].id;
    await q("update team_invitations set accepted_user_id=$2 where id=$1", [inv.id, uid], tx);
    await audit({ actorId: uid, role: inv.role, action: "team.invite_accepted", resource: "team_invitation", resourceId: inv.id }, tx);
    return { uid, org: inv.org_id, role: inv.role };
  });
  await notifyOrg(r.org, { category: "account", template: "staff_alert", data: { title: "Nouveau membre dans l’équipe", body: `${nm} a rejoint l’équipe (${r.role}).` }, inApp: { title: "Nouveau membre", body: `${nm} (${r.role})` }, url: "/dashboard/team" });
  return r.uid;
}

async function target(actor: Actor, userId: string) {
  const org = guard(actor); if (userId === actor.id) fail("Vous ne pouvez pas modifier votre propre accès");
  const t = (await q<{ id: string; role: string; disabled_at: string | null; name: string }>("select id,role,disabled_at,name from users where id=$1 and org_id=$2 and kind='merchant'", [userId, org]))[0];
  if (!t) return fail("Membre introuvable"); if (!canManageRole(actor.role, t.role)) fail("Vous ne pouvez pas modifier ce membre");
  return t;
}
export async function changeRole(actor: Actor, userId: string, role: string) {
  const t = await target(actor, userId);
  if (!(INVITABLE as readonly string[]).includes(role) || !canManageRole(actor.role, role)) fail("Rôle invalide");
  if (t.role === role) return;
  await q("update users set role=$2 where id=$1", [userId, role]);
  await audit({ actorId: actor.id, role: actor.role, action: "team.role_changed", resource: "user", resourceId: userId, meta: { from: t.role, to: role } });
}
/** Disables the account (history is kept) and kills every session at once. */
export async function removeMember(actor: Actor, userId: string) {
  const t = await target(actor, userId);
  await withTx(async (tx) => { await q("update users set disabled_at=now() where id=$1", [userId], tx); await q("delete from sessions where user_id=$1", [userId], tx); await audit({ actorId: actor.id, role: actor.role, action: "team.member_removed", resource: "user", resourceId: userId, meta: { role: t.role } }, tx); });
}
export async function reactivateMember(actor: Actor, userId: string) {
  await target(actor, userId); await q("update users set disabled_at=null where id=$1", [userId]);
  await audit({ actorId: actor.id, role: actor.role, action: "team.member_reactivated", resource: "user", resourceId: userId });
}
