/** Fail-fast configuration checks. In production these are errors (the app refuses to start); in development they are advisory. */
export function checkEnv(env: Record<string, string | undefined> = process.env) {
  const errors: string[] = [], warnings: string[] = []; const prod = env.NODE_ENV === "production";
  const need = (cond: boolean, msg: string) => { if (!cond) errors.push(msg); };
  if (prod) {
    need(!!env.DATABASE_URL, "DATABASE_URL is required (embedded PGlite is development-only)");
    const key = env.APP_ENC_KEY ? Buffer.from(env.APP_ENC_KEY, "base64") : null; need(!!key && key.length === 32, "APP_ENC_KEY must be a base64-encoded 32-byte key (KMS/HSM-backed)");
    need(!!env.APP_ORIGIN && /^https:\/\/[^/]+$/.test(env.APP_ORIGIN) && !/localhost|127\.0\.0\.1/.test(env.APP_ORIGIN), "APP_ORIGIN must be the public https origin (no localhost)");
    for (const bad of ["SEED_PASSWORD", "WEBHOOK_ALLOW_LOOPBACK", "PG_PATH"]) need(!env[bad], `${bad} must not be set in production`);
    need(!env.BANKING_PROVIDER || env.BANKING_PROVIDER !== "sandbox", "BANKING_PROVIDER=sandbox is not allowed in production"); need(!env.CARD_ISSUER || env.CARD_ISSUER !== "sandbox", "CARD_ISSUER=sandbox is not allowed in production");
    need(!env.EMAIL_PROVIDER || env.EMAIL_PROVIDER !== "sandbox", "EMAIL_PROVIDER=sandbox is not allowed in production"); need(!env.SCREENING_PROVIDER || env.SCREENING_PROVIDER !== "sandbox", "SCREENING_PROVIDER=sandbox is not allowed in production");
    if (!env.EMAIL_PROVIDER || env.EMAIL_PROVIDER === "none") warnings.push("No email provider: verification, reset and notification emails will stay queued");
    if (env.EMAIL_PROVIDER === "brevo" && !env.EMAIL_WEBHOOK_SECRET) warnings.push("EMAIL_WEBHOOK_SECRET missing: bounce/complaint callbacks are rejected");
    if (!env.BANKING_PROVIDER) warnings.push("No banking partner: bank linking and transfers are disabled"); if (!env.CARD_ISSUER) warnings.push("No card issuer: card issuing is disabled"); if (!env.SCREENING_PROVIDER) warnings.push("No sanctions/PEP screening provider: merchants cannot be marked clear");
    if (!env.CLAMAV_HOST) warnings.push("CLAMAV_HOST not set: uploads only get the built-in heuristic scan (no real antivirus engine)");
    if (env.CLAMAV_HOST) need(!env.CLAMAV_PORT || /^\d{2,5}$/.test(env.CLAMAV_PORT), "CLAMAV_PORT must be a port number");
    if (env.SCREENING_PROVIDER === "opensanctions") { need(!!env.OPENSANCTIONS_API_KEY, "OPENSANCTIONS_API_KEY is required when SCREENING_PROVIDER=opensanctions"); need(!env.OPENSANCTIONS_URL || /^https:\/\//.test(env.OPENSANCTIONS_URL), "OPENSANCTIONS_URL must be https"); warnings.push("OpenSanctions adapter is UNVERIFIED against the live service and sends subject names to a third party"); }
    if (env.S3_BUCKET) { need(!env.S3_ENDPOINT || /^https:\/\//.test(env.S3_ENDPOINT), "S3_ENDPOINT must be https"); need(!env.S3_SSE || ["AES256", "aws:kms"].includes(env.S3_SSE), "S3_SSE must be AES256 or aws:kms"); }
    else if (!env.UPLOAD_DIR) warnings.push("UPLOAD_DIR not set: documents are stored in .data/uploads (use a persistent encrypted volume or object storage)");
    if (env.DATABASE_URL && !/sslmode=(require|verify)/.test(env.DATABASE_URL) && !env.PGSSLMODE && !/@(localhost|127\.0\.0\.1|postgres|db)[:/]/.test(env.DATABASE_URL)) warnings.push("Database connection does not enforce TLS (add sslmode=require)");
    const ote = env.OTEL_EXPORTER_OTLP_ENDPOINT || env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT;
    if (ote) { let u: URL | null = null; try { u = new URL(ote); } catch { /* handled below */ } need(!!u && /^https?:$/.test(u.protocol), "OTEL_EXPORTER_OTLP_ENDPOINT must be an http(s) URL"); if (u && u.protocol === "http:" && !/^(localhost|127\.0\.0\.1|[a-z0-9-]+)$/i.test(u.hostname)) warnings.push("OTLP endpoint is plain http over a public hostname: use https or a private collector address"); }
    if (env.OTEL_TRACES_SAMPLER_ARG !== undefined) need(Number.isFinite(Number(env.OTEL_TRACES_SAMPLER_ARG)) && Number(env.OTEL_TRACES_SAMPLER_ARG) >= 0 && Number(env.OTEL_TRACES_SAMPLER_ARG) <= 1, "OTEL_TRACES_SAMPLER_ARG must be between 0 and 1");
  } else if (env.DATABASE_URL && !env.APP_ENC_KEY) warnings.push("APP_ENC_KEY not set: a development key file will be used");
  return { ok: errors.length === 0, errors, warnings, production: prod };
}
export function assertEnv() { const r = checkEnv(); if (!r.ok) throw new Error(`Invalid production configuration:\n - ${r.errors.join("\n - ")}`); return r; }
