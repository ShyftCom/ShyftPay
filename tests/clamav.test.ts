import { describe, it, expect, afterEach } from "vitest";
import { createServer, type Server } from "node:net";
import { scan, clamdScan, ScannerUnavailable } from "@/lib/scan";
import { checkEnv } from "@/lib/env";

let srv: Server | null = null; let received = Buffer.alloc(0);
/** Minimal fake clamd: records the INSTREAM payload, answers with the configured line. */
const fake = (reply: string | null) => new Promise<number>((res) => {
  received = Buffer.alloc(0);
  srv = createServer((s) => { s.on("data", (d) => { received = Buffer.concat([received, Buffer.from(d)]); if (received.subarray(-4).equals(Buffer.alloc(4))) { if (reply !== null) s.end(reply + "\0"); } }); }).listen(0, "127.0.0.1", () => res((srv!.address() as { port: number }).port));
});
afterEach(async () => { delete process.env.CLAMAV_HOST; delete process.env.CLAMAV_PORT; await new Promise((r) => (srv ? srv.close(() => r(null)) : r(null))); srv = null; });
const use = (port: number) => { process.env.CLAMAV_HOST = "127.0.0.1"; process.env.CLAMAV_PORT = String(port); process.env.CLAMAV_TIMEOUT_MS = "1500"; };
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100000, 7)]);

describe("ClamAV integration", () => {
  it("streams the file in the INSTREAM protocol and accepts an OK verdict", async () => {
    const port = await fake("stream: OK"); use(port);
    expect((await scan(PNG, "image/png")).clean).toBe(true);
    expect(received.subarray(0, 10).toString()).toBe("zINSTREAM\0");
    let off = 10, total = 0; while (true) { const n = received.readUInt32BE(off); off += 4; if (n === 0) break; total += n; off += n; } expect(total).toBe(PNG.length);
  });
  it("rejects a FOUND verdict with the signature name", async () => {
    const port = await fake("stream: Win.Test.EICAR_HDB-1 FOUND"); use(port);
    const r = await scan(PNG, "image/png"); expect(r.clean).toBe(false); expect(r.reason).toContain("Win.Test.EICAR_HDB-1");
  });
  it("fails closed: unreachable, silent or garbled scanner rejects the upload", async () => {
    use(1); await expect(scan(PNG, "image/png")).rejects.toBeInstanceOf(ScannerUnavailable);
    const port = await fake(null); use(port); await expect(scan(PNG, "image/png")).rejects.toBeInstanceOf(ScannerUnavailable);
    await new Promise((r) => srv!.close(() => r(null))); const p2 = await fake("stream: ERROR"); use(p2); await expect(scan(PNG, "image/png")).rejects.toBeInstanceOf(ScannerUnavailable);
  });
  it("heuristics still run first and do not need the engine", async () => { use(1); expect((await scan(Buffer.from("%PDF-1.4 /JavaScript"), "application/pdf")).clean).toBe(false); });
  it("works without CLAMAV_HOST (heuristic only) and env check warns in production", async () => {
    expect((await scan(PNG, "image/png")).clean).toBe(true);
    const base = { NODE_ENV: "production", DATABASE_URL: "postgres://x@db/x?sslmode=require", APP_ENC_KEY: Buffer.alloc(32, 1).toString("base64"), APP_ORIGIN: "https://p.example.dz" };
    expect(checkEnv(base).warnings.join()).toMatch(/CLAMAV_HOST/); expect(checkEnv({ ...base, CLAMAV_HOST: "clamav" }).warnings.join()).not.toMatch(/CLAMAV_HOST/); expect(checkEnv({ ...base, CLAMAV_HOST: "c", CLAMAV_PORT: "x" }).ok).toBe(false);
  });
  it("clamdScan helper is exported for direct use", () => { expect(typeof clamdScan).toBe("function"); });
});
