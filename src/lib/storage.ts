import { mkdirSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { S3Client } from "@aws-sdk/client-s3";
/**
 * Private object storage adapter. Objects are already envelope-encrypted by callers (AES-256-GCM, per-file key), so the store only ever sees ciphertext.
 * - `S3_BUCKET` set  -> S3-compatible bucket (AWS, MinIO, Scaleway, R2...). Also asks for server-side encryption (`S3_SSE`, default AES256; `aws:kms` + `S3_KMS_KEY_ID` supported).
 * - otherwise       -> local directory (`UPLOAD_DIR`); dev and single-host only.
 * Keys are validated UUIDs, so callers cannot choose paths.
 */
const KEY = /^[0-9a-f-]{36}$/;
const bad = (k: string) => { if (!KEY.test(k)) throw new Error("bad storage key"); return k; };
export const usingS3 = () => !!process.env.S3_BUCKET;
const dir = () => { const d = process.env.UPLOAD_DIR ?? (process.env.PG_PATH ? join(process.env.TMPDIR ?? "/tmp", "shyftpay-test-uploads") : ".data/uploads"); mkdirSync(d, { recursive: true, mode: 0o700 }); return d; };

let client: S3Client | null = null;
/** Test hook: inject a fake client. */
export const setS3Client = (c: S3Client | null) => { client = c; };
async function s3() {
  if (client) return client;
  const { S3Client } = await import("@aws-sdk/client-s3");
  // Credentials come from the default provider chain (env AWS_*, instance/task role). Path-style is needed by MinIO and most S3-compatible stores.
  client = new S3Client({ region: process.env.S3_REGION ?? "auto", endpoint: process.env.S3_ENDPOINT || undefined, forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "1" });
  return client;
}
const prefix = () => (process.env.S3_PREFIX ?? "").replace(/^\/+|\/+$/g, "");
const objKey = (k: string) => (prefix() ? `${prefix()}/${bad(k)}` : bad(k));

export async function putObject(key: string, data: Buffer): Promise<void> {
  if (!usingS3()) { await writeFile(join(dir(), bad(key)), data, { mode: 0o600 }); return; }
  const { PutObjectCommand } = await import("@aws-sdk/client-s3"); const sse = process.env.S3_SSE ?? "AES256";
  await (await s3()).send(new PutObjectCommand({ Bucket: process.env.S3_BUCKET!, Key: objKey(key), Body: data, ContentType: "application/octet-stream", ServerSideEncryption: sse as "AES256" | "aws:kms", ...(sse === "aws:kms" && process.env.S3_KMS_KEY_ID ? { SSEKMSKeyId: process.env.S3_KMS_KEY_ID } : {}) }));
}
export async function getObject(key: string): Promise<Buffer> {
  if (!usingS3()) return readFile(join(dir(), bad(key)));
  const { GetObjectCommand } = await import("@aws-sdk/client-s3");
  const r = await (await s3()).send(new GetObjectCommand({ Bucket: process.env.S3_BUCKET!, Key: objKey(key) }));
  if (!r.Body) throw new Error("empty object");
  return Buffer.from(await r.Body.transformToByteArray());
}
