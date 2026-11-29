import { SCHEMA, } from "./schema";
import { SCHEMA_CHECKSUM, type Tx } from "./db";
type Exec = Tx & { exec(sql: string): Promise<unknown> };
/**
 * Applies the (idempotent, additive) schema under a global advisory lock and records its checksum.
 * Production runs this explicitly (`npm run migrate`, or MIGRATE_ON_START=1 for a single replica) — never concurrently on every pod.
 */
export async function migrate(d: Exec) {
  await d.exec("create table if not exists schema_migrations(checksum text primary key, applied_at timestamptz not null default now())");
  const done = (await d.query<{ checksum: string }>("select checksum from schema_migrations where checksum=$1", [SCHEMA_CHECKSUM])).rows.length > 0;
  if (done && process.env.NODE_ENV === "production") return { applied: false, checksum: SCHEMA_CHECKSUM };
  await d.query("select pg_advisory_lock(7342000)").catch(() => undefined);
  try { await d.exec(SCHEMA); await d.query("insert into schema_migrations(checksum) values($1) on conflict do nothing", [SCHEMA_CHECKSUM]); }
  finally { await d.query("select pg_advisory_unlock(7342000)").catch(() => undefined); }
  return { applied: true, checksum: SCHEMA_CHECKSUM };
}
export async function migrationStatus(d: Tx) {
  try { const r = (await d.query<{ checksum: string }>("select checksum from schema_migrations where checksum=$1", [SCHEMA_CHECKSUM])).rows; return r.length ? "current" : "pending"; } catch { return "missing"; }
}
