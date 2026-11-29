import { randomBytes } from "node:crypto";
import { derive } from "./crypto";

export type IssuedCard = { providerCardId: string; last4: string; brand: string; expMonth: number; expYear: number };
export interface CardIssuer {
  name: string; sandbox: boolean;
  createCard(i: { type: "virtual" | "physical"; cardholder: string }): Promise<IssuedCard & { status: "active" | "ordered" }>;
  setStatus(providerCardId: string, status: "active" | "frozen" | "terminated"): Promise<void>;
}
const luhn = (d: string) => { let s = 0, alt = true; for (let i = d.length - 1; i >= 0; i--) { let n = Number(d[i]); if (alt) { n *= 2; if (n > 9) n -= 9; } s += n; alt = !alt; } return (10 - (s % 10)) % 10; };
/**
 * SANDBOX issuer. Cards are explicitly TEST cards (BIN 9999 is not a real network range) and cannot be used anywhere.
 * ShyftPay stores only last4/expiry/provider id. Full PAN and CVV exist only inside the issuer-hosted reveal endpoint, derived on demand.
 */
export const sandboxIssuer: CardIssuer = {
  name: "sandbox-issuer", sandbox: true,
  async createCard(i) {
    const id = `sbxcard_${randomBytes(10).toString("hex")}`; const { pan } = sandboxCardDetails(id); const d = new Date();
    return { providerCardId: id, last4: pan.slice(-4), brand: "TEST", expMonth: d.getUTCMonth() + 1, expYear: d.getUTCFullYear() + 3, status: i.type === "physical" ? "ordered" : "active" };
  },
  async setStatus() { /* state is mirrored by ShyftPay; a real issuer would enforce it at authorization time */ },
};
export function sandboxCardDetails(providerCardId: string) {
  const h = derive(`sbx-card:${providerCardId}`);
  const body = "9999" + Array.from(h.subarray(0, 11), (b) => b % 10).join(""); const pan = body + luhn(body);
  const cvv = Array.from(h.subarray(11, 14), (b) => b % 10).join("");
  return { pan, cvv };
}
export function getCardIssuer(): CardIssuer | null {
  const p = process.env.CARD_ISSUER ?? (process.env.NODE_ENV === "production" ? "" : "sandbox");
  return p === "sandbox" && process.env.NODE_ENV !== "production" ? sandboxIssuer : null;
}
