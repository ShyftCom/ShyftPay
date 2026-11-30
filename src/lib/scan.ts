import { createHash } from "node:crypto";
export const MAX_BYTES = 5 * 1024 * 1024;
export type Detected = { mime: "application/pdf" | "image/png" | "image/jpeg"; ext: string };
/** Type is decided from magic bytes only; client-declared MIME and extension are never trusted. */
export function sniff(b: Buffer): Detected | null {
  if (b.subarray(0, 5).toString("latin1") === "%PDF-") return { mime: "application/pdf", ext: "pdf" };
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: "image/png", ext: "png" };
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  return null;
}
const EICAR = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";
/** Built-in heuristics: EICAR + active PDF content. Always runs first; cheap and offline. */
export function scanHeuristic(b: Buffer, mime: string): { clean: boolean; reason?: string } {
  const s = b.toString("latin1");
  if (s.includes(EICAR)) return { clean: false, reason: "signature de test antivirus" };
  if (mime === "application/pdf" && /\/(JavaScript|JS|Launch|EmbeddedFile|OpenAction)\b/.test(s)) return { clean: false, reason: "contenu PDF actif" };
  return { clean: true };
}

/** clamd INSTREAM client (TCP). Chunked, size-limited by clamd's StreamMaxLength. Throws on any transport/protocol problem so callers fail CLOSED. */
export async function clamdScan(b: Buffer, o: { host: string; port: number; timeoutMs: number }): Promise<{ clean: boolean; reason?: string }> {
  const { connect } = await import("node:net");
  return new Promise((resolve, reject) => {
    const sock = connect({ host: o.host, port: o.port }); let out = ""; let done = false;
    const end = (f: () => void) => { if (done) return; done = true; sock.destroy(); f(); };
    sock.setTimeout(o.timeoutMs, () => end(() => reject(new Error("clamd timeout"))));
    sock.on("error", (e) => end(() => reject(e)));
    sock.on("data", (d) => { out += d.toString("utf8"); });
    sock.on("close", () => end(() => {
      const r = out.replace(/\0/g, "").trim();
      if (/OK$/.test(r)) resolve({ clean: true });
      else if (/FOUND$/.test(r)) resolve({ clean: false, reason: `malware détecté (${r.replace(/^stream:\s*/, "").replace(/\s*FOUND$/, "").slice(0, 60)})` });
      else reject(new Error(`clamd: ${r.slice(0, 80) || "empty response"}`));
    }));
    sock.on("connect", () => {
      sock.write("zINSTREAM\0");
      for (let off = 0; off < b.length; off += 65536) { const c = b.subarray(off, off + 65536), len = Buffer.alloc(4); len.writeUInt32BE(c.length); sock.write(len); sock.write(c); }
      sock.write(Buffer.alloc(4)); // zero-length chunk ends the stream
    });
  });
}
export const clamavEnabled = () => !!process.env.CLAMAV_HOST;
export class ScannerUnavailable extends Error { constructor() { super("Analyse antivirus indisponible : réessayez dans quelques instants"); } }

/** Malware gate. Heuristics first; if CLAMAV_HOST is set, the file must also pass ClamAV. Fail-closed: scanner errors reject the upload (ScannerUnavailable) rather than letting an unscanned file through. */
export async function scan(b: Buffer, mime: string): Promise<{ clean: boolean; reason?: string }> {
  const h = scanHeuristic(b, mime); if (!h.clean || !clamavEnabled()) return h;
  try { return await clamdScan(b, { host: process.env.CLAMAV_HOST!, port: Number(process.env.CLAMAV_PORT ?? 3310), timeoutMs: Number(process.env.CLAMAV_TIMEOUT_MS ?? 20000) }); }
  catch { throw new ScannerUnavailable(); }
}
export const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");
export const safeName = (n: string) => n.replace(/[^\w.\- ()àâçéèêëîïôûùüÿœ]/gi, "_").slice(0, 80) || "document";
