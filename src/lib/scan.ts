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
/** Placeholder malware gate: EICAR + active-content heuristics. A real engine (ClamAV/ICAP) must replace this before production. */
export function scan(b: Buffer, mime: string): { clean: boolean; reason?: string } {
  const s = b.toString("latin1");
  if (s.includes(EICAR)) return { clean: false, reason: "signature de test antivirus" };
  if (mime === "application/pdf" && /\/(JavaScript|JS|Launch|EmbeddedFile|OpenAction)\b/.test(s)) return { clean: false, reason: "contenu PDF actif" };
  return { clean: true };
}
export const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");
export const safeName = (n: string) => n.replace(/[^\w.\- ()àâçéèêëîïôûùüÿœ]/gi, "_").slice(0, 80) || "document";
