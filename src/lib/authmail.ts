import { createHash, randomBytes } from "node:crypto";
import { q } from "./db";
import { audit } from "./audit";
import { hashPassword } from "./auth-hash";
import { emailTo, absolute } from "./notify";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const hits = new Map<string, { n: number; t: number }>();
const limited = (k: string, max: number, ms: number) => { const now = Date.now(), h = hits.get(k); if (!h || now - h.t > ms) { hits.set(k, { n: 1, t: now }); return false; } return ++h.n > max; };

async function issue(userId: string, kind: "verify" | "reset", ttl: string) {
  const token = randomBytes(32).toString("hex");
  await q("update auth_tokens set used_at=now() where user_id=$1 and kind=$2 and used_at is null", [userId, kind]); // newest link supersedes older ones
  await q("insert into auth_tokens(user_id,kind,token_hash,expires_at) values($1,$2,$3, now() + $4::interval)", [userId, kind, sha(token), ttl]);
  return token; // only the hash is stored
}
export async function sendVerification(userId: string) {
  const u = (await q<{ email: string; name: string; lang: string; email_verified_at: string | null }>("select email,name,lang,email_verified_at from users where id=$1", [userId]))[0]; if (!u || u.email_verified_at) return false;
  if (limited(`ver:${userId}`, 3, 3_600_000)) return false;
  const t = await issue(userId, "verify", "24 hours");
  await emailTo({ to: u.email, template: "verify_email", lang: u.lang, data: { name: u.name }, url: `/verify/${t}` }); return true;
}
/** Single-use, time-limited. Idempotent for an already-verified account. */
export async function verifyEmail(token: string) {
  const r = await q<{ user_id: string }>("update auth_tokens set used_at=now() where token_hash=$1 and kind='verify' and used_at is null and expires_at>now() returning user_id", [sha(token)]);
  if (!r.length) throw new Error("Lien invalide ou expiré");
  await q("update users set email_verified_at=coalesce(email_verified_at,now()) where id=$1", [r[0].user_id]);
  await audit({ actorId: r[0].user_id, action: "auth.email_verified" }); return r[0].user_id;
}
/** Always behaves the same whether or not the email exists (no account enumeration). */
export async function requestReset(email: string) {
  const e = email.trim().toLowerCase(); if (!e || e.length > 254 || limited(`rst:${e}`, 3, 3_600_000)) return;
  const u = (await q<{ id: string; lang: string; name: string }>("select id,lang,name from users where email=$1", [e]))[0]; if (!u) return;
  const t = await issue(u.id, "reset", "1 hour");
  await emailTo({ to: e, template: "reset_password", lang: u.lang, data: { name: u.name }, url: `/reset/${t}` });
  await audit({ actorId: u.id, action: "auth.reset_requested" });
}
export async function resetPassword(token: string, password: string) {
  if (password.length < 10 || password.length > 200) throw new Error("Mot de passe : 10 caractères minimum");
  const h = await hashPassword(password);
  const r = await q<{ user_id: string }>("update auth_tokens set used_at=now() where token_hash=$1 and kind='reset' and used_at is null and expires_at>now() returning user_id", [sha(token)]);
  if (!r.length) throw new Error("Lien invalide ou expiré");
  const uid = r[0].user_id;
  await q("update users set password_hash=$2 where id=$1", [uid, h]);
  await q("delete from sessions where user_id=$1", [uid]); // every device is signed out; MFA stays required at next login
  const u = (await q<{ email: string; lang: string; name: string }>("select email,lang,name from users where id=$1", [uid]))[0];
  await emailTo({ to: u.email, template: "password_changed", lang: u.lang, data: { name: u.name }, orgId: undefined });
  await audit({ actorId: uid, action: "auth.password_reset" }); return uid;
}
export const tokenValid = async (token: string, kind: "verify" | "reset") => (await q("select 1 from auth_tokens where token_hash=$1 and kind=$2 and used_at is null and expires_at>now()", [sha(token), kind])).length > 0;
void absolute;
