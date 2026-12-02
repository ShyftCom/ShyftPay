// Page CSP (per-request nonce) is set in src/middleware.ts via src/lib/csp.ts. API/route-handler responses never render markup: lock them down here.
const apiCsp = "default-src 'none'; frame-ancestors 'self'";
const config = {
  output: "standalone",
  serverExternalPackages: ["@electric-sql/pglite", "@node-rs/argon2", "pg"],
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  async headers() {
    return [{ source: "/pay/:path*", headers: [{ key: "Cache-Control", value: "no-store, max-age=0" }] }, { source: "/api/(.*)", headers: [{ key: "Content-Security-Policy", value: apiCsp }] }, { source: "/(.*)", headers: [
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
