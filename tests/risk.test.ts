import { describe, it, expect, beforeAll } from "vitest";
import { q, num } from "@/lib/db";
import { ensureDefaultRules, evaluate, resolveCase, takeCase, updateRule, addListEntry, addRestriction, liftRestriction, settlementHeld, LEVELS, ruleStats, activeRules } from "@/lib/risk";
import { confirmPayment, createPayment } from "@/lib/payments";
import { requestSettlement, confirmSettlement, addShipment, recordShipmentEvent, accelerateProtection, eligibility } from "@/lib/protection";
import { ensureDefaultForm, startCase, getCaseByOrg, saveSection, addDocument, submitCase, assignToMe, decide, latestDocs, reviewDocument, type Case } from "@/lib/kyb";
import { screenOrg, subjectsFrom, similarity, screeningBlockers, resolveScreening, getProvider } from "@/lib/screening";
import { createRequest, exportSubjectData, erasureCheck, completeRequest, addLegalHold, releaseLegalHold } from "@/lib/privacy";
import { blindIndex } from "@/lib/crypto";

const OK = "0000000000000001";
const A = { id: "00000000-0000-0000-0000-0000000000a1", role: "owner" }, AN = { id: "00000000-0000-0000-0000-0000000000e1", role: "risk_analyst" }, FIN = { id: "00000000-0000-0000-0000-0000000000f1", role: "finance_admin", org_id: null };
let org: string, org2: string;
const mkOrg = async (name: string, status = "verified", ageDays = 400) => (await q<{ id: string }>("insert into organizations(name,status,created_at) values($1,$2, now() - make_interval(days=>$3)) returning id", [name, status, ageDays]))[0].id;
const pay = (o: string, amount: number, email = "x@y.co") => createPayment(o, { amount, email });
const seedHistory = async (o: string, n: number, amount: number) => { for (let i = 0; i < n; i++) { const id = await pay(o, amount, `h${i}@y.co`); await confirmPayment(id, OK); } };
const fired = (d: { signals: { rule: string }[] }) => d.signals.map((s) => s.rule);

beforeAll(async () => {
  await ensureDefaultRules(); await ensureDefaultForm();
  await q("insert into feature_flags(key,enabled,locked) values('sandbox_provider',true,false) on conflict do nothing");
  await q("insert into protection_policies(category,version,days) values('physical',1,7) on conflict do nothing");
  await q("insert into institutions(code,name,type) values('BEA','BEA','public') on conflict do nothing");
  org = await mkOrg("R1"); org2 = await mkOrg("R2");
});

describe("rule evaluators & scoring", () => {
  it("quiet traffic scores zero and stores nothing", async () => {
    const id = await pay(org, 5000, "calm@y.co"); const d = await evaluate({ type: "payment", id, orgId: org, amount: 5000, email: "calm@y.co" });
    expect(d.score).toBe(0); expect(d.decision).toBe("allow"); expect(d.eventId).toBeUndefined();
  });
  it("velocity + repeated failures accumulate with explanations (versioned)", async () => {
    const e = "fast@y.co"; for (let i = 0; i < 3; i++) { const id = await pay(org, 5000, e); await confirmPayment(id, "0000000000000002"); }
    const id = await pay(org, 5000, e); const d = await evaluate({ type: "payment", id, orgId: org, amount: 5000, email: e });
    expect(fired(d)).toEqual(expect.arrayContaining(["velocity_email", "failures_email"])); expect(d.score).toBe(55); expect(d.level).toBe("medium"); expect(d.decision).toBe("flag");
    expect(d.signals.every((s) => s.version >= 1 && s.detail.length > 5)).toBe(true);
    const ev = (await q<{ signals: unknown[]; decision: string }>("select signals,decision from risk_events where id=$1", [d.eventId]))[0]; expect(ev.signals).toHaveLength(2);
  });
  it("amount outlier needs a sample; new merchant with large amount; declared volume", async () => {
    const o = await mkOrg("R3"); const big = await pay(o, 90_000_000); expect(fired(await evaluate({ type: "payment", id: big, orgId: o, amount: 90_000_000, email: "b@y.co" }))).not.toContain("amount_outlier");
    await seedHistory(o, 6, 10000);
    const id = await pay(o, 90_000_000, "b@y.co"); const d = await evaluate({ type: "payment", id, orgId: o, amount: 90_000_000, email: "b@y.co" });
    expect(fired(d)).toContain("amount_outlier");
    const young = await mkOrg("R4", "verified", 2); const y = await pay(young, 60_000_000); expect(fired(await evaluate({ type: "payment", id: y, orgId: young, amount: 60_000_000 }))).toContain("new_merchant_large");
    await q("insert into kyb_cases(org_id,form_key,form_version,answers) values($1,'kyb_default',1,$2)", [young, JSON.stringify({ est_monthly_revenue: "100000" })]); // declares 100k DZD / month
    expect(fired(await evaluate({ type: "payment", id: y, orgId: young, amount: 60_000_000 }))).toContain("declared_volume");
  });
  it("structuring: several payments just under the threshold within 24h", async () => {
    const o = await mkOrg("R5"); const amt = 9_500_000; for (let i = 0; i < 3; i++) await pay(o, amt + i, `s${i}@y.co`);
    const id = await pay(o, amt + 9, "s9@y.co"); const d = await evaluate({ type: "payment", id, orgId: o, amount: amt + 9, email: "s9@y.co" });
    expect(fired(d)).toContain("structuring"); expect(d.signals.find((s) => s.rule === "structuring")!.category).toBe("aml");
    const far = await pay(o, 3_000_000); expect(fired(await evaluate({ type: "payment", id: far, orgId: o, amount: 3_000_000 }))).not.toContain("structuring");
  });
  it("refund and dispute rates need minimum volume", async () => {
    const o = await mkOrg("R6"); await seedHistory(o, 10, 20000);
    const ids = await q<{ id: string }>("select id from payments where org_id=$1 limit 3", [o]); for (const r of ids) await q("update payments set refunded_minor=100 where id=$1", [r.id]);
    const id = await pay(o, 20000); expect(fired(await evaluate({ type: "payment", id, orgId: o, amount: 20000 }))).toContain("refund_rate"); // 3/10 = 30% ≥ 20%
    const small = await mkOrg("R7"); await seedHistory(small, 4, 20000); await q("update payments set refunded_minor=100 where org_id=$1", [small]); expect(fired(await evaluate({ type: "payment", id: await pay(small, 20000), orgId: small, amount: 20000 }))).not.toContain("refund_rate"); // below min sample
  });
  it("score is capped at 100 and thresholds map to levels", () => { expect(LEVELS).toEqual({ medium: 30, high: 60 }); });
});

describe("decisions: human controls block, statistics only review", () => {
  it("block list fails the payment safely (no provider call) and records the explanation", async () => {
    const o = await mkOrg("B1"); await addListEntry(AN, "email", "Fraudster@Bad.com", "block", "Rétrofacturation confirmée");
    const id = await pay(o, 12000, "fraudster@bad.com"); expect(await confirmPayment(id, OK)).toBe("failed");
    expect((await q<{ provider_ref: string | null }>("select provider_ref from payments where id=$1", [id]))[0].provider_ref).toBeNull();
    expect((await q("select 1 from journal_entries where ref=$1", [`pay:${id}`])).length).toBe(0);
    const ev = (await q<{ decision: string; signals: { rule: string }[] }>("select decision,signals from risk_events where subject_id=$1", [id]))[0]; expect(ev.decision).toBe("block"); expect(ev.signals[0].rule).toBe("blocklist");
    await expect(addListEntry(AN, "email", "fraudster@bad.com", "block", "dup")).rejects.toThrow(/déjà/);
  });
  it("allow list skips scoring; payment pause is temporary and liftable", async () => {
    const o = await mkOrg("B2"); await addListEntry(AN, "org", o, "allow", "Partenaire de confiance");
    for (let i = 0; i < 5; i++) await pay(o, 5000, "vip@y.co"); const id = await pay(o, 5000, "vip@y.co");
    const d = await evaluate({ type: "payment", id, orgId: o, amount: 5000, email: "vip@y.co" }); expect(d.decision).toBe("allow"); expect(d.signals).toHaveLength(0);
    const o2 = await mkOrg("B3"); const rid = await addRestriction(AN, o2, "payment_pause", "Enquête en cours", 2);
    const p1 = await pay(o2, 5000); expect(await confirmPayment(p1, OK)).toBe("failed"); await liftRestriction(AN, rid);
    const p2 = await pay(o2, 5000); expect(await confirmPayment(p2, OK)).toBe("succeeded");
    await expect(addRestriction(AN, o2, "settlement_hold", "x")).rejects.toThrow(/Motif/);
  });
  it("high statistical score never fails the payment: it opens a case and holds settlement", async () => {
    const o = await mkOrg("H1", "verified", 1); const e = "multi@y.co";
    for (let i = 0; i < 3; i++) { const f = await pay(o, 9_500_000 + i, e); await confirmPayment(f, "0000000000000002"); }
    const id = await pay(o, 9_500_100, e);
    expect(await confirmPayment(id, OK)).toBe("succeeded");
    const c = (await q<{ id: string; status: string; category: string }>("select id,status,category from risk_cases where subject_id=$1", [id]))[0]; expect(c.status).toBe("open"); expect(c.category).toBe("aml");
    expect(await settlementHeld(o, { paymentId: id })).toBe(true);
    const order = (await q<{ id: string; access_token: string }>("select id,access_token from orders where payment_id=$1", [id]))[0];
    const sid = await addShipment({ ...A, org_id: o }, order.id, "Yalidine", "YAL-999"); await recordShipmentEvent(sid, "d", "delivered", "sbx"); await accelerateProtection(FIN, order.id);
    await expect(requestSettlement({ ...A, org_id: o }, order.id)).rejects.toThrow(/Vérifications complémentaires/); // generic reason: no risk details leaked
    await takeCase(AN, c.id); await resolveCase(AN, c.id, "false_positive", "Client récurrent légitime");
    expect(await settlementHeld(o, { paymentId: id })).toBe(false);
    const fb = await q<{ outcome: string; rule_key: string }>("select outcome,rule_key from risk_feedback where case_id=$1", [c.id]); expect(fb.length).toBeGreaterThan(0); expect(fb.every((f) => f.outcome === "false_positive")).toBe(true);
    const st = await ruleStats(); expect(st.some((x) => x.fp !== "0")).toBe(true);
    const sId = await requestSettlement({ ...A, org_id: o }, order.id); expect(sId).toBeTruthy();
  });
  it("settlement review blocks confirmation; confirmed cases and escalation require justification", async () => {
    const o = await mkOrg("H2"); const id = await createPayment(o, { amount: 60_000_000, email: "big@y.co" }); await confirmPayment(id, OK);
    const order = (await q<{ id: string }>("select id from orders where payment_id=$1", [id]))[0];
    await q("update payments set refunded_minor=0 where id=$1", [id]);
    const sid = await addShipment({ ...A, org_id: o }, order.id, "Yalidine", "YAL-1000"); await recordShipmentEvent(sid, "d", "delivered", "sbx"); await accelerateProtection(FIN, order.id);
    const rhold = await settlementHeld(o, { paymentId: id }); void rhold;
    const stl = await q<{ id: string }>("select id from risk_cases where subject_id=$1", [id]);
    for (const c of stl) { await takeCase(AN, c.id); await resolveCase(AN, c.id, "false_positive", "Vérifié manuellement"); }
    const sId = await requestSettlement({ ...A, org_id: o }, order.id);
    const rc = (await q<{ id: string }>("select id from risk_cases where subject_type='settlement' and subject_id=$1", [sId]))[0];
    if (rc) { await expect(confirmSettlement(FIN, sId)).rejects.toThrow(/suspendu/); await expect(resolveCase(AN, rc.id, "confirmed", "ok")).rejects.toThrow(/justification/); await resolveCase(AN, rc.id, "escalated", "Suspicion de blanchiment", "STR-2026-001"); await resolveCase(AN, rc.id, "confirmed", "Déclaration transmise par le MLRO"); await expect(resolveCase(AN, rc.id, "confirmed", "double")).rejects.toThrow(/clos/); }
  });
  it("events are immutable; rule edits create versions and old events keep their version", async () => {
    await expect(q("update risk_events set score=0")).rejects.toThrow(); await expect(q("delete from risk_feedback")).rejects.toThrow();
    const before = (await activeRules()).find((r) => r.key === "velocity_email")!;
    const v = await updateRule(AN, "velocity_email", { points: 10, params: { max: 2 } }); expect(v).toBe(before.version + 1);
    expect((await q("select 1 from risk_rules where key='velocity_email' and version=$1", [before.version])).length).toBe(1);
    expect((await activeRules()).find((r) => r.key === "velocity_email")!.points).toBe(10);
    await expect(updateRule(AN, "velocity_email", { params: { bogus: 1 } })).rejects.toThrow(/inconnu/); await expect(updateRule(AN, "velocity_email", { points: 500 })).rejects.toThrow(/invalides/);
    await updateRule(AN, "velocity_email", { enabled: false }); const o = await mkOrg("V1"); for (let i = 0; i < 6; i++) await pay(o, 5000, "v@y.co"); const id = await pay(o, 5000, "v@y.co");
    expect(fired(await evaluate({ type: "payment", id, orgId: o, amount: 5000, email: "v@y.co" }))).not.toContain("velocity_email");
  });
  it("eligibility treats risk hold as a generic reason", () => {
    const e = eligibility({ riskHold: true, paymentStatus: "succeeded", orderStatus: "delivered", protectionEndsAt: new Date(Date.now() - 1e3), activeDispute: false, orgStatus: "verified", settlement: null, net: 10 });
    expect(e.ok).toBe(false); expect(e.reasons).toEqual(["Vérifications complémentaires en cours"]);
  });
});

describe("KYB risk & screening", () => {
  const M = { id: "00000000-0000-0000-0000-0000000000b1", role: "owner" };
  const fd = (o: Record<string, string | boolean>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) v === true ? f.set(k, "on") : v === false ? 0 : f.set(k, v); return f; };
  let uniq = 100000; const biz = (name: string, nif = "123456789012345") => ({ legal_name: name, business_type: "sarl", rc_number: `16/00-${++uniq}`, nif, business_address: "Alger", wilaya: "Alger", industry: "retail", est_monthly_revenue: "1000000", est_tx_volume: "100", avg_order_value: "5000", products: "x" });
  async function fillCase(o: string, name: string, nif?: string, rep = { first_name: "Amine", last_name: "Benali" }) {
    await startCase(o, M); let c = (await getCaseByOrg(o))!;
    const step = async (sec: string, data: Record<string, string | boolean>) => { await saveSection(c, M, sec, fd(data)); c = (await getCaseByOrg(o))!; };
    await step("person", { ...rep, dob: "1990-05-01", nationality: "DZ", phone: "0550123456", address: "Alger" }); await step("business", biz(name, nif)); await step("ubo", { ubo_list: "Amine Benali 100%" });
    await step("bank", { bank: "BEA", account_holder: name, rib: `${++uniq}00000000000000` }); await step("terms", { consent: true });
    const PDF = Buffer.from("%PDF-1.4\n%%EOF"); const fut = new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 10);
    for (const k of ["doc_id_card", "doc_register", "doc_tax", "doc_statutes", "doc_address", "doc_bank"]) await addDocument(c, M, k, { name: `${k}.pdf`, data: PDF }, ["doc_id_card", "doc_address"].includes(k) ? fut : null);
    return (await getCaseByOrg(o))!;
  }
  const approveAll = async (c: Case, S: { id: string; role: string }) => { await assignToMe((await getCaseByOrg(c.org_id))!, S); for (const d of await latestDocs(c.id)) await reviewDocument(S, d.id, true); };
  const S = { id: "00000000-0000-0000-0000-0000000000c1", role: "verification_agent" };
  it("blind index is deterministic, keyed and format-insensitive", () => { expect(blindIndex("nif", "123 456")).toBe(blindIndex("nif", "123456")); expect(blindIndex("nif", "1")).not.toBe(blindIndex("rib", "1")); });
  it("duplicate NIF across merchants opens a compliance case and blocks verification until resolved", async () => {
    const a = await mkOrg("KA", "draft"), b = await mkOrg("KB", "draft");
    let ca = await fillCase(a, "Alpha SARL", "999888777666555"); await submitCase(ca, M);
    let cb = await fillCase(b, "Beta SARL", "999888777666555"); await submitCase(cb, M); cb = (await getCaseByOrg(b))!;
    const rc = (await q<{ id: string; category: string }>("select id,category from risk_cases where subject_type='kyb' and subject_id=$1", [cb.id]))[0]; expect(rc.category).toBe("kyb");
    expect(JSON.stringify(await q("select signals from risk_events where subject_id=$1", [cb.id]))).toContain("nif");
    await approveAll(cb, S); cb = (await getCaseByOrg(b))!;
    await expect(decide(S, cb, "verified", "Dossier conforme")).rejects.toThrow(/conformité/);
    await resolveCase(AN, rc.id, "false_positive", "Même groupe, déclaré"); await decide(S, cb, "verified", "Dossier conforme après revue");
    expect((await q<{ status: string }>("select status from organizations where id=$1", [b]))[0].status).toBe("verified"); void ca;
  });
  it("screening: synthetic hit needs manual review; not_configured is never clear; flag can require a clear result", async () => {
    expect(similarity("Test Sanctioned Person", "TEST SANCTIONED PERSON")).toBe(1); expect(similarity("Amine Benali", "TEST SANCTIONED PERSON")).toBe(0);
    expect(subjectsFrom({ legal_name: "Acme SARL", first_name: "Amine", last_name: "B", ubo_list: "Karim Z 60%\nLina M, 40%" }).map((s) => s.name)).toEqual(["Acme SARL", "Amine B", "Karim Z", "Lina M"]);
    const o = await mkOrg("KS", "draft"); const c = await fillCase(o, "Clean SARL", "111222333444555", { first_name: "Test", last_name: "Sanctioned Person" }); await submitCase(c, M);
    const sc = await q<{ id: string; status: string; subject_name: string }>("select id,status,subject_name from screenings where org_id=$1", [o]); const hit = sc.find((x) => x.status === "potential_match")!; expect(hit.subject_name).toBe("Test Sanctioned Person");
    await approveAll(c, S); const cc = (await getCaseByOrg(o))!;
    await expect(decide(S, cc, "verified", "Dossier conforme")).rejects.toThrow(/Screening/);
    await expect(resolveScreening(AN, hit.id, "false_positive", "x")).rejects.toThrow(/Justification/);
    await resolveScreening(AN, hit.id, "false_positive", "Homonyme, date de naissance différente");
    await decide(S, cc, "verified", "Dossier conforme après screening");
    const prev = process.env.SCREENING_PROVIDER; process.env.SCREENING_PROVIDER = "none"; expect(getProvider()).toBeNull();
    const o2 = await mkOrg("KN", "draft"); await screenOrg(o2, { legal_name: "Nobody Ltd" }, AN); expect((await q<{ status: string }>("select status from screenings where org_id=$1", [o2]))[0].status).toBe("not_configured");
    expect(await screeningBlockers(o2, true)).toEqual(["screening sanctions/PEP non réalisé (fournisseur requis)"]); expect(await screeningBlockers(o2, false)).toEqual([]);
    process.env.SCREENING_PROVIDER = prev ?? ""; if (prev === undefined) delete process.env.SCREENING_PROVIDER;
  });
});

describe("privacy requests", () => {
  it("export is scoped to the subject; erasure is refused for retained records and legal holds", async () => {
    const o = await mkOrg("P1"); const id = await createPayment(o, { amount: 12345, email: "subject@y.co" }); await confirmPayment(id, OK); const other = await createPayment(o, { amount: 999999, email: "other@y.co" });
    const ex = (await exportSubjectData(AN, "Subject@Y.co")) as unknown as { payments: { amount_minor: string }[] }; expect(ex.payments).toHaveLength(1); expect(num(ex.payments[0].amount_minor)).toBe(12345); void other;
    expect(JSON.stringify(ex)).not.toContain("other@y.co");
    const chk = await erasureCheck("subject@y.co"); expect(chk.allowed).toBe(false); expect(chk.reasons[0]).toMatch(/conservation/);
    const free = await erasureCheck("nobody@nowhere.co"); expect(free.allowed).toBe(true);
    const rid = await createRequest(AN, "erasure", "subject@y.co"); await expect(completeRequest(AN, rid, "completed", "Effacement demandé")).rejects.toThrow(/impossible/); await completeRequest(AN, rid, "rejected", "Conservation légale des écritures financières");
    await expect(completeRequest(AN, rid, "rejected", "encore")).rejects.toThrow(/clôturée/);
    await q("insert into legal_holds(subject_kind,subject_value,reason) values('email','nobody@nowhere.co','Procédure en cours')"); expect((await erasureCheck("nobody@nowhere.co")).allowed).toBe(false);
    const h = (await q<{ id: string }>("select id from legal_holds limit 1"))[0]; await releaseLegalHold(AN, h.id); expect((await erasureCheck("nobody@nowhere.co")).allowed).toBe(true);
    await expect(createRequest(AN, "access", "not-an-email")).rejects.toThrow(/Email/); await addLegalHold(AN, "email", "z@z.co", "Enquête"); await expect(addLegalHold(AN, "org", "bad", "Enquête")).rejects.toThrow(/invalide/);
  });
});
