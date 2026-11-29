import { describe, it, expect } from "vitest";
import { hotp, verifyTotp, b32encode, b32decode, newRecoveryCodes, step } from "@/lib/totp";
import { encrypt, decrypt } from "@/lib/crypto";

describe("totp", () => {
  const secret = Buffer.from("12345678901234567890");
  it("matches RFC 6238 vectors (SHA1)", () => {
    expect(hotp(secret, Math.floor(59 / 30), 8)).toBe("94287082");
    expect(hotp(secret, Math.floor(1111111109 / 30), 8)).toBe("07081804");
    expect(hotp(secret, Math.floor(2000000000 / 30), 8)).toBe("69279037");
  });
  it("base32 roundtrip", () => { const b = Buffer.from("hello-shyftpay"); expect(b32decode(b32encode(b)).equals(b)).toBe(true); });
  it("accepts current/adjacent step, rejects others and malformed", () => {
    const s = b32encode(secret), now = 1_700_000_000_000, st = step(now);
    expect(verifyTotp(s, hotp(secret, st), now)).toBe(st);
    expect(verifyTotp(s, hotp(secret, st - 1), now)).toBe(st - 1);
    expect(verifyTotp(s, hotp(secret, st - 3), now)).toBeNull();
    expect(verifyTotp(s, "12345", now)).toBeNull();
    expect(verifyTotp(s, "abcdef", now)).toBeNull();
  });
  it("recovery codes are unique", () => { const c = newRecoveryCodes(); expect(new Set(c).size).toBe(8); expect(c[0]).toMatch(/^[a-z2-7]{5}-[a-z2-7]{5}$/); });
});
describe("crypto", () => {
  it("AES-256-GCM roundtrip, unique IVs, tamper detection", () => {
    const a = encrypt("secret"), b = encrypt("secret");
    expect(a).not.toBe(b); expect(decrypt(a)).toBe("secret");
    const parts = a.split("."); parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => decrypt(parts.join("."))).toThrow();
  });
});
