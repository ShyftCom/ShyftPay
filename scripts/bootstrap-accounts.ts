/**
 * Generates one account per role (staff + merchant) WITHOUT touching any database.
 * Writes: .data/prod-accounts.txt (credentials, 0600, git-ignored) and .data/prod-accounts.sql (argon2id hashes only).
 * Run the SQL in your database console. Usage: npx tsx scripts/bootstrap-accounts.ts [email-domain]
 */
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { hashPassword } from "../src/lib/auth-hash";
import { PLATFORM_ROLES, MERCHANT_ROLES } from "../src/lib/rbac";

const domain = process.argv[2] ?? "shyftpay.test"; // .test never receives mail; change when an email provider is configured
const ORG = "ShyftPay Démo (production sandbox)";
const title = (r: string) => r.split("_").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
const sq = (s: string) => `'${s.replaceAll("'", "''")}'`;

async function main() {
  const rows: { kind: "staff" | "merchant"; role: string; email: string; name: string; pw: string; hash: string }[] = [];
  for (const [kind, roles] of [["staff", PLATFORM_ROLES], ["merchant", MERCHANT_ROLES]] as const)
    for (const role of roles) {
      const pw = randomBytes(12).toString("base64url"); // 96 bits
      rows.push({ kind, role, email: `${kind}.${role}@${domain}`, name: kind === "staff" ? `${title(role)} (staff)` : `${title(role)} (merchant)`, pw, hash: await hashPassword(pw) });
    }
  // One statement (some SQL consoles accept a single command only): create the org if missing, then insert all users.
  const sql = `with o as (insert into organizations(name,status) select ${sq(ORG)},'draft' where not exists (select 1 from organizations where name=${sq(ORG)}) returning id),
org as (select id from o union all select id from organizations where name=${sq(ORG)} limit 1)
insert into users(email,name,password_hash,kind,role,org_id,email_verified_at)
select v.email,v.name,v.h,v.kind,v.role,case when v.kind='merchant' then (select id from org limit 1) end,now()
from (values
${rows.map((r) => `(${sq(r.email)},${sq(r.name)},${sq(r.hash)},${sq(r.kind)},${sq(r.role)})`).join(",\n")}
) as v(email,name,h,kind,role)
on conflict (email) do nothing`;
  mkdirSync(".data", { recursive: true });
  writeFileSync(".data/prod-accounts.sql", sql + "\n", { mode: 0o600 });
  writeFileSync(".data/prod-accounts.txt", "SHYFTPAY PRODUCTION (sandbox) ACCOUNTS — keep private. Staff accounts must enrol TOTP at first login.\n\n" + rows.map((r) => `${r.email}\t${r.pw}\t${r.kind}/${r.role}`).join("\n") + "\n", { mode: 0o600 });
  console.log(`generated ${rows.length} accounts (${PLATFORM_ROLES.length} staff, ${MERCHANT_ROLES.length} merchant)`);
}
main();
