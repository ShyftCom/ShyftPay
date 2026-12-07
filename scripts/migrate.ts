/** `npm run migrate` — applies the schema (idempotent, advisory-locked) and, optionally, the least-privilege role grants. Run it as the schema OWNER before starting new app versions. */
import { readFileSync } from "node:fs";
import pg from "pg";
import { migrate } from "../src/lib/migrate";

const url = process.env.MIGRATE_DATABASE_URL ?? process.env.DATABASE_URL; if (!url) { console.error("DATABASE_URL (or MIGRATE_DATABASE_URL) is required"); process.exit(1); }
async function main() {
const c = new pg.Client({ connectionString: url }); await c.connect();
try {
  const r = await migrate({ query: (s, p) => c.query(s, p as unknown[]) as never, exec: (s) => c.query(s) });
  console.log(r.applied ? `schema applied (checksum ${r.checksum})` : `schema already current (checksum ${r.checksum})`);
  // default risk rules: insert-if-missing, edited rules are never overwritten
  { const { ensureDefaultRules } = await import("../src/lib/risk"); await ensureDefaultRules({ query: (s, p) => c.query(s, p as unknown[]) as never }); }
  if (process.env.APP_DB_PASSWORD) {
    const schema = process.env.PG_SCHEMA ?? "public"; if (!/^[a-z0-9_]+$/.test(schema)) throw new Error("bad PG_SCHEMA");
    await c.query(readFileSync("scripts/db-roles.sql", "utf8").replace(/__SCHEMA__/g, schema).replace(/__APP_PASSWORD__/g, process.env.APP_DB_PASSWORD.replace(/'/g, "''")));
    console.log("least-privilege role shyftpay_app configured");
  }
} finally { await c.end(); }
}
main().catch((e) => { console.error(e.message); process.exit(1); });
