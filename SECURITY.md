# SECURITY
See docs/PRODUCTION_CHECKLIST.md (controls + open gates), docs/DEPLOYMENT.md and docs/RUNBOOK.md.
Report vulnerabilities privately to the security contact (to be defined) — do not open public issues.
Key facts: Argon2id; hashed sessions (__Host- cookie in production); DB-backed rate limits; staff MFA mandatory; AES-256-GCM envelope encryption (APP_ENC_KEY from KMS, never in backups);
append-only evidence (triggers + revoked grants) and a hash-chained audit log (`verifyAuditChain`); least-privilege DB role (scripts/db-roles.sql); strict headers; SSRF-safe webhooks;
fail-fast production config; no default credentials; live financial capabilities locked behind flags. No certification or compliance is claimed.
