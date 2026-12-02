/** Card-data helpers. IMPORTANT: the full number (PAN), CVC and cardholder name are NEVER persisted or logged. Only brand, last 4, expiry and a keyed fingerprint are kept. */
export type Scheme = "visa" | "mastercard" | "cib";
export const SCHEMES: Scheme[] = ["cib", "visa", "mastercard"];
export const SCHEME_LABEL: Record<string, string> = { visa: "Visa", mastercard: "Mastercard", cib: "CIB", unknown: "Carte" };
export const digits = (s: string) => s.replace(/[\s-]/g, "");
export function luhn(pan: string) { if (!/^\d{12,19}$/.test(pan)) return false; let sum = 0, alt = false; for (let i = pan.length - 1; i >= 0; i--) { let d = +pan[i]; if (alt) { d *= 2; if (d > 9) d -= 9; } sum += d; alt = !alt; } return sum % 10 === 0; }
/** Visa/Mastercard are recognised from the number's prefix (IIN). CIB cards cannot be reliably recognised from a prefix, so CIB is chosen explicitly by the customer. */
export const detectScheme = (pan: string): "visa" | "mastercard" | null => /^4/.test(pan) ? "visa" : /^(5[1-5]|2(2[2-9]\d|[3-6]\d\d|7[01]\d|720))/.test(pan) ? "mastercard" : null;
export const last4 = (pan: string) => pan.slice(-4);
export const maskedLabel = (brand: string | null | undefined, l4: string | null | undefined) => l4 ? `${SCHEME_LABEL[brand ?? "unknown"] ?? "Carte"} •••• ${l4}` : "—";

export type CardInput = { pan: string; expMonth: number; expYear: number; cvc: string; scheme: Scheme; name?: string };
export class CardError extends Error {}
/** Validates format only (Luhn, scheme match, expiry, CVC). Messages are generic: they never echo submitted values. */
export function validateCard(i: CardInput, now = new Date()): { pan: string; brand: Scheme } {
  const pan = digits(i.pan);
  if (!luhn(pan)) throw new CardError("Numéro de carte invalide");
  const d = detectScheme(pan);
  if (i.scheme !== "cib" && d !== i.scheme) throw new CardError(`Ce numéro n’est pas une carte ${SCHEME_LABEL[i.scheme]}`);
  const y = i.expYear < 100 ? 2000 + i.expYear : i.expYear;
  if (!Number.isInteger(i.expMonth) || i.expMonth < 1 || i.expMonth > 12 || !Number.isInteger(y) || y > now.getUTCFullYear() + 25) throw new CardError("Date d’expiration invalide");
  if (y < now.getUTCFullYear() || (y === now.getUTCFullYear() && i.expMonth < now.getUTCMonth() + 1)) throw new CardError("Carte expirée");
  if (!/^\d{3}$/.test(i.cvc)) throw new CardError("Code de sécurité invalide");
  return { pan, brand: i.scheme === "cib" ? "cib" : (d as Scheme) };
}
