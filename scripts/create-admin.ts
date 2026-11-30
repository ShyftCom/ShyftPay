/**
 * `ADMIN_EMAIL=you@example.com DATABASE_URL=<owner or app url> npm run create-admin`
 * Creates the FIRST super_admin (refuses if a super_admin already exists unless FORCE_ADDITIONAL=1). Generates a random password and prints it once.
 * MFA enrolment is forced at first login (staff). Writes an audit record. Run it yourself against your database; never commit the output.
 */
import { randomBytes } from "node:crypto";
import pg from "pg";
import { hashPassword } from "../src/lib/auth-hash";

const email = (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase(), url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !url) { console.error("Set ADMIN_EMAIL and DATABASE_URL"); process.exit(1); }
async function main() {
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try {
    if (!process.env.FORCE_ADDITIONAL && (await c.query("select 1 from users where role='super_admin' and kind='staff'")).rows.length) throw new Error("A super_admin already exists (set FORCE_ADDITIONAL=1 to add another)");
    if ((await c.query("select 1 from users where lower(email)=$1", [email])).rows.length) throw new Error("This email already has an account");
    const pw = randomBytes(18).toString("base64url"), h = await hashPassword(pw);
    const r = await c.query("insert into users(email,name,password_hash,kind,role,email_verified_at) values($1,'Super Admin',$2,'staff','super_admin',now()) returning id", [email, h]);
    await c.query("insert into audit_logs(actor_id,actor_role,action,resource,resource_id,meta) values(null,null,'admin.bootstrap','user',$1,$2)", [r.rows[0].id, JSON.stringify({ via: "create-admin script" })]);
    console.log(`super_admin created: ${email}\ntemporary password (shown once): ${pw}\nSign in, then enrol MFA when prompted and change the password.`);
  } finally { await c.end(); }
}
main().catch((e) => { console.error(e.message); process.exit(1); });
