# Production readiness checklist

Nothing here is a claim of certification or compliance. "Code" means the repository implements a control; "External" means it needs a decision, contract or assessment that software cannot provide. **Live financial flags stay locked until every External item for the capability is closed.**

## A. Gates from the master prompt (section 45) — all External, all OPEN
| Gate | Status | Notes |
|---|---|---|
| Legal authorization / regulatory classification (Banque d’Algérie, PSP regime, Regulation 25-02) | OPEN | Counsel opinion needed; the non-custodial model does not exempt licensing |
| Banking agreements, SATIM / GIE Monétique approval, certification | OPEN | No provider adapters exist yet; sandbox only |
| Card issuing authorization | OPEN | Sandbox issuer only (test cards) |
| Settlement and buyer-protection agreements with the financial partner | OPEN | Protection windows are configurable defaults, not legal terms |
| Privacy / data residency (Law 18-07) and hosting choice | OPEN | Retention default (10 y) must be validated |
| Independent security assessment + penetration test | OPEN | Not performed |
| PCI DSS assessment | OPEN | Card data is never collected or stored; confirm scope with a QSA |
| Reconciliation testing with real partner files | OPEN | Needs partner data |
| Incident response readiness / on-call | OPEN | See RUNBOOK.md (draft) |
| Backup restoration test in the target environment | PARTIAL | Rehearsed locally; repeat on production infrastructure |

## B. Technical controls implemented (Code)
- AuthN/Z: Argon2id, hashed server-side sessions (`__Host-` cookie in production), DB-backed rate limits, mandatory MFA for staff, step-up for sensitive actions, granular RBAC with invariants tested (no role can create+approve financial instructions).
- Data: AES-256-GCM envelope encryption for sensitive fields/files, blind indexes, masked exports, least-privilege DB role, append-only evidence enforced by triggers **and** grants, hash-chained audit log verified by `verifyAuditChain()` and the restore test.
- Money: integer minor units, balanced immutable ledger (DB-enforced), idempotency keys, compare-and-set state transitions; race conditions tested on real PostgreSQL (`npm run test:pg`).
- Web: strict CSP (no eval in production), HSTS preload, SameSite cookies, same-origin checks on upload routes, open-redirect guard, SSRF-safe webhooks, CSV formula-injection guard.
- Supply chain: lockfile, `npm audit` clean (production), CI audit/SBOM/secret/image scans (configured, not yet run in CI), Dependabot.
- Operations: fail-fast configuration, readiness/liveness, graceful shutdown, migration CLI with advisory lock, encrypted backups + verified restore.

## C. Known gaps before real money (Code work remaining)
1. ~~Object storage~~ **Done**: S3-compatible adapter (`S3_BUCKET`, SSE AES256/KMS; files are also envelope-encrypted by the app). Presigned direct download is intentionally not used: downloads stream through authorized routes. Still to do: bucket policy (block public access, versioning, lifecycle) on your infra.
2. ~~CSP nonces~~ **Done**: `src/middleware.ts` issues a per-request nonce (`script-src 'nonce-…' 'strict-dynamic'`, no `unsafe-inline`/`unsafe-eval` in production); the static theme script is allowed by hash (a test fails if `layout.tsx` drifts from `src/lib/csp.ts`). Remaining: `style-src` keeps `'unsafe-inline'` (inline style attributes; cannot execute code); Trusted Types and CSP violation reporting (`report-to`) are not wired. Pages must stay dynamically rendered (the root layout reads the language cookie, so they are); a statically prerendered page would lose its scripts.
3. ~~Malware scanning~~ **Done (ClamAV)**: set `CLAMAV_HOST` (compose service `clamav`). Heuristics run first, then clamd INSTREAM; scanner failure rejects the upload (fail-closed); infected files go to the existing quarantine. Still to do: signature-update monitoring and an ICAP option if your platform requires it.
4. **Provider adapters** (partial): OpenSanctions screening and Shopify fulfilment connector exist but are UNVERIFIED live (see INTEGRATIONS.md). WooCommerce tracking connector added (also UNVERIFIED live). Still to do, **blocked on partner docs/credentials**: SATIM/CIB gateway, bank partner, card issuer, Algerian carrier APIs; other e-commerce platforms (Magento, etc.). PrestaShop is supported by read-only polling (UNVERIFIED live).
5. **Observability** (partial): `GET /api/metrics` (Prometheus, `METRICS_TOKEN`) exposes audit-chain, ledger-balance, email-queue lag and webhook backlog gauges. ~~OpenTelemetry traces~~ **Done** (OTLP/HTTP, privacy-safe spans, see DEPLOYMENT.md) and example alert rules (`docs/alerts.example.yml`). Still to do: OTel metrics/log export, dashboards, and wiring the alert rules into your Prometheus/Alertmanager.
6. **Scheduled integrity jobs** (partial): daily audit-chain + ledger-balance check alerts staff (`integrity.failed`). Still to do: ledger-vs-partner reconciliation (needs a real partner).
7. ~~Team management~~ **Done** (`/dashboard/team`: email invitations, roles, removal). ~~Passkeys~~ **Done** (WebAuthn, discoverable + user-verified, used for passwordless login that counts as MFA; manage on `/security`; set `APP_ORIGIN` in production so the RP ID is pinned). ~~Ownership transfer~~ **Done** (`/dashboard/ownership`). Still to do: staff-assisted ownership recovery when the owner has lost access (needs a KYC-grade manual procedure), passkey as step-up for passkey-only staff (TOTP is still mandatory for staff), attestation policy/AAGUID allow-list, phone OTP, device names in the session list, ownership transfer, SSO.
8. **Durable workflows** (partial, **no Redis/Temporal needed**): PostgreSQL-backed engine `src/lib/workflow.ts` (timers, retries/backoff, dead-letter, signals, cancel, crash recovery, `/admin/workflows`, metrics). Flows on it: `payment_expiry`, `dispute_deadline`. ~~Polling loops migrated~~: webhooks, mail (+notifications, support SLA, report schedules), billing, banking, integrity and housekeeping now run as durable singleton workflows (`src/lib/recurring.ts`). Still to do: per-item workflows for webhook/mail delivery are deliberately NOT used (row-level queues are the right tool); PG_PATH test mode does not run the loop.
9. **Penetration-test findings** will add to this list.
