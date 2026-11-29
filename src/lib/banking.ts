import { q, withTx, num, type Tx } from "./db";
import { audit } from "./audit";
import { encrypt, decrypt, blindIndex } from "./crypto";
import { getBankingProvider } from "./banking-provider";

type Actor = { id: string; role: string };
export const needProvider = () => { const p = getBankingProvider(); if (!p) throw new Error("Aucun partenaire bancaire configuré : opérations bancaires indisponibles"); return p; };
export const mask = (last4: string) => `•••• ${last4}`;
/** Indicative format check (RIB 20 digits, CCP 10-20 digits); real validation is the partner's. */
export function parseAccountNumber(raw: string, kind: "bank" | "ccp") {
  const n = raw.replace(/[\s.-]/g, ""); if (!/^\d+$/.test(n)) throw new Error("Numéro de compte invalide (chiffres uniquement)");
  if (kind === "bank" && n.length !== 20) throw new Error("RIB : 20 chiffres attendus"); if (kind === "ccp" && (n.length < 10 || n.length > 20)) throw new Error("CCP : 10 à 20 chiffres attendus");
  return n;
}
const clean = (s: string, min: number, max: number, label: string) => { const v = s.trim(); if (v.length < min || v.length > max) throw new Error(`${label} invalide`); return v; };

// ---------- institutions (admin-managed directory) ----------
export type Caps = { linking?: boolean; transfers?: boolean; cards?: boolean };
export async function institutionCaps(code: string, tx?: Tx) { const r = (await q<{ capabilities: Caps; integration_status: string }>("select capabilities,integration_status from institutions where code=$1", [code], tx))[0]; if (!r) throw new Error("Établissement inconnu"); return r; }
export async function setInstitution(actor: Actor, code: string, caps: Caps, status: "not_integrated" | "sandbox" | "live") {
  if (status === "live") { const f = (await q<{ locked: boolean }>("select locked from feature_flags where key='live_transfers'"))[0]; if (f?.locked) throw new Error("Statut « live » impossible : portes de production non satisfaites (flag verrouillé)"); }
  const r = await q("update institutions set capabilities=$2, integration_status=$3 where code=$1 returning code", [code, JSON.stringify(caps), status]); if (!r.length) throw new Error("Établissement inconnu");
  await audit({ actorId: actor.id, role: actor.role, action: "institution.updated", resource: "institution", resourceId: code, meta: { caps, status } });
}

// ---------- accounts ----------
export async function linkAccount(orgId: string, a: Actor, i: { institution: string; kind: "bank" | "ccp"; holder: string; number: string; nickname?: string }) {
  const caps = await institutionCaps(i.institution); if (!caps.capabilities.linking || caps.integration_status === "not_integrated") throw new Error("Cet établissement ne prend pas en charge la liaison de compte pour le moment");
  const prov = needProvider(); const num_ = parseAccountNumber(i.number, i.kind); const holder = clean(i.holder, 3, 120, "Titulaire");
  const hash = blindIndex("acct", num_);
  if ((await q("select 1 from bank_accounts where org_id=$1 and number_hash=$2", [orgId, hash])).length) throw new Error("Ce compte est déjà lié");
  const r = await prov.startLink({ institution: i.institution, holder, accountNumber: num_ });
  const id = (await q<{ id: string }>("insert into bank_accounts(org_id,institution_code,kind,holder_name,number_enc,last4,number_hash,nickname,provider,provider_ref,created_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id", [orgId, i.institution, i.kind, holder, encrypt(num_), num_.slice(-4), hash, i.nickname ? clean(i.nickname, 1, 60, "Surnom") : null, prov.name, r.ref, a.id]))[0].id;
  await audit({ actorId: a.id, role: a.role, action: "bank_account.link_started", resource: "bank_account", resourceId: id, meta: { institution: i.institution } });
  return { id, sandboxCode: r.sandboxCode };
}
/** Ownership verification through the partner's challenge. Five wrong attempts disable the account link. */
export async function verifyAccount(orgId: string, a: Actor, id: string, code: string) {
  const acc = (await q<{ status: string; provider_ref: string; verify_attempts?: number }>("select status,provider_ref from bank_accounts where id=$1 and org_id=$2", [id, orgId]))[0]; if (!acc) throw new Error("Compte introuvable"); if (acc.status !== "pending_verification") throw new Error("Compte déjà traité");
  const key = `acct-verify:${id}`; const n = (hits.get(key) ?? 0) + 1; hits.set(key, n);
  if (n > 5) { await q("update bank_accounts set status='disabled' where id=$1", [id]); await audit({ actorId: a.id, role: a.role, action: "bank_account.verification_locked", resource: "bank_account", resourceId: id }); throw new Error("Trop de tentatives : liaison désactivée"); }
  const ok = await needProvider().confirmLink(acc.provider_ref, code); if (!ok) throw new Error("Code de vérification incorrect");
  await withTx(async (tx) => { await q("update bank_accounts set status='verified' where id=$1", [id], tx); const first = !(await q("select 1 from bank_accounts where org_id=$1 and is_default", [orgId], tx)).length; if (first) await q("update bank_accounts set is_default=true where id=$1", [id], tx); await audit({ actorId: a.id, role: a.role, action: "bank_account.verified", resource: "bank_account", resourceId: id }, tx); });
  await syncAccount(orgId, id); hits.delete(key);
}
const hits = new Map<string, number>();
export async function setDefaultAccount(orgId: string, a: Actor, id: string) {
  await withTx(async (tx) => {
    const acc = (await q<{ status: string }>("select status from bank_accounts where id=$1 and org_id=$2 for update", [id, orgId], tx))[0]; if (!acc || acc.status !== "verified") throw new Error("Seul un compte vérifié peut être le compte de règlement par défaut");
    await q("update bank_accounts set is_default=false where org_id=$1 and is_default", [orgId], tx); await q("update bank_accounts set is_default=true where id=$1", [id], tx);
    await audit({ actorId: a.id, role: a.role, action: "bank_account.default_changed", resource: "bank_account", resourceId: id }, tx);
  });
}
/** Pulls the partner-reported balance and statement lines. This is NOT ShyftPay's internal ledger and is labelled as such in the UI. */
export async function syncAccount(orgId: string, id: string) {
  const acc = (await q<{ provider_ref: string; status: string }>("select provider_ref,status from bank_accounts where id=$1 and org_id=$2", [id, orgId]))[0]; if (!acc || acc.status !== "verified") throw new Error("Compte non vérifié");
  const prov = needProvider(); const b = await prov.getBalance(acc.provider_ref); const txs = await prov.getTransactions(acc.provider_ref);
  await withTx(async (tx) => { await q("update bank_accounts set partner_balance_minor=$2, balance_at=$3 where id=$1", [id, b.balanceMinor, b.asOf.toISOString()], tx); for (const t of txs) await q("insert into bank_transactions(account_id,external_id,amount_minor,description,booked_at) values($1,$2,$3,$4,$5) on conflict (account_id,external_id) do nothing", [id, t.externalId, t.amountMinor, t.description, t.bookedAt.toISOString()], tx); });
}
export async function disableAccount(orgId: string, a: Actor, id: string) {
  const r = await q("update bank_accounts set status='disabled', is_default=false where id=$1 and org_id=$2 and status<>'disabled' returning id", [id, orgId]); if (!r.length) throw new Error("Compte introuvable");
  await audit({ actorId: a.id, role: a.role, action: "bank_account.disabled", resource: "bank_account", resourceId: id });
}
export const accountNumber = (enc: string) => decrypt(enc); // internal use only (partner calls); never rendered

// ---------- beneficiaries (maker-checker) ----------
export async function createBeneficiary(orgId: string, a: Actor, i: { name: string; institution: string; number: string; kind?: "bank" | "ccp" }) {
  const caps = await institutionCaps(i.institution); if (!caps.capabilities.transfers || caps.integration_status === "not_integrated") throw new Error("Cet établissement ne prend pas en charge les virements pour le moment");
  const n = parseAccountNumber(i.number, i.kind ?? "bank"); const name = clean(i.name, 3, 120, "Nom"); const hash = blindIndex("benef", n);
  const prov = needProvider(); const check = await prov.verifyBeneficiary({ name, institution: i.institution, accountNumber: n });
  const r = await q<{ id: string }>("insert into beneficiaries(org_id,name,institution_code,number_enc,last4,number_hash,name_check,created_by) values($1,$2,$3,$4,$5,$6,$7,$8) on conflict (org_id,number_hash) do nothing returning id", [orgId, name, i.institution, encrypt(n), n.slice(-4), hash, check, a.id]);
  if (!r[0]) throw new Error("Ce bénéficiaire existe déjà");
  await audit({ actorId: a.id, role: a.role, action: "beneficiary.created", resource: "beneficiary", resourceId: r[0].id }); return r[0].id;
}
/** A different person must approve; the partner name-check result is advisory and shown to the approver. */
export async function approveBeneficiary(orgId: string, a: Actor, id: string) {
  const b = (await q<{ status: string; created_by: string }>("select status,created_by from beneficiaries where id=$1 and org_id=$2", [id, orgId]))[0]; if (!b) throw new Error("Bénéficiaire introuvable"); if (b.status === "verified") throw new Error("Déjà vérifié");
  if (b.created_by === a.id) throw new Error("Séparation des tâches : un autre membre doit approuver ce bénéficiaire");
  await q("update beneficiaries set status='verified', approved_by=$2, approved_at=now() where id=$1 and status in ('pending','disabled')", [id, a.id]);
  await audit({ actorId: a.id, role: a.role, action: "beneficiary.approved", resource: "beneficiary", resourceId: id });
}
/** Any change to identity or account re-triggers verification and blocks transfers in the meantime. */
export async function updateBeneficiary(orgId: string, a: Actor, id: string, i: { name?: string; number?: string }) {
  const b = (await q<{ institution_code: string }>("select institution_code from beneficiaries where id=$1 and org_id=$2", [id, orgId]))[0]; if (!b) throw new Error("Bénéficiaire introuvable");
  const sets: string[] = []; const p: unknown[] = [id]; if (i.name) { p.push(clean(i.name, 3, 120, "Nom")); sets.push(`name=$${p.length}`); }
  if (i.number) { const n = parseAccountNumber(i.number, "bank"); p.push(encrypt(n), n.slice(-4), blindIndex("benef", n)); sets.push(`number_enc=$${p.length - 2}`, `last4=$${p.length - 1}`, `number_hash=$${p.length}`); }
  if (!sets.length) throw new Error("Rien à modifier");
  await q(`update beneficiaries set ${sets.join(",")}, status='pending', approved_by=null, approved_at=null, created_by=$${p.push(a.id)} where id=$1`, p); // modifier becomes the maker; a different member must re-approve
  await audit({ actorId: a.id, role: a.role, action: "beneficiary.modified", resource: "beneficiary", resourceId: id, meta: { fields: [i.name && "name", i.number && "account"].filter(Boolean) } });
}
export async function disableBeneficiary(orgId: string, a: Actor, id: string) {
  const r = await q("update beneficiaries set status='disabled' where id=$1 and org_id=$2 and status<>'disabled' returning id", [id, orgId]); if (!r.length) throw new Error("Bénéficiaire introuvable");
  await audit({ actorId: a.id, role: a.role, action: "beneficiary.disabled", resource: "beneficiary", resourceId: id });
}

// ---------- sub-accounts (internal budgeting records, NOT bank accounts) ----------
export async function createSubAccount(orgId: string, a: Actor, name: string, category: string, budgetMinor: number) {
  if (!Number.isInteger(budgetMinor) || budgetMinor < 0) throw new Error("Budget invalide");
  const r = await q<{ id: string }>("insert into sub_accounts(org_id,name,category,budget_minor) values($1,$2,$3,$4) on conflict (org_id,name) do nothing returning id", [orgId, clean(name, 2, 60, "Nom"), category.trim().slice(0, 40) || null, budgetMinor]); if (!r[0]) throw new Error("Ce nom existe déjà");
  await audit({ actorId: a.id, role: a.role, action: "sub_account.created", resource: "sub_account", resourceId: r[0].id }); return r[0].id;
}
export const subAccountUsage = (orgId: string) => q<{ id: string; name: string; category: string | null; budget_minor: string; used: string }>("select s.id,s.name,s.category,s.budget_minor, coalesce((select sum(t.amount_minor) from transfers t where t.sub_account_id=s.id and t.status in ('approved','scheduled','held','submitting','processing','completed','pending_reconciliation')),0) used from sub_accounts s where s.org_id=$1 order by s.name", [orgId]);
export const limitsFor = async (orgId: string, tx?: Tx) => { const r = (await q<{ per_transfer_minor: string; daily_minor: string }>("select per_transfer_minor,daily_minor from banking_limits where org_id=$1", [orgId], tx))[0]; return { perTransfer: num(r?.per_transfer_minor ?? 100_000_000), daily: num(r?.daily_minor ?? 500_000_000) }; };
export async function setLimits(actor: Actor, orgId: string, perTransfer: number, daily: number) {
  if (!Number.isInteger(perTransfer) || !Number.isInteger(daily) || perTransfer < 100 || daily < perTransfer) throw new Error("Plafonds invalides");
  await q("insert into banking_limits(org_id,per_transfer_minor,daily_minor) values($1,$2,$3) on conflict (org_id) do update set per_transfer_minor=excluded.per_transfer_minor, daily_minor=excluded.daily_minor", [orgId, perTransfer, daily]);
  await audit({ actorId: actor.id, role: actor.role, action: "banking.limits_set", resource: "organization", resourceId: orgId, meta: { perTransfer, daily } });
}
