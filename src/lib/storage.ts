import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
/** Private object storage adapter. Local disk for dev; swap for an S3-compatible private bucket in production. */
const dir = () => { const d = process.env.UPLOAD_DIR ?? (process.env.PG_PATH ? join(process.env.TMPDIR ?? "/tmp", "shyftpay-test-uploads") : ".data/uploads"); mkdirSync(d, { recursive: true, mode: 0o700 }); return d; };
const safe = (k: string) => { if (!/^[0-9a-f-]{36}$/.test(k)) throw new Error("bad storage key"); return join(dir(), k); };
export const putObject = (key: string, data: Buffer) => writeFileSync(safe(key), data, { mode: 0o600 });
export const getObject = (key: string) => readFileSync(safe(key));
