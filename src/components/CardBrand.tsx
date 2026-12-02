import { SCHEME_LABEL } from "@/lib/cardmeta";
/** Compact card-scheme badge (inline, no external assets). `brand` unknown renders a neutral card chip. */
export function BrandMark({ brand, size = 22 }: { brand?: string | null; size?: number }) {
  const h = size, w = Math.round(size * 1.55), base = { width: w, height: h } as const;
  if (brand === "mastercard") return <svg role="img" aria-label="Mastercard" viewBox="0 0 38 24" {...base}><rect width="38" height="24" rx="3" fill="#fff" stroke="#d4d4d8" /><circle cx="15" cy="12" r="7" fill="#eb001b" /><circle cx="23" cy="12" r="7" fill="#f79e1b" fillOpacity=".9" /></svg>;
  if (brand === "visa") return <svg role="img" aria-label="Visa" viewBox="0 0 38 24" {...base}><rect width="38" height="24" rx="3" fill="#fff" stroke="#d4d4d8" /><text x="19" y="16.5" textAnchor="middle" fontSize="11" fontWeight="800" fontStyle="italic" fill="#1a1f71" fontFamily="Arial,sans-serif">VISA</text></svg>;
  if (brand === "cib") return <svg role="img" aria-label="CIB" viewBox="0 0 38 24" {...base}><rect width="38" height="24" rx="3" fill="#0f766e" /><text x="19" y="16" textAnchor="middle" fontSize="10" fontWeight="800" fill="#fde68a" fontFamily="Arial,sans-serif">CIB</text></svg>;
  return <svg role="img" aria-label="Carte" viewBox="0 0 38 24" {...base}><rect width="38" height="24" rx="3" fill="#f4f4f5" stroke="#d4d4d8" /><rect x="5" y="8" width="28" height="3" fill="#a1a1aa" /></svg>;
}
/** "Visa •••• 4242" like Stripe's payment-method cell. Only brand + last four ever reach the UI. */
export function CardLabel({ brand, last4, exp }: { brand?: string | null; last4?: string | null; exp?: [number | null | undefined, number | null | undefined] }) {
  if (!last4) return <span className="text-zinc-400">—</span>;
  const e = exp?.[0] && exp?.[1] ? ` · ${String(exp[0]).padStart(2, "0")}/${String(exp[1]).slice(-2)}` : "";
  return <span className="inline-flex items-center gap-2 whitespace-nowrap"><BrandMark brand={brand} size={18} /><span>{SCHEME_LABEL[brand ?? "unknown"] ?? "Carte"} <span className="font-mono tabular-nums">•••• {last4}</span><span className="text-xs text-zinc-500">{e}</span></span></span>;
}
