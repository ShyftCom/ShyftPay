import { describe, it, expect, afterEach } from "vitest";
import { randomUUID } from "node:crypto";
import { putObject, getObject, setS3Client, usingS3 } from "@/lib/storage";
import { checkEnv } from "@/lib/env";
import type { S3Client } from "@aws-sdk/client-s3";

const store = new Map<string, any>();
const fake = { send: async (c: any) => { const n = c.constructor.name, i = c.input; if (n === "PutObjectCommand") { store.set(`${i.Bucket}/${i.Key}`, i); return {}; } const o = store.get(`${i.Bucket}/${i.Key}`); if (!o) throw new Error("NoSuchKey"); return { Body: { transformToByteArray: async () => new Uint8Array(o.Body) } }; } } as unknown as S3Client;
afterEach(() => { delete process.env.S3_BUCKET; delete process.env.S3_PREFIX; delete process.env.S3_SSE; setS3Client(null); store.clear(); });

describe("storage adapter", () => {
  it("round-trips on local disk by default", async () => { const k = randomUUID(); await putObject(k, Buffer.from("cipher")); expect(usingS3()).toBe(false); expect((await getObject(k)).toString()).toBe("cipher"); });
  it("uses S3 with SSE, prefix and ciphertext only when S3_BUCKET is set", async () => {
    process.env.S3_BUCKET = "b"; process.env.S3_PREFIX = "/up/"; setS3Client(fake); const k = randomUUID();
    await putObject(k, Buffer.from([1, 2, 3])); const put = store.get(`b/up/${k}`); expect(put.ServerSideEncryption).toBe("AES256"); expect(put.ContentType).toBe("application/octet-stream");
    expect([...(await getObject(k))]).toEqual([1, 2, 3]);
    process.env.S3_SSE = "aws:kms"; await putObject(k, Buffer.from("x")); expect(store.get(`b/up/${k}`).ServerSideEncryption).toBe("aws:kms");
  });
  it("rejects non-UUID keys (no path traversal) in both backends", async () => {
    await expect(putObject("../etc/passwd", Buffer.from("x"))).rejects.toThrow("bad storage key"); process.env.S3_BUCKET = "b"; setS3Client(fake); await expect(getObject("a/../b")).rejects.toThrow("bad storage key");
  });
  it("production env check validates S3 settings", () => {
    const base = { NODE_ENV: "production", DATABASE_URL: "postgres://x@db/x?sslmode=require", APP_ENC_KEY: Buffer.alloc(32, 1).toString("base64"), APP_ORIGIN: "https://pay.example.dz", S3_BUCKET: "b" };
    expect(checkEnv(base).ok).toBe(true); expect(checkEnv({ ...base, S3_ENDPOINT: "http://minio:9000" }).ok).toBe(false); expect(checkEnv({ ...base, S3_SSE: "none" }).ok).toBe(false);
    expect(checkEnv(base).warnings.join()).not.toMatch(/UPLOAD_DIR/);
  });
});
