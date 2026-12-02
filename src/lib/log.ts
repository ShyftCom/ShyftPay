import { traceIds } from "./telemetry";
/** Structured JSON logger with redaction of secrets and personal data. Never log request bodies. */
const RULES: [RegExp, string][] = [[/sk_test_[A-Za-z0-9_-]+/g, "sk_***"], [/whsec_[A-Za-z0-9_-]+/g, "whsec_***"], [/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer ***"], [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "***@***"], [/\b\d{13,20}\b/g, "[number]"], [/\b(?:\d[ -]?){13,19}\b/g, "[number]"], [/(password|secret|token|authorization)=([^&\s]+)/gi, "$1=***"], [/\b[0-9a-f]{64}\b/g, "[hex64]"]];
export const redact = (s: string) => RULES.reduce((a, [r, to]) => a.replace(r, to), s);
export function log(level: "info" | "warn" | "error", msg: string, meta: Record<string, unknown> = {}) {
  const line = JSON.stringify({ t: new Date().toISOString(), level, msg: redact(msg), ...(traceIds() ?? {}), ...Object.fromEntries(Object.entries(meta).map(([k, v]) => [k, typeof v === "string" ? redact(v) : v])) });
  (level === "error" ? console.error : level === "warn" ? console.warn : console.log)(line);
}
