import { createHash, randomBytes } from "node:crypto";
import { q } from "./db";

export const SCOPES = ["payments:read", "payments:write", "refunds:write"] as const;
export type ApiKey = { id: string; org_id: string; kind: "secret" | "restricted"; scopes: string[] };
const hash = (k: string) => createHash("sha256").update(k).digest("hex"); // keys are 192-bit random: fast hash is appropriate

/** Returns the plaintext key exactly once; only its SHA-256 is stored. Sandbox-only (sk_test_): live keys stay locked. */
export async function createApiKey(a: { orgId: string; userId: string; name: string; kind: "secret" | "restricted"; scopes?: string[]; expiresInDays?: number }) {
  const scopes = a.kind === "secret" ? [...SCOPES] : (a.scopes ?? []).filter((s) => (SCOPES as readonly string[]).includes(s));
  if (!scopes.length) throw new Error("Au moins un scope requis");
  if (a.name.trim().length < 2 || a.name.length > 60) throw new Error("Nom invalide");
  if (Number((await q<{ n: string }>("select count(*) n from api_keys where org_id=$1 and revoked_at is null", [a.orgId]))[0].n) >= 20) throw new Error("Maximum 20 clés actives");
  const secret = `sk_test_${randomBytes(24).toString("base64url")}`;
  const exp = a.expiresInDays && a.expiresInDays > 0 ? a.expiresInDays : null;
  const id = (await q<{ id: string }>("insert into api_keys(org_id,name,kind,scopes,prefix,key_hash,expires_at,created_by) values($1,$2,$3,$4,$5,$6, case when $7::int is null then null else now()+make_interval(days=>$7::int) end,$8) returning id",
    [a.orgId, a.name.trim(), a.kind, scopes, `${secret.slice(0, 11)}…${secret.slice(-4)}`, hash(secret), exp, a.userId]))[0].id;
  return { id, secret };
}
export async function authenticateKey(header: string | null): Promise<ApiKey | null> {
  const m = /^Bearer (sk_test_[A-Za-z0-9_-]{20,80})$/.exec(header ?? ""); if (!m) return null;
  const r = await q<ApiKey>("update api_keys set last_used_at=now() where key_hash=$1 and revoked_at is null and (expires_at is null or expires_at>now()) returning id,org_id,kind,scopes", [hash(m[1])]);
  return r[0] ?? null;
}
export async function revokeApiKey(orgId: string, id: string) {
  const r = await q("update api_keys set revoked_at=now() where id=$1 and org_id=$2 and revoked_at is null returning id", [id, orgId]);
  if (!r.length) throw new Error("Clé introuvable");
}
/** Roll: issue a replacement with the same scopes; the old key keeps working for 24h to allow deployment. */
export async function rollApiKey(orgId: string, userId: string, id: string) {
  const old = (await q<{ name: string; kind: "secret" | "restricted"; scopes: string[] }>("select name,kind,scopes from api_keys where id=$1 and org_id=$2 and revoked_at is null", [id, orgId]))[0];
  if (!old) throw new Error("Clé introuvable");
  const k = await createApiKey({ orgId, userId, name: `${old.name.replace(/ \(rolled\)$/, "")} (rolled)`, kind: old.kind, scopes: old.scopes });
  await q("update api_keys set expires_at=least(coalesce(expires_at, now()+interval '24 hours'), now()+interval '24 hours') where id=$1", [id]);
  return k;
}
