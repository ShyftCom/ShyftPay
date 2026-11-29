# DECISIONS
- Single Next.js app (no pnpm workspace yet; pnpm absent) — modular under src/lib.
- PGlite for zero-install local Postgres; same SQL runs on real Postgres. Raw SQL now, Drizzle later.
- Next 15 + TypeScript 6 (TS 7 unsupported by Next 15).
- Sandbox card numbers are fake test values; never stored.
- Dev credentials randomly generated into .data/dev-credentials.txt (never default passwords).
