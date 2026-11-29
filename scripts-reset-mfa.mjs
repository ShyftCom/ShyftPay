// DEV ONLY: node scripts-reset-mfa.mjs <email>  (stop the dev server first)
import { PGlite } from "@electric-sql/pglite";
const email = process.argv[2]; if (!email) throw new Error("usage: node scripts-reset-mfa.mjs <email>");
const pg = new PGlite("./.data/pg");
const u = (await pg.query("update users set totp_enabled=false,totp_secret=null,totp_last_step=0 where email=$1 returning id", [email])).rows[0];
if (u) { await pg.query("delete from recovery_codes where user_id=$1", [u.id]); await pg.query("delete from sessions where user_id=$1", [u.id]); console.log("MFA reset for", email); } else console.log("no such user");
await pg.close();
