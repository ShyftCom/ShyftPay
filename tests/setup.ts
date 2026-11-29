import { afterAll } from "vitest";
/** Optional: run the whole suite against a real PostgreSQL (TEST_DATABASE_URL). Each test file gets its own schema inside the database. */
if (process.env.TEST_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.PG_SCHEMA = `t_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  afterAll(async () => {
    const { closeDb, q } = await import("@/lib/db");
    await q(`drop schema if exists ${process.env.PG_SCHEMA} cascade`).catch(() => undefined); await closeDb();
  });
}
