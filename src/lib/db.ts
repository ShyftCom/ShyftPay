import { createHash } from "node:crypto";
import { SCHEMA } from "./schema";
import { withSpan, sqlInfo } from "./telemetry";

export type Tx = { query<T = any>(sql: string, params?: unknown[]): Promise<{ rows: T[] }> }; // eslint-disable-line @typescript-eslint/no-explicit-any
type Driver = Tx & { transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T>; exec(sql: string): Promise<unknown>; close(): Promise<void>; kind: "pglite" | "postgres" };
const g = globalThis as unknown as { __pg?: Promise<Driver>; __inst?: Driver };
export const SCHEMA_CHECKSUM = createHash("sha256").update(SCHEMA).digest("hex").slice(0, 16);

/** Real PostgreSQL through node-postgres when DATABASE_URL is set (required in production); embedded PGlite otherwise (development and tests only). */
async function makeDriver(): Promise<Driver> {
  // Managed Postgres with a connection pooler (Neon, Supabase…) exposes a direct URL too: the app needs session features the pooler lacks (advisory locks, startup parameters).
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (url) {
    const { default: pg } = await import("pg"); pg.types.setTypeParser(1082, (v: string) => v); // DATE as 'YYYY-MM-DD' (no timezone drift)
    const schema = process.env.PG_SCHEMA; // used by the test-suite to isolate each file inside one database
    const pool = new pg.Pool({ connectionString: url, max: Number(process.env.DB_POOL_MAX ?? (process.env.VERCEL ? 3 : 10)), idleTimeoutMillis: 30_000, connectionTimeoutMillis: Number(process.env.DB_CONNECT_TIMEOUT_MS ?? (process.env.VERCEL ? 30_000 : 10_000)), statement_timeout: Number(process.env.DB_STATEMENT_TIMEOUT_MS ?? 30_000), ...(schema ? { options: `-c search_path=${schema},public` } : {}) });
    pool.on("error", (e) => console.error("[db] idle client error", e.message));
    if (schema) { if (!/^[a-z0-9_]+$/.test(schema)) throw new Error("bad PG_SCHEMA"); await pool.query(`create schema if not exists ${schema}`); }
    return {
      kind: "postgres", query: (sql, params) => pool.query(sql, params as unknown[]) as never, exec: (sql) => pool.query(sql), close: () => pool.end(),
      async transaction(fn) { const c = await pool.connect(); try { await c.query("begin"); const r = await fn({ query: (s, p) => c.query(s, p as unknown[]) as never }); await c.query("commit"); return r; } catch (e) { await c.query("rollback").catch(() => undefined); throw e; } finally { c.release(); } },
    };
  }
  if (process.env.NODE_ENV === "production") throw new Error("DATABASE_URL is required in production");
  const { PGlite } = await import("@electric-sql/pglite"); const lite = new PGlite(process.env.PG_PATH ?? "./.data/pg");
  return { kind: "pglite", query: (sql, params) => lite.query(sql, params as unknown[]) as never, exec: (sql) => lite.exec(sql), close: () => lite.close(), transaction: (fn) => lite.transaction((t) => fn(t as unknown as Tx)) };
}
async function init() {
  const d = await makeDriver(); g.__inst = d; // lets seed() reuse the driver while init is pending
  const prod = process.env.NODE_ENV === "production";
  if (!prod || process.env.MIGRATE_ON_START === "1") { const { migrate } = await import("./migrate"); await migrate(d); }
  if (!prod && !process.env.PG_PATH) { const { seed } = await import("./seed"); await seed(d); }
  if (prod && process.env.MIGRATE_ON_START === "1" && !process.env.PG_PATH) { const { ensureDefaultRules } = await import("./risk"); await ensureDefaultRules(d); } // the dev seed is off in production: add missing default risk rules (never overwrites edited ones)
  if (process.env.PG_PATH) return d; // test mode: no background workers
  const { startBackgroundJobs } = await import("./jobs"); if (process.env.DISABLE_BACKGROUND_JOBS !== "1") await startBackgroundJobs();
  return d;
}
// A failed init (e.g. a serverless database still waking up) must not be cached: reset so the next call retries instead of returning the same rejection forever.
export function pg(): Promise<Driver> {
  return g.__inst ? Promise.resolve(g.__inst) : (g.__pg ??= init().catch((e) => { const d = g.__inst; g.__pg = undefined; g.__inst = undefined; void d?.close().catch(() => undefined); throw e; }));
}
export async function q<T = Record<string, unknown>>(sql: string, params: unknown[] = [], tx?: Tx): Promise<T[]> { const c = tx ?? (await pg()); const i = sqlInfo(sql); return withSpan(`db.${i.op}${i.table ? " " + i.table : ""}`, { "db.system.name": "postgresql", "db.operation.name": i.op, "db.collection.name": i.table }, async () => (await c.query<T>(sql, params)).rows); }
export async function withTx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> { const d = await pg(); return withSpan("db.transaction", { "db.system.name": "postgresql" }, () => d.transaction(fn)); }
export async function closeDb() { const d = g.__inst; g.__inst = undefined; g.__pg = undefined; if (d) await d.close(); }
export const num = (v: unknown) => Number(v ?? 0);
