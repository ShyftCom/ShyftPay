import { PGlite } from "@electric-sql/pglite";
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";

const INSTITUTIONS: [string, string, string][] = [
  ["BEA","Banque Extérieure d’Algérie","public"],["BNA","Banque Nationale d’Algérie","public"],["CPA","Crédit Populaire d’Algérie","public"],["BDL","Banque de Développement Local","public"],
  ["BADR","Banque de l’Agriculture et du Développement Rural","public"],["CNEP","CNEP Banque","public"],["BNH","Banque Nationale de l’Habitat","public"],
  ["ALBARAKA","Al Baraka Bank Algeria","private"],["CITI","Citibank Algeria","private"],["ABC","ABC Bank Algeria","private"],["NATIXIS","Natixis Algérie","private"],["SGA","Société Générale Algérie","private"],
  ["ARAB","Arab Bank Algeria","private"],["BNPP","BNP Paribas El Djazaïr","private"],["TRUST","Trust Bank Algeria","private"],["HOUSING","Housing Bank Algeria","private"],["AGB","Gulf Bank Algérie — AGB","private"],
  ["FRANSA","Fransabank El Djazaïr","private"],["HSBC","HSBC Algeria","private"],["SALAM","Al Salam Bank Algeria","private"],["ZIRAAT","Ziraat Bank Algeria","private"],
  ["POSTE","Algérie Poste","postal"],["CCP","CCP","postal"],["EDAHABIA","Edahabia","postal"],["BARIDIMOB","BaridiMob","postal"],
];

export async function seed(pg: PGlite) {
  for (const [c, n, t] of INSTITUTIONS)
    await pg.query("insert into institutions(code,name,type) values($1,$2,$3) on conflict do nothing", [c, n, t]);
  const flags: [string, string][] = [["sanctions_screening_required","Exiger un screening sanctions/PEP réalisé avant toute vérification KYB (à activer en production)"],["live_payments","Paiements réels (verrouillé: exige agrément, partenaire, audit)"],["live_transfers","Virements réels"],["card_issuing","Émission de cartes"],["sandbox_provider","Fournisseur sandbox"]];
  for (const [k, d] of flags) await pg.query("insert into feature_flags(key,enabled,locked,description) values($1,$2,$3,$4) on conflict do nothing", [k, k === "sandbox_provider", ["live_payments", "live_transfers", "card_issuing"].includes(k), d]);

  for (const [c, d] of [["physical",7],["electronics",14],["digital",5],["service",7]] as const)
    await pg.query("insert into protection_policies(category,version,days) values($1,1,$2) on conflict do nothing", [c, d]);
  await pg.query(`insert into orders(org_id,payment_id,category,policy_version,protection_days)
    select p.org_id,p.id,p.category,1,(select days from protection_policies where category=p.category and version=1) from payments p
    where p.status in ('succeeded','partially_refunded','refunded') and not exists (select 1 from orders o where o.payment_id=p.id)`);

  // sandbox bank/card capabilities: only a few institutions are enabled for the sandbox; the rest stay "not integrated"
  for (const c of ["BEA", "BNA", "CPA", "BADR", "SGA", "BARIDIMOB"]) await pg.query("update institutions set capabilities=$2, integration_status='sandbox' where code=$1 and integration_status='not_integrated'", [c, JSON.stringify({ linking: true, transfers: true, cards: true })]);
  { const { ensureDefaultForm } = await import("./kyb"); await ensureDefaultForm(); const { ensureDefaultRules } = await import("./risk"); await ensureDefaultRules(); }
  try { // a second merchant member so maker-checker flows (transfers, cards, beneficiaries) can be demonstrated locally
    const { readFileSync, existsSync } = await import("node:fs");
    if (existsSync(".data/dev-credentials.txt")) {
      const pw = /merchant@shyftpay\.local \/ (\S+)/.exec(readFileSync(".data/dev-credentials.txt", "utf8"))?.[1]; const org = (await pg.query<{ id: string }>("select org_id id from users where email='merchant@shyftpay.local'")).rows[0]?.id;
      if (pw && org && !(await pg.query("select 1 from users where email='finance@shyftpay.local'")).rows.length) { const { hashPassword } = await import("./auth-hash"); await pg.query("insert into users(email,name,password_hash,kind,role,org_id,email_verified_at) values('finance@shyftpay.local','Finance Démo',$1,'merchant','finance_manager',$2,now())", [await hashPassword(pw), org]); const cur = readFileSync(".data/dev-credentials.txt", "utf8"); if (!cur.includes("finance@")) writeFileSync(".data/dev-credentials.txt", `${cur.trimEnd()}\nfinance@shyftpay.local / ${pw}\n`, { mode: 0o600 }); }
    }
  } catch { /* optional dev convenience */ }
  const has = await pg.query("select 1 from users limit 1");
  if (has.rows.length) return;
  const { hashPassword } = await import("./auth-hash");
  const pw = process.env.SEED_PASSWORD ?? randomBytes(9).toString("base64url");
  const h = await hashPassword(pw);
  const org = (await pg.query<{ id: string }>("insert into organizations(name,status) values('Boutique Démo (sandbox)','verified') returning id")).rows[0].id;
  await pg.query("insert into users(email,name,password_hash,kind,role,email_verified_at) values('admin@shyftpay.local','Super Admin',$1,'staff','super_admin',now())", [h]);
  await pg.query("insert into users(email,name,password_hash,kind,role,org_id,email_verified_at) values('merchant@shyftpay.local','Marchand Démo',$1,'merchant','owner',$2,now())", [h, org]);
  mkdirSync(".data", { recursive: true });
  writeFileSync(".data/dev-credentials.txt", `LOCAL DEV ONLY\nadmin@shyftpay.local / ${pw}\nmerchant@shyftpay.local / ${pw}\n`, { mode: 0o600 });
  console.log("[shyftpay] dev credentials written to .data/dev-credentials.txt");

  // demo sandbox payments via the real flow
  const { createPayment, confirmPayment } = await import("./payments");
  const { withTx } = await import("./db");
  void withTx;
  const amounts = [250000, 1200000, 89000, 450000, 3200000, 150000, 780000, 99000];
  const cards = ["0000000000000001","0000000000000001","0000000000000002","0000000000000001","0000000000000001","0000000000000003","0000000000000001","0000000000000001"];
  for (let i = 0; i < amounts.length; i++) {
    const id = await createPayment(org, { amount: amounts[i], description: `Commande démo #${1000 + i}`, email: `client${i}@example.com`, idem: `seed-${i}` });
    await confirmPayment(id, cards[i]);
  }
}
