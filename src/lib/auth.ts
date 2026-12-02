import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createHash, randomBytes } from "node:crypto";
import { hashPassword, verifyPassword } from "./auth-hash";
import { q } from "./db";
import { hit } from "./ratelimit";
import { safeNext } from "./redirect";
import { can, type Perm } from "./rbac";

export type User = { id: string; email: string; name: string; kind: "staff" | "merchant" | "customer"; role: string; org_id: string | null; totp_enabled: boolean; mfa_at: string | null; sid: string };
const COOKIE = process.env.NODE_ENV === "production" ? "__Host-sp_session" : "sp_session"; // __Host- prefix: Secure, path=/, no Domain, so it cannot be overwritten by sibling subdomains
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export { hashPassword, verifyPassword };

export async function createSession(userId: string, mfaOk = true) {
  const token = randomBytes(32).toString("hex");
  await q("insert into sessions(id,user_id,expires_at,mfa_ok,mfa_at) values($1,$2, now() + interval '7 days', $3, case when $3 then now() end)", [sha(token), userId, mfaOk]);
  (await cookies()).set(COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 7 * 86400 });
}
export async function currentSid() { const t = (await cookies()).get(COOKIE)?.value; return t ? sha(t) : null; }
export async function destroySession() {
  const c = await cookies(); const t = c.get(COOKIE)?.value;
  if (t) await q("delete from sessions where id=$1", [sha(t)]);
  c.delete(COOKIE);
}
const SEL = "select u.id,u.email,u.name,u.kind,u.role,u.org_id,u.totp_enabled,s.mfa_at,s.id sid from sessions s join users u on u.id=s.user_id where s.id=$1 and s.expires_at>now() and u.disabled_at is null";
export async function getUser(): Promise<User | null> {
  const sid = await currentSid(); if (!sid) return null;
  return (await q<User>(SEL + " and s.mfa_ok", [sid]))[0] ?? null;
}
/** Password verified but second factor outstanding. */
export async function getPending(): Promise<User | null> {
  const sid = await currentSid(); if (!sid) return null;
  return (await q<User>(SEL + " and not s.mfa_ok", [sid]))[0] ?? null;
}
export async function requireUser(kind?: User["kind"], perm?: Perm, opts?: { setup?: boolean }): Promise<User> {
  const u = await getUser();
  if (!u) redirect("/login");
  if (!u.totp_enabled && !opts?.setup) redirect("/security/setup"); // mandatory MFA (QR + recovery codes) for every account
  if (kind && u.kind !== kind) redirect(u.kind === "staff" ? "/admin" : u.kind === "customer" ? "/account" : "/dashboard");
  if (perm && !can(u.role, perm)) redirect("/forbidden");
  return u;
}
const STEP_UP_MS = 10 * 60_000;
/** Sensitive actions need a TOTP verification within the last 10 minutes. */
export async function requireStepUp(u: User) {
  if (!u.totp_enabled) return;
  if (u.mfa_at && Date.now() - new Date(u.mfa_at).getTime() < STEP_UP_MS) return;
  const ref = (await headers()).get("referer"); let next = "/security";
  try { next = safeNext(new URL(ref ?? "", "http://x").pathname, "/security", ["admin", "dashboard"]); } catch { /* ignore */ }
  redirect(`/security/stepup?next=${encodeURIComponent(next)}`);
}
/** Shared (database-backed) throttle: true when the call is allowed. */
export const throttle = (key: string, max = 5, windowMs = 15 * 60_000) => hit(key, max, windowMs);
