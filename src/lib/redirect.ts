/** Only same-site, allow-listed paths may be used as post-login/step-up destinations (blocks open redirects). */
export function safeNext(v: unknown, fallback = "/security", roots = ["admin", "dashboard", "security"]) {
  const s = String(v ?? ""); if (!s.startsWith("/") || s.startsWith("//") || s.includes("\\") || s.length > 200) return fallback;
  const m = /^\/([a-z]+)(\/[\w\-/]*)?$/.exec(s); return m && roots.includes(m[1]) ? s : fallback;
}

/** Landing page for each kind of account (used after verification, login, etc.). */
export const homeFor = (kind?: string | null) => kind === "staff" ? "/admin" : kind === "customer" ? "/account" : kind === "merchant" ? "/dashboard" : "/login";
