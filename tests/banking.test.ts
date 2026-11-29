import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { q, num } from "@/lib/db";
import { setInstitution, linkAccount, verifyAccount, setDefaultAccount, syncAccount, createBeneficiary, approveBeneficiary, updateBeneficiary, createSubAccount, subAccountUsage, setLimits, parseAccountNumber } from "@/lib/banking";
import { createTransfer, approveTransfer, cancelTransfer, reconcileTransfer, runTransferJobs, recoverTransfer, receiptPdf, estimateFee } from "@/lib/transfers";
import { requestCard, approveCard, rejectCard, setCardStatus, authorize, updateLimits, replaceCard, startReveal, consumeReveal, activatePhysical } from "@/lib/cards";
import { sandboxCardDetails } from "@/lib/card-provider";
import { ensureDefaultRules, resolveCase, takeCase } from "@/lib/risk";

const RIB = (n: number) => String(n).padStart(20, "0");
let org: string, org2: string, maker: string, checker: string, acct: string, benef: string, uid = 0;
const M = () => ({ id: maker, role: "finance_manager" }), C = () => ({ id: checker, role: "owner" }), ADMIN = { id: "00000000-0000-0000-0000-0000000000ad", role: "super_admin" };
const user = async (o: string, email: string, role: string) => (await q<{ id: string }>("insert into users(email,name,password_hash,kind,role,org_id) values($1,$2,'x','merchant',$3,$4) returning id", [email, email.split("@")[0], role, o]))[0].id;
async function readyAccount(o: string, creator = M(), approver = C(), n = 1000 + ++uid) {
  const l = await linkAccount(o, creator, { institution: "BEA", kind: "bank", holder: "Boutique Démo", number: RIB(n) }); await verifyAccount(o, creator, l.id, l.sandboxCode!); return l.id;
}
async function readyBenef(o: string, n = 5000 + ++uid) { const id = await createBeneficiary(o, M(), { name: "Fournisseur Alger", institution: "BEA", number: RIB(n * 10 + 1) }); await approveBeneficiary(o, C(), id); return id; }
const tr = (amount: number, o: Partial<Parameters<typeof createTransfer>[2]> = {}) => createTransfer(org, M(), { accountId: acct, beneficiaryId: benef, amountMinor: amount, purpose: "supplier_payment", reference: "Facture 2026-001", idemKey: `idem-${Date.now()}-${Math.random().toString(36).slice(2)}`, ...o });
const status = async (id: string) => (await q<{ status: string; failure_reason: string | null; attempts: number; note: string | null }>("select status,failure_reason,attempts,note from transfers where id=$1", [id]))[0];
const bal = async (a: string) => num((await q<{ b: string }>("select balance_minor b from sandbox_partner_accounts where ref=(select provider_ref from bank_accounts where id=$1)", [a]))[0].b);

beforeAll(async () => {
  await q("insert into institutions(code,name,type,capabilities,integration_status) values('BEA','BEA','public','{\"linking\":true,\"transfers\":true,\"cards\":true}','sandbox'),('ABC','ABC Bank','private','{}','not_integrated') on conflict (code) do update set capabilities=excluded.capabilities, integration_status=excluded.integration_status");
  await q("insert into feature_flags(key,enabled,locked) values('live_transfers',false,true),('sandbox_provider',true,false) on conflict do nothing");
  await q("insert into protection_policies(category,version,days) values('physical',1,7) on conflict do nothing"); await ensureDefaultRules();
  org = (await q<{ id: string }>("insert into organizations(name,status) values('B1','verified') returning id"))[0].id; org2 = (await q<{ id: string }>("insert into organizations(name,status) values('B2','verified') returning id"))[0].id;
  maker = await user(org, "maker@b1.dz", "finance_manager"); checker = await user(org, "checker@b1.dz", "owner");
  acct = await readyAccount(org); benef = await readyBenef(org);
});
afterEach(() => { delete process.env.BANKING_PROVIDER; delete process.env.CARD_ISSUER; });

describe("directory & accounts", () => {
  it("only sandbox-enabled institutions allow linking; live status is gated by the production flag", async () => {
    await expect(linkAccount(org, M(), { institution: "ABC", kind: "bank", holder: "X Y Z", number: RIB(1) })).rejects.toThrow(/ne prend pas en charge/);
    await expect(setInstitution(ADMIN, "ABC", { linking: true }, "live")).rejects.toThrow(/verrouillé/); await setInstitution(ADMIN, "ABC", { linking: true, transfers: true }, "sandbox");
    expect((await linkAccount(org2, M(), { institution: "ABC", kind: "bank", holder: "Test Org", number: RIB(77) })).id).toBeTruthy(); await setInstitution(ADMIN, "ABC", {}, "not_integrated");
  });
  it("validates numbers, encrypts at rest, rejects duplicates, verifies ownership with attempt limit", async () => {
    expect(() => parseAccountNumber("1234", "bank")).toThrow(/20 chiffres/); expect(() => parseAccountNumber("12ab", "ccp")).toThrow(/chiffres/); expect(parseAccountNumber("0000 1111-2222.3333 4444", "bank")).toHaveLength(20);
    const n = 900001; const l = await linkAccount(org, M(), { institution: "BEA", kind: "bank", holder: "Boutique Démo", number: RIB(n) });
    const row = JSON.stringify((await q("select number_enc,last4,number_hash from bank_accounts where id=$1", [l.id]))[0]); expect(row).not.toContain(RIB(n)); expect(row).toContain("0001");
    await expect(linkAccount(org, M(), { institution: "BEA", kind: "bank", holder: "Boutique Démo", number: RIB(n) })).rejects.toThrow(/déjà lié/);
    await expect(setDefaultAccount(org, M(), l.id)).rejects.toThrow(/vérifié/);
    for (let i = 0; i < 5; i++) await expect(verifyAccount(org, M(), l.id, "000000")).rejects.toThrow(/incorrect/); await expect(verifyAccount(org, M(), l.id, l.sandboxCode!)).rejects.toThrow(/Trop de tentatives/);
    expect((await q<{ status: string }>("select status from bank_accounts where id=$1", [l.id]))[0].status).toBe("disabled");
    await expect(verifyAccount(org2, M(), acct, "123456")).rejects.toThrow(/introuvable/); // tenant isolation
  });
  it("verification sets default, syncs partner balance and statement lines", async () => {
    const a = (await q<{ is_default: boolean; partner_balance_minor: string; balance_at: string }>("select is_default,partner_balance_minor,balance_at from bank_accounts where id=$1", [acct]))[0]; expect(a.is_default).toBe(true); expect(num(a.partner_balance_minor)).toBe(1_000_000_000); expect(a.balance_at).toBeTruthy();
    expect(num((await q<{ n: string }>("select count(*) n from bank_transactions where account_id=$1", [acct]))[0].n)).toBeGreaterThan(0); await syncAccount(org, acct);
  });
  it("is disabled without a configured partner (never faked)", async () => { process.env.BANKING_PROVIDER = "none"; await expect(linkAccount(org, M(), { institution: "BEA", kind: "bank", holder: "Boutique Démo", number: RIB(31337) })).rejects.toThrow(/Aucun partenaire/); });
});

describe("beneficiaries", () => {
  it("require approval by another member; changes force re-verification and block transfers", async () => {
    const id = await createBeneficiary(org, M(), { name: "Nouveau Fournisseur", institution: "BEA", number: RIB(777001) });
    await expect(approveBeneficiary(org, M(), id)).rejects.toThrow(/Séparation/); await expect(createBeneficiary(org, M(), { name: "Doublon", institution: "BEA", number: RIB(777001) })).rejects.toThrow(/existe déjà/);
    await expect(tr(100000, { beneficiaryId: id })).rejects.toThrow(/non vérifié/); await approveBeneficiary(org, C(), id); const t = await tr(100000, { beneficiaryId: id }); expect(t).toBeTruthy();
    await updateBeneficiary(org, C(), id, { number: RIB(777002) }); expect((await q<{ status: string }>("select status from beneficiaries where id=$1", [id]))[0].status).toBe("pending");
    await expect(approveTransfer(org, C(), t)).rejects.toThrow(/nouvelle vérification/); await expect(approveBeneficiary(org, C(), id)).rejects.toThrow(/Séparation/); await approveBeneficiary(org, M(), id);
    await expect(approveBeneficiary(org2, C(), id)).rejects.toThrow(/introuvable/);
  });
});

describe("transfers", () => {
  it("validates input, enforces limits, is idempotent and maker-checker", async () => {
    await expect(tr(50)).rejects.toThrow(/Montant/); await expect(tr(100000, { reference: "<script>" })).rejects.toThrow(/Référence/); await expect(tr(100000, { purpose: "gift" })).rejects.toThrow(/Motif/);
    await expect(tr(100000, { scheduledFor: new Date(Date.now() + 1000) })).rejects.toThrow(/Date planifiée/); await expect(tr(100_000_001)).rejects.toThrow(/plafond par virement/);
    await expect(createTransfer(org, M(), { accountId: acct, beneficiaryId: benef, amountMinor: 100000, purpose: "salary", reference: "Salaire", idemKey: "short" })).rejects.toThrow(/idempotence/);
    const key = "idem-fixed-key-001"; const a = await tr(123400, { idemKey: key }), b = await tr(123400, { idemKey: key }); expect(a).toBe(b);
    await expect(approveTransfer(org, M(), a)).rejects.toThrow(/Séparation/); await expect(q("update transfers set approved_by=created_by where id=$1", [a])).rejects.toThrow(/maker-checker/);
    await expect(q("update transfers set amount_minor=1 where id=$1", [a])).rejects.toThrow(/immutable/); await expect(approveTransfer(org2, C(), a)).rejects.toThrow(/introuvable/);
    expect(await approveTransfer(org, C(), a)).toBe("completed"); expect((await status(a)).status).toBe("completed"); await expect(approveTransfer(org, C(), a)).rejects.toThrow(/plus en attente/);
    expect(estimateFee(100000)).toBe(5000); expect(estimateFee(10_000_000)).toBe(40000);
  });
  it("daily limit counts live transfers", async () => {
    const o = (await q<{ id: string }>("insert into organizations(name,status) values('B3','verified') returning id"))[0].id; const m = await user(o, "m3@b3.dz", "finance_manager"); const c = await user(o, "c3@b3.dz", "owner");
    const A = { id: m, role: "finance_manager" }, B = { id: c, role: "owner" }; const l = await linkAccount(o, A, { institution: "BEA", kind: "bank", holder: "Org Trois", number: RIB(88001) }); await verifyAccount(o, A, l.id, l.sandboxCode!);
    const bid = await createBeneficiary(o, A, { name: "Bénéf Trois", institution: "BEA", number: RIB(88002) }); await approveBeneficiary(o, B, bid); await setLimits(ADMIN, o, 1_000_000, 1_500_000);
    const mk = (amt: number) => createTransfer(o, A, { accountId: l.id, beneficiaryId: bid, amountMinor: amt, purpose: "other", reference: "Test limite", idemKey: `lim-${Math.random().toString(36).slice(2)}-xx` });
    await mk(1_000_000); await expect(mk(600_000)).rejects.toThrow(/journalier/); const t = await mk(500_000); await cancelTransfer(o, A, t); await mk(500_000); // cancelled transfers free the budget
    await expect(setLimits(ADMIN, o, 100, 50)).rejects.toThrow(/invalides/);
  });
  it("partner rejection fails with a reason; recovery creates a NEW instruction needing approval", async () => {
    const t = await tr(500013); await approveTransfer(org, C(), t); const s = await status(t); expect(s.status).toBe("failed"); expect(s.failure_reason).toBe("beneficiary_account_closed");
    const before = await bal(acct); await expect(cancelTransfer(org, M(), t)).rejects.toThrow(/Annulation impossible/); const n = await recoverTransfer(org, M(), t, "recover-key-0001"); expect(n).not.toBe(t); expect((await status(n)).status).toBe("pending_approval"); expect(await bal(acct)).toBe(before);
    await expect(recoverTransfer(org, M(), n, "recover-key-0002")).rejects.toThrow(/échoué/);
  });
  it("timeout where the partner EXECUTED: parked as pending_reconciliation, resolved once, debited exactly once", async () => {
    const before = await bal(acct); const t = await tr(600099); await approveTransfer(org, C(), t); expect((await status(t)).status).toBe("pending_reconciliation");
    expect(await bal(acct)).toBe(before - 600099); // partner debited
    expect(await reconcileTransfer(org, t)).toBe("completed"); expect(await reconcileTransfer(org, t)).toBe("completed"); expect(await bal(acct)).toBe(before - 600099); // no second debit
    expect(num((await q<{ n: string }>("select count(*) n from sandbox_bank_ops where idem_key=$1", [`shyft-${t}`]))[0].n)).toBe(1);
  });
  it("timeout where the partner never received it: never marked failed, bounded safe resubmissions, no debit", async () => {
    const before = await bal(acct); const t = await tr(700098); await approveTransfer(org, C(), t); expect((await status(t)).status).toBe("pending_reconciliation");
    for (let i = 0; i < 5; i++) await reconcileTransfer(org, t); const s = await status(t); expect(s.status).toBe("pending_reconciliation"); expect(s.attempts).toBeLessThanOrEqual(3); expect(await bal(acct)).toBe(before);
  });
  it("processing transfers complete later via polling", async () => {
    const before = await bal(acct); const t = await tr(800077); await approveTransfer(org, C(), t); expect((await status(t)).status).toBe("processing"); expect(await bal(acct)).toBe(before);
    expect(await reconcileTransfer(org, t)).toBe("processing"); await q("update sandbox_bank_ops set complete_at=now()-interval '1 second' where idem_key=$1", [`shyft-${t}`]); expect(await reconcileTransfer(org, t)).toBe("completed"); expect(await bal(acct)).toBe(before - 800077);
  });
  it("scheduled transfers wait for their date, then release", async () => {
    const t = await tr(150000, { scheduledFor: new Date(Date.now() + 3600_000) }); expect(await approveTransfer(org, C(), t)).toBe("scheduled"); await runTransferJobs(); expect((await status(t)).status).toBe("scheduled");
    await expect(q("update transfers set status='completed' where id=$1", [t])).resolves.toBeDefined(); await q("update transfers set status='scheduled' where id=$1", [t]).catch(() => undefined);
  });
  it("released scheduled transfer executes; cancellation allowed only before submission", async () => {
    const t = await tr(250000, { scheduledFor: new Date(Date.now() + 3600_000) }); await approveTransfer(org, C(), t); await q("update transfers set scheduled_for=now()-interval '1 minute' where id=$1", [t]); await runTransferJobs(); expect((await status(t)).status).toBe("completed");
    const t2 = await tr(260000); await cancelTransfer(org, M(), t2); expect((await status(t2)).status).toBe("cancelled"); await expect(approveTransfer(org, C(), t2)).rejects.toThrow(/plus en attente/);
  });
  it("large transfer to a fresh beneficiary is held for risk review and released only after the case is cleared", async () => {
    const nb = await createBeneficiary(org, M(), { name: "Tout Nouveau", institution: "BEA", number: RIB(999123) }); await approveBeneficiary(org, C(), nb); const before = await bal(acct);
    const t = await tr(50_000_000, { beneficiaryId: nb }); await approveTransfer(org, C(), t); const s = await status(t); expect(s.status).toBe("held"); expect(s.note).toMatch(/complémentaires/); expect(await bal(acct)).toBe(before);
    expect((await q("select 1 from sandbox_bank_ops where idem_key=$1", [`shyft-${t}`])).length).toBe(0); await runTransferJobs(); expect((await status(t)).status).toBe("held");
    const c = (await q<{ id: string }>("select id from risk_cases where subject_type='transfer' and subject_id=$1", [t]))[0]; await takeCase({ id: "00000000-0000-0000-0000-0000000000e1", role: "risk_analyst" }, c.id); await resolveCase({ id: "00000000-0000-0000-0000-0000000000e1", role: "risk_analyst" }, c.id, "false_positive", "Fournisseur connu, facture vérifiée");
    await runTransferJobs(); expect((await status(t)).status).toBe("completed"); expect(await bal(acct)).toBe(before - 50_000_000);
  });
  it("completed transfers emit a webhook event and notify the org once; receipts hide the full account", async () => {
    const t = await tr(310000); await approveTransfer(org, C(), t);
    expect((await q("select 1 from webhook_events where type='transfer.completed' and payload->'data'->'object'->>'id'=$1", [t])).length).toBe(1);
    expect((await q("select 1 from email_messages where dedupe_key like $1", [`tr:${t}:exécuté:%`])).length).toBeGreaterThan(0);
    const pdf = (await receiptPdf(org, t))!.toString("latin1"); expect(pdf).toContain("Facture 2026-001"); expect(pdf).toContain("SANDBOX"); const full = RIB(1001 + 1); expect(pdf).not.toContain(full); expect(await receiptPdf(org2, t)).toBeNull();
  });
  it("sub-accounts track budgets as internal records", async () => {
    const sid = await createSubAccount(org, M(), "Fournitures", "ops", 10_000_000); await expect(createSubAccount(org, M(), "Fournitures", "ops", 1)).rejects.toThrow(/existe/);
    const t = await tr(220000, { subAccountId: sid }); await approveTransfer(org, C(), t); const u = (await subAccountUsage(org)).find((x) => x.id === sid)!; expect(num(u.used)).toBe(220000);
    await expect(tr(100000, { subAccountId: (await createSubAccount(org2, M(), "Autre", "", 0)) })).rejects.toThrow(/Sous-compte/);
  });
});

describe("cards", () => {
  const req = (o: Partial<Parameters<typeof requestCard>[2]> = {}) => requestCard(org, M(), { name: "Carte pub", cardholder: "Lina Benali", ...o });
  const issued = async (o: Partial<Parameters<typeof requestCard>[2]> = {}) => { const id = await req(o); await approveCard(org, C(), id); return id; };
  it("request needs another approver; DB enforces it; validations", async () => {
    await expect(req({ usage: "temporary" })).rejects.toThrow(/Durée/); await expect(req({ type: "physical" })).rejects.toThrow(/Adresse/); await expect(req({ mcc: ["12"] })).rejects.toThrow(/MCC/); await expect(req({ countries: ["DZA"] })).rejects.toThrow(/Pays/); await expect(req({ perTx: 5 })).rejects.toThrow(/invalide/);
    const id = await req({ perTx: 100000 }); await expect(approveCard(org, M(), id)).rejects.toThrow(/Séparation/); await expect(approveCard(org2, C(), id)).rejects.toThrow(/introuvable/); await approveCard(org, C(), id); await expect(approveCard(org, C(), id)).rejects.toThrow(/déjà traitée/);
    await expect(q("update cards set approved_by=created_by where id=$1", [id])).rejects.toThrow(/maker-checker/);
    const rj = await req(); await rejectCard(org, C(), rj); await expect(approveCard(org, C(), rj)).rejects.toThrow(/déjà traitée/);
  });
  it("stores only last4/expiry; the full number exists only in the issuer reveal and is Luhn-valid test data", async () => {
    const id = await issued(); const c = (await q<Record<string, unknown>>("select * from cards where id=$1", [id]))[0]; const d = sandboxCardDetails(String(c.provider_card_id));
    expect(JSON.stringify(c)).not.toContain(d.pan); expect(JSON.stringify(c)).not.toContain(d.cvv + '"'); expect(c.last4).toBe(d.pan.slice(-4)); expect(c.brand).toBe("TEST"); expect(d.pan.startsWith("9999")).toBe(true);
    const digits = [...d.pan].map(Number).reverse(); const sum = digits.reduce((s, n, i) => s + (i % 2 ? (n * 2 > 9 ? n * 2 - 9 : n * 2) : n), 0); expect(sum % 10).toBe(0); expect(d.pan).toHaveLength(16); expect(d.cvv).toHaveLength(3);
    expect(sandboxCardDetails(String(c.provider_card_id))).toEqual(d);
  });
  it("lifecycle: freeze/unfreeze/terminate; terminated is final; physical cards are ordered then activated", async () => {
    const id = await issued(); await setCardStatus(org, M(), id, "frozen"); await expect(setCardStatus(org, M(), id, "frozen")).rejects.toThrow(/impossible/); await setCardStatus(org, M(), id, "active"); await setCardStatus(org, M(), id, "terminated");
    await expect(setCardStatus(org, M(), id, "active")).rejects.toThrow(/impossible/); await expect(q("update cards set status='active' where id=$1", [id])).rejects.toThrow(/terminated/);
    const p = await issued({ type: "physical", address: "12 rue Didouche Mourad, Alger" }); expect((await q<{ status: string }>("select status from cards where id=$1", [p]))[0].status).toBe("ordered"); await activatePhysical(org, M(), p); expect((await q<{ status: string }>("select status from cards where id=$1", [p]))[0].status).toBe("active");
  });
  it("authorization enforces status, limits, MCC, country, expiry and single use; every decision is recorded", async () => {
    const id = await issued({ perTx: 100000, daily: 150000, monthly: 400000, mcc: ["5734", "4816"], countries: ["DZ", "FR"] });
    const a = (amt: number, o: Partial<{ mcc: string; country: string }> = {}, at?: Date) => authorize(id, { amountMinor: amt, merchant: "Shop", mcc: "5734", country: "DZ", ...o }, at);
    expect((await a(90000)).approved).toBe(true); expect((await a(120000)).reason).toMatch(/par transaction/); expect((await a(90000)).reason).toMatch(/journalier/); expect((await a(50000, { mcc: "5999" })).reason).toMatch(/MCC/); expect((await a(50000, { country: "US" })).reason).toMatch(/pays/);
    expect((await a(50000, { mcc: "" })).reason).toMatch(/MCC/); // missing/blank MCC is not allowed when the card restricts categories
    const later = new Date(Date.now() + 2 * 864e5); for (let d = 0; d < 3; d++) expect((await a(100000, {}, new Date(later.getTime() + d * 864e5))).approved).toBe(true); expect((await a(100000, {}, new Date(later.getTime() + 3 * 864e5))).reason).toMatch(/mensuel/);
    await setCardStatus(org, M(), id, "frozen"); expect((await a(1000, {}, later)).reason).toMatch(/frozen/);
    expect(num((await q<{ n: string }>("select count(*) n from card_transactions where card_id=$1", [id]))[0].n)).toBeGreaterThanOrEqual(8); await expect(authorize(id, { amountMinor: 50, merchant: "x" })).rejects.toThrow(/Montant/);
    const t = await issued({ usage: "temporary", validDays: 1 }); expect((await authorize(t, { amountMinor: 5000, merchant: "S" })).approved).toBe(true); expect((await authorize(t, { amountMinor: 5000, merchant: "S" }, new Date(Date.now() + 3 * 864e5))).reason).toMatch(/validité/);
    const s = await issued({ usage: "single_use" }); expect((await authorize(s, { amountMinor: 5000, merchant: "S" })).approved).toBe(true); const r2 = await authorize(s, { amountMinor: 5000, merchant: "S" }); expect(r2.approved).toBe(false); expect((await q<{ status: string }>("select status from cards where id=$1", [s]))[0].status).toBe("terminated");
    expect((await q("select 1 from webhook_events where type='card.transaction'")).length).toBeGreaterThan(5);
  });
  it("limit increases need an approver; decreases are immediate; replacement keeps controls and needs approval", async () => {
    const id = await issued({ perTx: 100000, daily: 200000 }); await updateLimits(org, M(), id, { perTx: 50000 }, false); await expect(updateLimits(org, M(), id, { daily: 300000 }, false)).rejects.toThrow(/approbateur/); await updateLimits(org, C(), id, { daily: 300000 }, true);
    const r = await replaceCard(org, M(), id); const nc = (await q<{ status: string; replaced_card_id: string; daily_minor: string }>("select status,replaced_card_id,daily_minor from cards where id=$1", [r]))[0]; expect(nc.status).toBe("pending_approval"); expect(nc.replaced_card_id).toBe(id); expect(num(nc.daily_minor)).toBe(300000);
    expect((await q<{ status: string }>("select status from cards where id=$1", [id]))[0].status).toBe("terminated");
  });
  it("sensitive reveal is short-lived, single-use and rate limited", async () => {
    const id = await issued(); const tok = await startReveal(org, M(), id); const first = await consumeReveal(tok); expect(first?.provider_card_id).toBeTruthy(); expect(await consumeReveal(tok)).toBeNull(); expect(await consumeReveal("nope")).toBeNull();
    const t2 = await startReveal(org, M(), id); await q("update card_reveals set expires_at=now()-interval '1 second' where used_at is null"); expect(await consumeReveal(t2)).toBeNull();
    await expect(startReveal(org2, M(), id)).rejects.toThrow(/indisponibles/); for (let i = 0; i < 3; i++) await startReveal(org, M(), id); await expect(startReveal(org, M(), id)).rejects.toThrow(/Trop de demandes/);
    expect(JSON.stringify(await q("select * from audit_logs where action like 'card.%'"))).not.toMatch(/9999\d{12}/);
  });
  it("is disabled without a configured issuer", async () => { const id = await req(); process.env.CARD_ISSUER = "none"; await expect(approveCard(org, C(), id)).rejects.toThrow(/Aucun émetteur/); });
});
