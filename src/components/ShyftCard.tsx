import type { CSSProperties } from "react";

/**
 * ShyftPay card artwork (design: shyftpay-cards.html). Pure SVG, server-safe, themed independent of light/dark.
 * Security: only the last 4 digits are ever drawn; `cvv` is rendered only when the caller passes it (after an explicit, MFA-gated reveal).
 * Sandbox cards are labelled on the artwork. `uid` keeps gradient ids unique when several cards share a page.
 */
export type CardVariant = "virtual" | "physical-front" | "physical-back";
export type CardState = "active" | "frozen" | "inactive";
export type ShyftCardProps = {
  variant?: CardVariant; uid: string; last4?: string | null; name?: string; holder?: string; expiry?: string; cvv?: string; cardId?: string;
  state?: CardState; sandbox?: boolean; stateLabel?: string; label?: string; className?: string;
};
const FONT: CSSProperties = { fontFamily: "var(--font-inter), -apple-system, ui-sans-serif, system-ui, 'Segoe UI', Helvetica, Arial, sans-serif" };
const up = (s?: string) => (s ?? "").toUpperCase();

export function expiryOf(m?: number | null, y?: number | null) { return m && y ? `${String(m).padStart(2, "0")}/${String(y).slice(-2)}` : "--/--"; }

export default function ShyftCard({ variant = "virtual", uid, last4, name, holder, expiry = "--/--", cvv = "•••", cardId, state = "active", sandbox = true, stateLabel, label, className = "" }: ShyftCardProps) {
  const id = (s: string) => `${s}-${uid}`;
  const number = `•••• •••• •••• ${last4 ?? "••••"}`;
  const Logo = ({ y = 38, size = 24, x = 23, anchor }: { y?: number; size?: number; x?: number; anchor?: "end" }) => (
    <text x={x} y={y} fill="#fff" fontSize={size} fontWeight={700} textAnchor={anchor}>ShyftPay<tspan fill="#c084fc">.</tspan></text>);
  const Overlay = () => state === "active" ? null : (
    <g>
      <rect width="340" height="214" rx="17" fill={state === "frozen" ? "#0b1530" : "#0b0712"} fillOpacity={state === "frozen" ? 0.5 : 0.62} />
      <rect x="105" y="86" width="130" height="24" rx="12" fill="#000" fillOpacity=".55" stroke="#fff" strokeOpacity=".3" />
      <text x="170" y="102.5" fill="#fff" fontSize="11" fontWeight={700} letterSpacing="2.5" textAnchor="middle">{(stateLabel ?? (state === "frozen" ? "FROZEN" : "INACTIVE")).toUpperCase()}</text>
    </g>);
  const Sandbox = ({ y = 204 }: { y?: number }) => sandbox ? <text x="24" y={y} fontSize="7" fill="#e9d5ff" fillOpacity=".85" letterSpacing="1.2">SANDBOX · TEST CARD</text> : null;
  const wrap = `block w-full max-w-[400px] aspect-[340/214] rounded-[17px] shadow-[0_20px_40px_-12px_rgba(112,56,207,.45),0_2px_6px_rgba(0,0,0,.4)] ${className}`;
  const aria = label ?? (variant === "virtual" ? "ShyftPay virtual card" : variant === "physical-front" ? "ShyftPay physical card front" : "ShyftPay physical card back");

  if (variant === "physical-back") return (
    <svg className={wrap} style={FONT} viewBox="0 0 340 214" xmlns="http://www.w3.org/2000/svg" role="img" aria-label={aria}>
      <defs>
        <linearGradient id={id("spb-bg")} x1="1" y1="0" x2="0" y2="1"><stop stopColor="#0b0712" /><stop offset=".55" stopColor="#24133f" /><stop offset="1" stopColor="#4a249a" /></linearGradient>
        <pattern id={id("spb-sig")} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#ede9fe" /><path d="M0 0 V6" stroke="#c4b5fd" strokeWidth="2" /></pattern>
        <clipPath id={id("spb-clip")}><rect width="340" height="214" rx="17" /></clipPath>
      </defs>
      <g clipPath={`url(#${id("spb-clip")})`}>
        <rect width="340" height="214" fill={`url(#${id("spb-bg")})`} />
        <circle cx="25" cy="214" r="110" stroke="#c084fc" strokeOpacity=".12" fill="none" /><circle cx="25" cy="214" r="135" stroke="#c084fc" strokeOpacity=".08" fill="none" />
        <rect y="22" width="340" height="40" fill="#08060c" />
      </g>
      <rect x=".5" y=".5" width="339" height="213" rx="16.5" fill="none" stroke="#fff" strokeOpacity=".08" />
      <rect x="24" y="80" width="226" height="30" rx="3" fill={`url(#${id("spb-sig")})`} />
      <rect x="256" y="80" width="60" height="30" rx="3" fill="#fff" />
      <text x="286" y="100" fontSize="13" fill="#181027" textAnchor="middle" fontStyle="italic">{cvv}</text>
      <text x="286" y="122" fontSize="7.5" fill="#c4b5fd" textAnchor="middle" letterSpacing=".5">CVV</text>
      <text x="24" y="140" fontSize="8.5" fill="#d8b4fe">Lost or stolen? Freeze this card instantly</text>
      <text x="24" y="152" fontSize="8.5" fill="#d8b4fe">from your ShyftPay dashboard.</text>
      <text x="24" y="186" fontSize="8" fill="#a78bfa" letterSpacing=".5">CARD ID · {cardId ?? "SP-0000-0000"}</text>
      <Sandbox y={202} />
      <Logo x={316} y={188} size={18} anchor="end" />
      <Overlay />
    </svg>);

  if (variant === "physical-front") return (
    <svg className={wrap} style={FONT} viewBox="0 0 340 214" xmlns="http://www.w3.org/2000/svg" role="img" aria-label={aria}>
      <defs>
        <linearGradient id={id("spp-bg")} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#0b0712" /><stop offset=".55" stopColor="#24133f" /><stop offset="1" stopColor="#4a249a" /></linearGradient>
        <linearGradient id={id("spp-sheen")} x1="0" y1="0" x2="1" y2="0"><stop stopColor="#fff" stopOpacity="0" /><stop offset=".5" stopColor="#fff" stopOpacity=".06" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
        <linearGradient id={id("spp-chip")} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#f3e3b5" /><stop offset=".45" stopColor="#cbab6a" /><stop offset="1" stopColor="#8f7440" /></linearGradient>
        <pattern id={id("spp-brush")} width="4" height="4" patternUnits="userSpaceOnUse"><path d="M0 0 H4" stroke="#fff" strokeOpacity=".025" /></pattern>
        <clipPath id={id("spp-clip")}><rect width="340" height="214" rx="17" /></clipPath>
      </defs>
      <g clipPath={`url(#${id("spp-clip")})`}>
        <rect width="340" height="214" fill={`url(#${id("spp-bg")})`} /><rect width="340" height="214" fill={`url(#${id("spp-brush")})`} />
        <rect x="-60" width="200" height="214" fill={`url(#${id("spp-sheen")})`} transform="skewX(-20)" />
        <circle cx="315" cy="6" r="105" stroke="#c084fc" strokeOpacity=".14" fill="none" /><circle cx="315" cy="6" r="130" stroke="#c084fc" strokeOpacity=".10" fill="none" />
      </g>
      <rect x=".5" y=".5" width="339" height="213" rx="16.5" fill="none" stroke="#fff" strokeOpacity=".08" />
      <Logo />
      <rect x="24" y="63" width="38" height="29" rx="6" fill={`url(#${id("spp-chip")})`} />
      <path d="M24 73 H62 M24 82 H62 M39 63 V92 M48 63 V92" stroke="#7a6236" strokeOpacity=".8" fill="none" />
      <rect x="39" y="73" width="9" height="9" rx="1.5" fill={`url(#${id("spp-chip")})`} stroke="#7a6236" strokeOpacity=".8" />
      <g transform="translate(72 66)" stroke="#fff" strokeOpacity=".85" strokeWidth="1.8" fill="none" strokeLinecap="round"><path d="M2 6 Q6 11 2 16" /><path d="M7 3 Q13 11 7 19" /><path d="M12 0 Q20 11 12 22" /></g>
      <text x="25" y="131" fill="#000" fillOpacity=".55" fontSize="21" letterSpacing="3">{number}</text>
      <text x="24" y="130" fill="#f5f3ff" fontSize="21" letterSpacing="3">{number}</text>
      <text x="24" y="163" fontSize="9" fill="#c4b5fd" letterSpacing=".5">CARDHOLDER</text>
      <text x="24" y="182" fontSize="13" fill="#fff" letterSpacing=".5">{up(holder) || "CARDHOLDER NAME"}</text>
      <text x="196" y="163" fontSize="9" fill="#c4b5fd" letterSpacing=".5">VALID THRU</text>
      <text x="196" y="182" fontSize="13" fill="#fff">{expiry}</text>
      <text x="316" y="182" fill="#fff" fontSize="12" fontWeight={600} letterSpacing="1" textAnchor="end">SHYFTPAY</text>
      <Sandbox />
      <Overlay />
    </svg>);

  return (
    <svg className={wrap} style={FONT} viewBox="0 0 340 214" xmlns="http://www.w3.org/2000/svg" role="img" aria-label={aria}>
      <defs>
        <linearGradient id={id("spv-bg")} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#181027" /><stop offset="1" stopColor="#7038cf" /></linearGradient>
        <radialGradient id={id("spv-glow")} cx="0.92" cy="0.05" r="0.75"><stop stopColor="#c084fc" stopOpacity=".45" /><stop offset="1" stopColor="#c084fc" stopOpacity="0" /></radialGradient>
        <clipPath id={id("spv-clip")}><rect width="340" height="214" rx="17" /></clipPath>
      </defs>
      <g clipPath={`url(#${id("spv-clip")})`}>
        <rect width="340" height="214" fill={`url(#${id("spv-bg")})`} /><rect width="340" height="214" fill={`url(#${id("spv-glow")})`} />
        <circle cx="315" cy="6" r="105" stroke="#fff" strokeOpacity=".08" fill="none" /><circle cx="315" cy="6" r="130" stroke="#fff" strokeOpacity=".08" fill="none" /><circle cx="315" cy="6" r="155" stroke="#fff" strokeOpacity=".05" fill="none" />
      </g>
      <Logo />
      <rect x="258" y="22" width="60" height="19" rx="9.5" fill="#fff" fillOpacity=".12" stroke="#fff" strokeOpacity=".25" />
      <text x="288" y="35" fill="#e9d5ff" fontSize="9" fontWeight={600} letterSpacing="1.5" textAnchor="middle">VIRTUAL</text>
      <rect x="24" y="63" width="36" height="28" rx="6" fill="#fff" fillOpacity=".08" stroke="#e9d5ff" strokeOpacity=".6" strokeDasharray="3 2" />
      <path d="M24 73 H60 M24 81 H60 M38 63 V91 M47 63 V91" stroke="#e9d5ff" strokeOpacity=".35" fill="none" />
      <g transform="translate(70 66)" stroke="#fff" strokeOpacity=".85" strokeWidth="1.8" fill="none" strokeLinecap="round"><path d="M2 6 Q6 11 2 16" /><path d="M7 3 Q13 11 7 19" /><path d="M12 0 Q20 11 12 22" /></g>
      <text x="24" y="130" fill="#fff" fontSize="21" letterSpacing="3">{number}</text>
      <text x="24" y="163" fontSize="9" fill="#d8b4fe" letterSpacing=".5">CARD NAME</text>
      <text x="24" y="182" fontSize="13" fill="#fff">{up(name) || "CARD NAME"}</text>
      <text x="196" y="163" fontSize="9" fill="#d8b4fe" letterSpacing=".5">EXPIRES</text>
      <text x="196" y="182" fontSize="13" fill="#fff">{expiry}</text>
      <text x="316" y="182" fill="#fff" fontSize="12" fontWeight={600} letterSpacing="1" textAnchor="end">SHYFTPAY</text>
      <Sandbox />
      <Overlay />
    </svg>);
}
