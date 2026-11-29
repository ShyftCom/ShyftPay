import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import pg from "pg";
import { q, pg as driver } from "@/lib/db";

/** Verifies scripts/db-roles.sql on a real PostgreSQL: the app role can work but cannot rewrite history. Run with `npm run test:pg`. */
const REAL = !!process.env.TEST_DATABASE_URL;
describe.skipIf(!REAL)("least-privilege app role", () => {
  let client: pg.Client; const schema = process.env.PG_SCHEMA!;
  beforeAll(async () => {
    await q("select 1"); const pw = `Pw-${Math.random().toString(36).slice(2)}-x9`;
    const sql = readFileSync("scripts/db-roles.sql", "utf8").replace(/__SCHEMA__/g, schema).replace(/__APP_PASSWORD__/g, pw);
    await (await driver()).exec(sql);
    const u = new URL(process.env.TEST_DATABASE_URL!); u.username = "shyftpay_app"; u.password = pw;
    client = new pg.Client({ connectionString: u.toString(), options: `-c search_path=${schema}` }); await client.connect();
    await q("insert into audit_logs(action) values('seed')");
    const le = (await q<{ id: string }>("insert into journal_entries(ref) values('r1') returning id"))[0].id; const acc = (await q<{ id: string }>("insert into ledger_accounts(code,name,type) values('a','a','asset') returning id"))[0].id;
    await q("insert into journal_lines(entry_id,account_id,debit) values($1,$2,5),($1,$2,0)".replace(",($1,$2,0)", ""), [le, acc]).catch(() => undefined);
  });
  afterAll(async () => { await client?.end(); });
  it("can run the application's normal reads and writes", async () => {
    const o = await client.query("insert into organizations(name) values('role-test') returning id"); expect(o.rows).toHaveLength(1);
    await client.query("update organizations set status='verified' where id=$1", [o.rows[0].id]); await client.query("insert into audit_logs(action) values('app.write')"); expect((await client.query("select count(*)::int n from audit_logs")).rows[0].n).toBeGreaterThan(0);
  });
  it("cannot update/delete/truncate append-only evidence, nor change the schema", async () => {
    for (const sql of ["update audit_logs set action='x'", "delete from audit_logs", "truncate audit_logs", "update journal_entries set memo='x'", "delete from journal_lines", "update risk_events set score=0", "delete from consent_records", "delete from kyb_events", "truncate organizations", "drop table audit_logs", "create table evil(x int)", "alter table payments disable trigger all"])
      await expect(client.query(sql), sql).rejects.toThrow(/permission denied|must be owner|no schema has been selected/i);
  });
  it("is not a superuser and cannot create roles or databases", async () => {
    const r = (await client.query("select rolsuper, rolcreaterole, rolcreatedb from pg_roles where rolname = current_user")).rows[0]; expect(r).toEqual({ rolsuper: false, rolcreaterole: false, rolcreatedb: false });
  });
});
