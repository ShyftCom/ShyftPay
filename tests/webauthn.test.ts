import { describe, it, expect, beforeAll, vi } from "vitest";
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }), headers: async () => new Headers() }));
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from "node:crypto";
import { isoCBOR } from "@simplewebauthn/server/helpers";
import { q } from "@/lib/db";
import { relyingParty, registrationOptions, verifyRegistration, loginOptions, verifyLogin, removePasskey, listPasskeys } from "@/lib/webauthn";
import { POST as loginOptionsRoute } from "@/app/api/webauthn/login/options/route";
import { POST as regOptionsRoute } from "@/app/api/webauthn/register/options/route";

const rp = relyingParty({ origin: "http://localhost:3000" });
const b64 = (b: Buffer | Uint8Array) => Buffer.from(b).toString("base64url");
const sha = (b: Buffer | Uint8Array | string) => createHash("sha256").update(b).digest();
/** Minimal software authenticator (ES256, "none" attestation) so the real verification code runs end-to-end. */
class Soft {
  priv: KeyObject; credId = randomBytes(32); counter = 0; cose: Buffer;
  constructor() { const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" }); this.priv = privateKey; const j = publicKey.export({ format: "jwk" }); this.cose = Buffer.from(isoCBOR.encode(new Map<number, unknown>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(j.x!, "base64url")], [-3, Buffer.from(j.y!, "base64url")]]) as never)); }
  client(type: string, challenge: string, origin = rp.origin) { return Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false })); }
  create(challenge: string, o: { origin?: string; flags?: number } = {}) {
    const authData = Buffer.concat([sha(rp.id), Buffer.from([o.flags ?? 0x45]), Buffer.alloc(4), Buffer.alloc(16), Buffer.from([this.credId.length >> 8, this.credId.length & 255]), this.credId, this.cose]);
    const att = Buffer.from(isoCBOR.encode(new Map<string, unknown>([["fmt", "none"], ["attStmt", new Map()], ["authData", authData]]) as never));
    return { id: b64(this.credId), rawId: b64(this.credId), type: "public-key", response: { clientDataJSON: b64(this.client("webauthn.create", challenge, o.origin)), attestationObject: b64(att), transports: ["internal"] }, clientExtensionResults: {} } as never;
  }
  get(challenge: string, o: { origin?: string; flags?: number; counter?: number } = {}) {
    if (o.counter !== undefined) this.counter = o.counter; else this.counter++;
    const cd = this.client("webauthn.get", challenge, o.origin), cnt = Buffer.alloc(4); cnt.writeUInt32BE(this.counter);
    const authData = Buffer.concat([sha(rp.id), Buffer.from([o.flags ?? 0x05]), cnt]);
    return { id: b64(this.credId), rawId: b64(this.credId), type: "public-key", response: { clientDataJSON: b64(cd), authenticatorData: b64(authData), signature: b64(sign("sha256", Buffer.concat([authData, sha(cd)]), this.priv)), userHandle: null }, clientExtensionResults: {} } as never;
  }
}
let u1: { id: string; email: string; name: string }, u2: { id: string; email: string; name: string };
const mk = async (email: string) => ({ id: (await q<{ id: string }>("insert into users(email,name,password_hash,kind,role,email_verified_at) values($1,'U','x','merchant','owner',now()) returning id", [email]))[0].id, email, name: "U" });
const enroll = async (u: typeof u1, a = new Soft()) => { const o = await registrationOptions(u, rp); await verifyRegistration(u, a.create(o.challenge), "Test key", rp); return a; };
const err = (p: Promise<unknown>) => p.then(() => null, (e) => e as Error);
beforeAll(async () => { u1 = await mk("pk1@x.dz"); u2 = await mk("pk2@x.dz"); });

describe("registration", () => {
  it("stores the credential (public key only), audits it, and excludes it from later registrations", async () => {
    const a = await enroll(u1); const [k] = await listPasskeys(u1.id); expect(k.name).toBe("Test key");
    const row = (await q<{ public_key: string; credential_id: string }>("select public_key,credential_id from webauthn_credentials where user_id=$1", [u1.id]))[0]; expect(row.credential_id).toBe(b64(a.credId));
    expect((await q("select 1 from audit_logs where action='auth.passkey_added' and actor_id=$1", [u1.id])).length).toBe(1);
    const o2 = await registrationOptions(u1, rp); expect(o2.excludeCredentials?.map((c) => c.id)).toContain(b64(a.credId)); expect(o2.authenticatorSelection).toMatchObject({ userVerification: "required", residentKey: "required" });
  });
  it("rejects: replayed challenge, other user's challenge, wrong origin, missing user verification, duplicates, expired challenge", async () => {
    const a = new Soft(); const o = await registrationOptions(u2, rp); await verifyRegistration(u2, a.create(o.challenge), "k", rp);
    expect(await err(verifyRegistration(u2, new Soft().create(o.challenge), "k", rp))).toBeTruthy(); // challenge already consumed
    const o3 = await registrationOptions(u2, rp); expect(await err(verifyRegistration(u1, new Soft().create(o3.challenge), "k", rp))).toBeTruthy(); // bound to user 2 (and now consumed)
    const o4 = await registrationOptions(u2, rp); expect(await err(verifyRegistration(u2, new Soft().create(o4.challenge, { origin: "https://evil.example" }), "k", rp))).toBeTruthy();
    const o5 = await registrationOptions(u2, rp); expect(await err(verifyRegistration(u2, new Soft().create(o5.challenge, { flags: 0x41 }), "k", rp))).toBeTruthy(); // UV flag off
    const o6 = await registrationOptions(u2, rp); expect(await err(verifyRegistration(u2, a.create(o6.challenge), "dup", rp))).toBeTruthy(); // same credential twice
    const o7 = await registrationOptions(u2, rp); await q("update webauthn_challenges set expires_at=now()-interval '1 second' where challenge=$1", [o7.challenge]); expect(await err(verifyRegistration(u2, new Soft().create(o7.challenge), "k", rp))).toBeTruthy();
    expect((await listPasskeys(u2.id)).length).toBe(1);
  });
});

describe("passkey login", () => {
  it("succeeds with a user-verified assertion, updates the counter, and is single-use", async () => {
    const a = await enroll((await mk("pk3@x.dz")));
    const o = await loginOptions(rp); expect(o.userVerification).toBe("required"); expect(o.allowCredentials ?? []).toEqual([]); // discoverable: no enumeration
    const uid = await verifyLogin(a.get(o.challenge), rp); expect(uid).toBeTruthy(); expect(String((await q<{ counter: string }>("select counter from webauthn_credentials where credential_id=$1", [b64(a.credId)]))[0].counter).toString()).toBe("1");
    expect(await err(verifyLogin(a.get(o.challenge), rp))).toBeTruthy(); // replay of the same challenge
    expect((await q("select 1 from audit_logs where action='auth.login_passkey'")).length).toBeGreaterThan(0);
  });
  it("rejects wrong origin, missing UV, bad signature, unknown credential and signature-counter regression", async () => {
    const u = await mk("pk4@x.dz"); const a = await enroll(u);
    let o = await loginOptions(rp); expect(await err(verifyLogin(a.get(o.challenge, { origin: "https://evil.example" }), rp))).toBeTruthy();
    o = await loginOptions(rp); expect(await err(verifyLogin(a.get(o.challenge, { flags: 0x01 }), rp))).toBeTruthy();
    o = await loginOptions(rp); const bad = a.get(o.challenge) as { response: { signature: string } }; bad.response.signature = b64(randomBytes(70)); expect(await err(verifyLogin(bad as never, rp))).toBeTruthy();
    o = await loginOptions(rp); expect(await err(verifyLogin(new Soft().get(o.challenge), rp))).toBeTruthy(); // not registered
    o = await loginOptions(rp); await verifyLogin(a.get(o.challenge, { counter: 10 }), rp);
    o = await loginOptions(rp); expect(await err(verifyLogin(a.get(o.challenge, { counter: 4 }), rp))).toBeTruthy(); // cloned authenticator / rollback
    expect(await err(verifyLogin(a.get("never-issued"), rp))).toBeTruthy();
  });
  it("disabled users cannot sign in with a passkey; synced passkeys with counter 0 work", async () => {
    const u = await mk("pk5@x.dz"); const a = await enroll(u);
    let o = await loginOptions(rp); await verifyLogin(a.get(o.challenge, { counter: 0 }), rp); // counter stays 0 (platform/synced authenticators)
    await q("update users set disabled_at=now() where id=$1", [u.id]); o = await loginOptions(rp); expect(await err(verifyLogin(a.get(o.challenge, { counter: 0 }), rp))).toBeTruthy();
  });
});

describe("management and routes", () => {
  it("a user can only remove their own passkey", async () => {
    const [k] = await listPasskeys(u1.id); expect(await err(removePasskey(u2.id, k.id))).toBeTruthy(); await removePasskey(u1.id, k.id); expect((await listPasskeys(u1.id)).length).toBe(0);
    expect((await q("select 1 from audit_logs where action='auth.passkey_removed'")).length).toBe(1);
  });
  it("API routes: same-origin only; login options are public and never leak accounts; registration needs a session", async () => {
    const mkReq = (path: string, origin?: string) => new Request(`http://localhost:3000${path}`, { method: "POST", headers: { host: "localhost:3000", ...(origin ? { origin } : {}), "content-type": "application/json" }, body: "{}" });
    expect((await loginOptionsRoute(mkReq("/api/webauthn/login/options"))).status).toBe(403); expect((await loginOptionsRoute(mkReq("/api/webauthn/login/options", "https://evil.example"))).status).toBe(403);
    const ok = await loginOptionsRoute(mkReq("/api/webauthn/login/options", "http://localhost:3000")); expect(ok.status).toBe(200); const j = await ok.json(); expect(j.challenge).toBeTruthy(); expect(j.allowCredentials ?? []).toEqual([]); expect(j.rpId).toBe("localhost");
    expect((await regOptionsRoute(mkReq("/api/webauthn/register/options", "http://localhost:3000"))).status).toBe(401);
  });
});
