import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

let key: Buffer | undefined;
function getKey() {
  if (key) return key;
  const env = process.env.APP_ENC_KEY;
  if (env) key = Buffer.from(env, "base64");
  else if (process.env.NODE_ENV === "production") throw new Error("APP_ENC_KEY required in production (use a KMS/HSM-backed key)");
  else if (process.env.PG_PATH) key = Buffer.alloc(32, 7); // tests
  else {
    mkdirSync(".data", { recursive: true });
    if (!existsSync(".data/enc.key")) writeFileSync(".data/enc.key", randomBytes(32).toString("base64"), { mode: 0o600 });
    key = Buffer.from(readFileSync(".data/enc.key", "utf8").trim(), "base64");
  }
  if (key.length !== 32) throw new Error("Encryption key must be 32 bytes");
  return key;
}
/** AES-256-GCM, random 96-bit IV, versioned envelope "v1.iv.tag.ct" (base64url). Dev key file only — production must use KMS. */
export function encrypt(plain: string) {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", getKey(), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}
export function decrypt(token: string) {
  const [v, iv, tag, ct] = token.split(".");
  if (v !== "v1") throw new Error("Unknown ciphertext version");
  const d = createDecipheriv("aes-256-gcm", getKey(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
}

/** Envelope encryption for files: random per-file data key (AES-256-GCM); the data key is wrapped with the master key. Output: iv(12)|tag(16)|ciphertext. */
export function encryptFile(data: Buffer) {
  const dek = randomBytes(32), iv = randomBytes(12), c = createCipheriv("aes-256-gcm", dek, iv);
  const ct = Buffer.concat([c.update(data), c.final()]);
  return { blob: Buffer.concat([iv, c.getAuthTag(), ct]), dekEnc: encrypt(dek.toString("base64")) };
}
export function decryptFile(blob: Buffer, dekEnc: string) {
  const dek = Buffer.from(decrypt(dekEnc), "base64"), d = createDecipheriv("aes-256-gcm", dek, blob.subarray(0, 12));
  d.setAuthTag(blob.subarray(12, 28));
  return Buffer.concat([d.update(blob.subarray(28)), d.final()]);
}

/** Keyed blind index: lets us detect the same identifier across merchants without storing or comparing plaintext. */
export const blindIndex = (field: string, value: string) => createHmac("sha256", getKey()).update(`bi:${field}:${value.replace(/[\s./-]/g, "").toLowerCase()}`).digest("hex");

/** Stateless signed token (HMAC-SHA256, domain-separated). Used for unsubscribe links; carries no secrets. */
export function signToken(purpose: string, data: string) { const b = Buffer.from(data).toString("base64url"); return `${b}.${createHmac("sha256", getKey()).update(`tok:${purpose}:${b}`).digest("base64url")}`; }
export function verifyToken(purpose: string, token: string): string | null {
  const [b, sig] = token.split("."); if (!b || !sig) return null;
  const exp = Buffer.from(createHmac("sha256", getKey()).update(`tok:${purpose}:${b}`).digest("base64url")), got = Buffer.from(sig);
  return exp.length === got.length && timingSafeEqual(exp, got) ? Buffer.from(b, "base64url").toString() : null;
}

/** Domain-separated deterministic bytes from the master key (e.g. sandbox issuer card numbers). */
export const derive = (purpose: string) => createHmac("sha256", getKey()).update(`derive:${purpose}`).digest();
