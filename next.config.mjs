const prod = process.env.NODE_ENV === "production";
// Production CSP: no eval, no plugins, same-origin framing only. Next.js needs inline bootstrap scripts, so script-src keeps 'unsafe-inline'
// (moving to per-request nonces is tracked in docs/PRODUCTION_CHECKLIST.md).
const csp = [
  "default-src 'self'", "img-src 'self' data:", "style-src 'self' 'unsafe-inline'",
  `script-src 'self' 'unsafe-inline'${prod ? "" : " 'unsafe-eval'"}`, `connect-src 'self'${prod ? "" : " ws:"}`,
  "object-src 'none'", "frame-ancestors 'self'", "base-uri 'self'", "form-action 'self'", ...(prod ? ["upgrade-insecure-requests"] : []),
].join("; ");
const config = {
  output: "standalone",
  serverExternalPackages: ["@electric-sql/pglite", "@node-rs/argon2", "pg"],
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  async headers() {
    return [{ source: "/(.*)", headers: [
      { key: "Content-Security-Policy", value: csp },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "SAMEORIGIN" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
      { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
      { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
      { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
      { key: "X-DNS-Prefetch-Control", value: "off" },
    ] }];
  },
};
export default config;
