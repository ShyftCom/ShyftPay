/** Content-Security-Policy builder (edge-safe: no Node imports). A fresh nonce per request is attached to Next.js's own scripts; 'strict-dynamic' lets those load their chunks. */
// Static inline script from src/app/layout.tsx (theme init, runs before paint). Allowed by hash so the layout needs no nonce plumbing.
// tests/csp.test.ts recomputes the hash from layout.tsx, so editing that script without updating this value fails CI.
export const THEME_SCRIPT_HASH = "sha256-km4EuoTu+Yf8CoOU3SP5mS7U7sFX8yoZ9l4Xr1PE6eI=";
/** `ancestors`: for the hosted card-fields route (/embed/pay/*) only, the merchant origins allowed to frame it (plus ourselves). Undefined = every other page: same-origin only. Never a wildcard. */
export function buildCsp(nonce: string, prod: boolean, ancestors?: string[]) {
  return [
    "default-src 'self'", "img-src 'self' data:",
    "style-src 'self' 'unsafe-inline'", // React/Next inline style attributes; styles cannot execute code
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' '${THEME_SCRIPT_HASH}'${prod ? "" : " 'unsafe-eval'"}`,
    `connect-src 'self'${prod ? "" : " ws:"}`, "font-src 'self' data:", "object-src 'none'", `frame-ancestors ${["'self'", ...(ancestors ?? []).filter((o) => /^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/i.test(o))].join(" ")}`, "base-uri 'self'", "form-action 'self'",
    ...(prod ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}
export const API_CSP = "default-src 'none'; frame-ancestors 'self'";
