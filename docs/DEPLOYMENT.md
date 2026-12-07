# Deployment guide

> Status: the stack below was **verified locally against PostgreSQL 17 in production mode** (`scripts/smoke-local.sh`, `scripts/test-pg.sh`, backup/restore rehearsal). The Docker image and CI workflows are provided but were **not executed** in the authoring environment (no Docker/GitHub there).

## Architecture
- **App**: Next.js 15 (standalone output), stateless. Several replicas are safe: background jobs claim work with row leases, compare-and-set updates and unique keys.
- **Database**: PostgreSQL ≥ 15 (tested on 17). Required in production (`DATABASE_URL`); embedded PGlite is development-only and refused.
- **Files**: KYB documents, ticket attachments and generated reports are envelope-encrypted (AES-256-GCM, per-file key wrapped by `APP_ENC_KEY`) and written to `UPLOAD_DIR`. **Single-host limitation**: this is a local directory — use a persistent encrypted volume. An S3-compatible adapter is not implemented yet (see checklist).
- **TLS / WAF / DDoS**: terminate in front of the app (reverse proxy or load balancer). The app sets HSTS, CSP, framing and isolation headers but does not terminate TLS.
- **Client IP**: rate limits and risk signals read `x-real-ip`, then the first `x-forwarded-for` entry. The proxy in front of the app must overwrite both; otherwise clients can spoof them. IP country is only read on Vercel.
- **Secrets**: `APP_ENC_KEY` must come from a KMS/HSM-backed secret store. It is never part of backups.

## First deployment
1. Create two DB roles: the **owner** (runs migrations) and **`shyftpay_app`** (runtime). `scripts/db-roles.sql` creates the latter with no DDL rights and no UPDATE/DELETE on append-only evidence (audit log, ledger, risk events, consents, ticket/KYB history).
2. Apply schema + roles: `MIGRATE_DATABASE_URL=<owner url> APP_DB_PASSWORD=<pw> npm run migrate` (or the compose `migrate` job). Re-run after every release; it is idempotent and takes an advisory lock.
3. Set the environment from `.env.example`. Start the app: it validates configuration and **exits** on errors (missing key, non-https origin, sandbox providers, dev variables).
4. Check `GET /api/ready` (database, migrations, configuration) and `GET /api/health` (liveness).
5. Create the first staff account through a controlled, audited bootstrap (there are intentionally **no default credentials**; the dev seed is disabled in production). MFA enrolment is forced on first login.

## Release
`npm run verify` (typecheck → tests → build), CI (tests on PGlite and PostgreSQL, production smoke, audit, SBOM, secret/vulnerability scans), build image, run `migrate`, roll replicas. SIGTERM drains jobs and closes the pool within `SHUTDOWN_GRACE_MS`.

## Backups and recovery
`scripts/backup.sh` (encrypted `pg_dump`, SHA-256 manifest, retention) and `scripts/restore-test.sh` (restores into a temporary database and checks: ledger balanced, journal entries balanced, no over-refunds, audit hash chain intact, migration recorded, invoice numbering). Schedule both; alert on failure. For point-in-time recovery enable WAL archiving on the database service (managed Postgres: enable PITR). Proposed objectives (to be agreed): RPO ≤ 15 min with WAL archiving, RTO ≤ 4 h.

## Observability
Structured JSON logs with redaction (`src/lib/log.ts`). Health endpoints for orchestrators. OpenTelemetry/Prometheus exporters are **not wired yet** (checklist).

## Object storage and metrics
- Set `S3_BUCKET` (+ `S3_REGION`, `S3_ENDPOINT`/`S3_FORCE_PATH_STYLE=1` for MinIO/R2/Scaleway, `S3_SSE`, `S3_KMS_KEY_ID`, `S3_PREFIX`). Credentials: standard `AWS_*` variables or an instance role limited to Put/GetObject. Without `S3_BUCKET`, `UPLOAD_DIR` (single host) is used.
- Set `METRICS_TOKEN` to enable `GET /api/metrics` (Bearer auth); scrape it with Prometheus and alert on `shyftpay_audit_chain_ok == 0`, `shyftpay_ledger_balanced == 0`, rising `shyftpay_email_queue_lag_seconds` and `shyftpay_webhook_dead`.

## Antivirus (ClamAV)
Set `CLAMAV_HOST` (and `CLAMAV_PORT`, default 3310). The compose file includes a `clamav` service (first start downloads signatures, a few minutes). Uploads (KYB documents, ticket attachments) are scanned after the built-in heuristics; a detected file is quarantined, and an unreachable scanner rejects the upload with a retry message rather than accepting an unscanned file. Without `CLAMAV_HOST` only the heuristic runs (a production warning is logged).

## Vercel (serverless)
Set these in the Vercel project (Settings > Environment Variables), then redeploy. Keep `MIGRATE_ON_START=1`.
- **Email (Brevo)**: `EMAIL_PROVIDER=brevo`, `BREVO_API_KEY`, `EMAIL_FROM_TX`, `EMAIL_FROM_MKT` (verified senders), `EMAIL_WEBHOOK_SECRET`. Without them mail is not sent.
- **File storage (required for uploads)**: the filesystem is not writable/persistent. `S3_BUCKET`, `S3_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, plus `S3_ENDPOINT` (and `S3_FORCE_PATH_STYLE=1` where needed) for non-AWS stores. Private bucket.
- **Scheduler**: `CRON_SECRET` (random, 16+ characters). `vercel.json` calls `/api/cron/tick` once a day, which every plan allows. That is too slow for webhooks, email and billing: on a paid plan raise the schedule to `* * * * *`, or have an external scheduler call the endpoint every minute with `Authorization: Bearer <CRON_SECRET>`.

## Tracing (OpenTelemetry)
Set `OTEL_EXPORTER_OTLP_ENDPOINT` (e.g. `https://otel.example.com` or your collector `http://otel-collector:4318`) to export traces over OTLP/HTTP; unset = tracing is a no-op. Standard variables apply: `OTEL_EXPORTER_OTLP_HEADERS` (auth, e.g. `Authorization=Bearer …`), `OTEL_SERVICE_NAME` (default `shyftpay`), `OTEL_TRACES_SAMPLER_ARG` (0–1; default **0.1** in production, 1 in dev). `OTEL_TRACE_BACKGROUND=1` also traces the polling loops (webhook dispatcher, mail queue, billing, banking), which are untraced by default because idle ticks would drown real traces.
- Spans: Next.js request/render spans, every SQL statement (`db.select payments`, operation + table only), transactions, `payment.settle`, `payment.refund`, `job.integrity`; logs carry `trace_id`/`span_id` for correlation.
- Privacy by construction (`src/lib/telemetry.ts`, tested): SQL parameters and text never leave the process; attribute keys that could hold personal or card data are dropped; values are scrubbed; error **messages are never recorded** (database errors can quote row data), only the error class.
- Alert rules for the Prometheus gauges: `docs/alerts.example.yml`.

## Background jobs (durable workflows)
Recurring jobs (webhook dispatcher 2 s, mail + notifications + support SLA + report schedules 3 s, billing 60 s, banking 5 s, integrity daily, housekeeping hourly) are singleton workflows: exactly one replica runs a given tick, the schedule survives restarts, failures back off (capped at 5 min) and alert staff after 5 in a row. Every replica runs the worker pump (`WORKFLOW_POLL_MS`, default 1000; `WORKFLOW_CONCURRENCY`, default 8), which never blocks on a slow job. `DISABLE_BACKGROUND_JOBS=1` on web-only replicas still applies. Pause/resume a job from `/admin/workflows` (cancel = pause; seeding never overrides a pause). Trade-off: webhook/mail throughput is now bounded by one tick at a time across the fleet (25 deliveries per 2 s tick); raise the batch size or poll rate if you need more.
