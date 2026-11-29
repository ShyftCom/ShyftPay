import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const b32encode = (b: Buffer) => { let bits = "", out = ""; for (const x of b) bits += x.toString(2).padStart(8, "0"); for (let i = 0; i < bits.length; i += 5) out += A[parseInt(bits.slice(i, i + 5).padEnd(5, "0"), 2)]; return out; };
export const b32decode = (s: string) => { let bits = ""; for (const c of s.replace(/=+$/, "").toUpperCase()) bits += A.indexOf(c).toString(2).padStart(5, "0"); const out: number[] = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out); };
export const newSecret = () => b32encode(randomBytes(20));

export function hotp(secret: Buffer, counter: number, digits = 6) {
  const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(counter));
  const h = createHmac("sha1", secret).update(buf).digest(); const o = h[h.length - 1] & 0xf;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 10 ** digits).padStart(digits, "0");
}
export const step = (t = Date.now()) => Math.floor(t / 30_000);
/** Returns the matched time-step (±1 window) or null. Caller must reject steps <= last used (replay). */
export function verifyTotp(secretB32: string, code: string, now = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const s = b32decode(secretB32), cur = step(now);
  for (const st of [cur, cur - 1, cur + 1]) { const e = Buffer.from(hotp(s, st)), g = Buffer.from(code); if (e.length === g.length && timingSafeEqual(e, g)) return st; }
  return null;
}
export const otpauth = (secret: string, account: string) => `otpauth://totp/ShyftPay:${encodeURIComponent(account)}?secret=${secret}&issuer=ShyftPay&algorithm=SHA1&digits=6&period=30`;
export const newRecoveryCodes = (n = 8) => Array.from({ length: n }, () => { const c = b32encode(randomBytes(7)).slice(0, 10).toLowerCase(); return `${c.slice(0, 5)}-${c.slice(5)}`; });
export const hashCode = (c: string) => createHash("sha256").update(c.trim().toLowerCase()).digest("hex");
