import { createHash } from "node:crypto";
import { generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse, type RegistrationResponseJSON, type AuthenticationResponseJSON, type AuthenticatorTransportFuture } from "@simplewebauthn/server";
import { q, withTx } from "./db";
import { audit } from "./audit";

/** Relying party: production is pinned to APP_ORIGIN (so a spoofed Host/Origin cannot change it); development uses the request origin (localhost). */
export function relyingParty(req?: { origin?: string | null }) {
  const o = process.env.APP_ORIGIN ?? req?.origin ?? "http://localhost:3000"; const u = new URL(o);
  return { id: u.hostname, origin: u.origin, name: "ShyftPay" };
}
const TTL_MIN = 5;
export class PasskeyError extends Error {}
const challengeOf = (r: { response: { clientDataJSON: string } }) => { try { const c = JSON.parse(Buffer.from(r.response.clientDataJSON, "base64url").toString("utf8")).challenge; return typeof c === "string" ? c : null; } catch { return null; } };
const putChallenge = (challenge: string, kind: "register" | "login", userId: string | null) => q("insert into webauthn_challenges(challenge,kind,user_id,expires_at) values($1,$2,$3, now() + ($4 || ' minutes')::interval)", [challenge, kind, userId, String(TTL_MIN)]);
/** One-shot: a challenge can be consumed exactly once (replay protection), and only before it expires. */
const takeChallenge = async (challenge: string, kind: "register" | "login") => (await q<{ user_id: string | null }>("delete from webauthn_challenges where challenge=$1 and kind=$2 and expires_at>now() returning user_id", [challenge, kind]))[0];
export const purgeChallenges = () => q("delete from webauthn_challenges where expires_at<now()");

export const listPasskeys = (userId: string) => q<{ id: string; name: string; created_at: string; last_used_at: string | null; device_type: string | null; backed_up: boolean }>("select id,name,created_at,last_used_at,device_type,backed_up from webauthn_credentials where user_id=$1 order by created_at", [userId]);

export async function registrationOptions(u: { id: string; email: string; name: string }, rp: ReturnType<typeof relyingParty>) {
  const existing = await q<{ credential_id: string; transports: string | null }>("select credential_id,transports from webauthn_credentials where user_id=$1", [u.id]);
  const opts = await generateRegistrationOptions({ rpName: rp.name, rpID: rp.id, userName: u.email, userDisplayName: u.name, userID: new TextEncoder().encode(u.id), attestationType: "none", timeout: 60_000,
    excludeCredentials: existing.map((c) => ({ id: c.credential_id, transports: (c.transports?.split(",").filter(Boolean) ?? undefined) as AuthenticatorTransportFuture[] | undefined })),
    authenticatorSelection: { residentKey: "required", userVerification: "required" } }); // discoverable + user-verified => usable for username-less login and counts as MFA
  await putChallenge(opts.challenge, "register", u.id); return opts;
}
export async function verifyRegistration(u: { id: string; email: string; name: string }, response: RegistrationResponseJSON, name: string, rp: ReturnType<typeof relyingParty>) {
  const ch = challengeOf(response); const row = ch ? await takeChallenge(ch, "register") : null;
  if (!ch || !row || row.user_id !== u.id) throw new PasskeyError("Défi invalide ou expiré");
  let v; try { v = await verifyRegistrationResponse({ response, expectedChallenge: ch, expectedOrigin: rp.origin, expectedRPID: rp.id, requireUserVerification: true }); } catch { throw new PasskeyError("Vérification échouée"); }
  if (!v.verified || !v.registrationInfo) throw new PasskeyError("Vérification échouée");
  const { credential, credentialDeviceType, credentialBackedUp } = v.registrationInfo; const label = (name.trim() || "Clé d’accès").slice(0, 60);
  await withTx(async (tx) => {
    if ((await q("select 1 from webauthn_credentials where credential_id=$1", [credential.id], tx)).length) throw new PasskeyError("Clé déjà enregistrée");
    await q("insert into webauthn_credentials(user_id,credential_id,public_key,counter,transports,device_type,backed_up,name) values($1,$2,$3,$4,$5,$6,$7,$8)", [u.id, credential.id, Buffer.from(credential.publicKey).toString("base64url"), credential.counter, (credential.transports ?? []).join(","), credentialDeviceType, credentialBackedUp, label], tx);
    await audit({ actorId: u.id, action: "auth.passkey_added", resource: "webauthn_credential", resourceId: createHash("sha256").update(credential.id).digest("hex").slice(0, 16) }, tx);
  });
  return label;
}
export async function loginOptions(rp: ReturnType<typeof relyingParty>) {
  const opts = await generateAuthenticationOptions({ rpID: rp.id, userVerification: "required", timeout: 60_000 }); // no allowCredentials: discoverable, no account enumeration
  await putChallenge(opts.challenge, "login", null); return opts;
}
/** Returns the user id on success. Enforces: one-shot challenge, origin/RP binding, user verification (=> MFA-equivalent), signature counter never going backwards, disabled users excluded. */
export async function verifyLogin(response: AuthenticationResponseJSON, rp: ReturnType<typeof relyingParty>) {
  const ch = challengeOf(response); const row = ch ? await takeChallenge(ch, "login") : null; if (!ch || !row) throw new PasskeyError("Défi invalide ou expiré");
  const c = (await q<{ id: string; user_id: string; public_key: string; counter: string; transports: string | null }>("select c.id,c.user_id,c.public_key,c.counter,c.transports from webauthn_credentials c join users u on u.id=c.user_id where c.credential_id=$1 and u.disabled_at is null", [response.id]))[0];
  if (!c) throw new PasskeyError("Clé inconnue");
  let v; try { v = await verifyAuthenticationResponse({ response, expectedChallenge: ch, expectedOrigin: rp.origin, expectedRPID: rp.id, requireUserVerification: true, credential: { id: response.id, publicKey: Buffer.from(c.public_key, "base64url"), counter: Number(c.counter), transports: (c.transports?.split(",").filter(Boolean) ?? undefined) as AuthenticatorTransportFuture[] | undefined } }); } catch { throw new PasskeyError("Vérification échouée"); }
  if (!v.verified) throw new PasskeyError("Vérification échouée");
  // compare-and-set on the counter: a cloned authenticator replaying an old counter (or a race) updates nothing and is rejected
  const upd = await q("update webauthn_credentials set counter=$2, last_used_at=now() where id=$1 and counter<=$2 returning id", [c.id, v.authenticationInfo.newCounter]);
  if (!upd.length) throw new PasskeyError("Compteur de signature invalide");
  await audit({ actorId: c.user_id, action: "auth.login_passkey" }); return c.user_id;
}
export async function removePasskey(userId: string, id: string) {
  const r = await q("delete from webauthn_credentials where id=$1 and user_id=$2 returning id", [id, userId]); if (!r.length) throw new PasskeyError("Introuvable");
  await audit({ actorId: userId, action: "auth.passkey_removed", resource: "webauthn_credential", resourceId: id });
}
