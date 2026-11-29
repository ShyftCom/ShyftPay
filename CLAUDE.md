# ShyftPay — dev rules
- Stack: Next.js 15 App Router, TS strict, Tailwind 4, PGlite (embedded Postgres) for local dev, raw parameterized SQL (Drizzle later), jose, argon2id.
- Non-custodial: ledger is bookkeeping only. No real money, no fake provider endpoints. Sandbox provider labelled everywhere. Live flags locked.
- Money = integer minor units (bigint). Never floats. Corrections = compensating entries.
- All authz server-side via src/lib/rbac.ts. Every sensitive action -> audit().
- Be terse. Edit, don't regenerate. Read PROGRESS.md first. Run `npm run typecheck && npm test` before delivering.
- Local: `npm run dev` -> http://localhost:3000. Dev credentials in .data/dev-credentials.txt.
- Tests: `npm test` (PGlite) and `npm run test:pg` (real PostgreSQL, includes concurrency + DB-role tests). Production smoke: `bash scripts/smoke-local.sh` (needs a prior `npm run build`; stop `next dev` first — it shares .next).
