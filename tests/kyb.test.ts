import { describe, it, expect, beforeAll } from "vitest";
import { q } from "@/lib/db";
import { encryptFile, decryptFile } from "@/lib/crypto";
import { sniff, scan } from "@/lib/scan";
import { DEFAULT_FORM } from "@/lib/kyb-form";
import { ensureDefaultForm, loadForm, validateAll, parseSection, startCase, getCaseByOrg, saveSection, addDocument, submitCase, assignToMe, decide, reviewDocument, requestDocument, readDocument, publishVersion, validateField, isVisible, mask, plain, latestDocs, type Case } from "@/lib/kyb";

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF");
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const fd = (o: Record<string, string | string[] | boolean>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) Array.isArray(v) ? v.forEach((x) => f.append(k, x)) : v === true ? f.set(k, "on") : v === false ? 0 : f.set(k, v); return f; };
const M = { id: "00000000-0000-0000-0000-0000000000b1", role: "owner" }, S = { id: "00000000-0000-0000-0000-0000000000c1", role: "verification_agent" };
let org: string, org2: string;
const person = { first_name: "Amine", last_name: "B", dob: "1990-05-01", nationality: "DZ", phone: "0550123456", address: "Alger" };
const business = { legal_name: "Boutique SARL", business_type: "sarl", rc_number: "16/00-1234567B20", nif: "123456789012345", business_address: "Alger", wilaya: "Alger", industry: "retail", est_monthly_revenue: "1000000", est_tx_volume: "300", avg_order_value: "5000", products: "Vêtements" };
beforeAll(async () => {
  await q("insert into institutions(code,name,type) values('BEA','BEA','public') on conflict do nothing");
  await ensureDefaultForm();
  org = (await q<{ id: string }>("insert into organizations(name) values('K1') returning id"))[0].id;
  org2 = (await q<{ id: string }>("insert into organizations(name) values('K2') returning id"))[0].id;
});
const fresh = async (o: string) => (await getCaseByOrg(o))!;
async function fill(c: Case) {
  const { schema } = await loadForm(c.form_key, c.form_version);
  await saveSection(c, M, "person", fd(person)); c = await fresh(org);
  await saveSection(c, M, "business", fd(business)); c = await fresh(org);
  await saveSection(c, M, "ubo", fd({ ubo_list: "Amine 100%" })); c = await fresh(org);
  await saveSection(c, M, "bank", fd({ bank: "BEA", account_holder: "Boutique SARL", rib: "12345678901234567890" })); c = await fresh(org);
  await saveSection(c, M, "terms", fd({ consent: true })); c = await fresh(org);
  void schema; return c;
}

describe("validation engine", () => {
  it("conditional visibility, patterns, age, enums", () => {
    const f = (k: string) => DEFAULT_FORM.sections.flatMap((s) => s.fields).find((x) => x.key === k)!;
    expect(isVisible(f("doc_passport"), { nationality: "DZ" })).toBe(false); expect(isVisible(f("doc_passport"), { nationality: "other" })).toBe(true);
    expect(isVisible(f("doc_statutes"), { business_type: "auto_entrepreneur" })).toBe(false); expect(isVisible(f("doc_statutes"), { business_type: "spa" })).toBe(true);
    expect(validateField(f("nif"), "123")).toMatch(/15/); expect(validateField(f("nif"), "123456789012345")).toBeNull();
    expect(validateField(f("rib"), "1".repeat(19))).not.toBeNull(); expect(validateField(f("phone"), "0550123456")).toBeNull(); expect(validateField(f("phone"), "12345")).not.toBeNull();
    expect(validateField(f("dob"), "2015-01-01")).toMatch(/18/); expect(validateField(f("dob"), "1990-02-30x")).toMatch(/invalide/);
    expect(validateField(f("business_type"), "llc")).toBe("Choix invalide"); expect(validateField(f("consent"), false)).toBe("Obligatoire");
  });
  it("drops hidden answers and encrypts sensitive fields", () => {
    const a = parseSection(DEFAULT_FORM, "business", fd({ ...business, business_type: "association" }), { rc_number: "x" });
    expect(a.rc_number).toBeUndefined(); expect(String(a.nif)).toMatch(/^enc:v1\./); expect(plain(a.nif)).toBe("123456789012345"); expect(mask(a.nif)).toMatch(/2345$/);
    const again = parseSection(DEFAULT_FORM, "business", fd({ ...business, nif: mask(a.nif) }), a); expect(again.nif).toBe(a.nif); // masked echo keeps ciphertext
  });
});
describe("files", () => {
  it("magic-byte sniffing ignores names; EICAR and active PDFs flagged", async () => {
    expect(sniff(PDF)?.mime).toBe("application/pdf"); expect(sniff(PNG)?.mime).toBe("image/png"); expect(sniff(Buffer.from("MZ\x90\x00"))).toBeNull(); expect(sniff(Buffer.from("<script>alert(1)</script>"))).toBeNull();
    expect((await scan(Buffer.from("X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"), "image/png")).clean).toBe(false);
    expect((await scan(Buffer.from("%PDF-1.4 /JavaScript (app.alert(1))"), "application/pdf")).clean).toBe(false); expect((await scan(PDF, "application/pdf")).clean).toBe(true);
  });
  it("envelope encryption roundtrip, per-file keys, tamper detection", () => {
    const a = encryptFile(PDF), b = encryptFile(PDF);
    expect(a.blob.equals(b.blob)).toBe(false); expect(a.dekEnc).not.toBe(b.dekEnc); expect(decryptFile(a.blob, a.dekEnc).equals(PDF)).toBe(true);
    const t = Buffer.from(a.blob); t[t.length - 1] ^= 1; expect(() => decryptFile(t, a.dekEnc)).toThrow();
  });
});
describe("onboarding lifecycle", () => {
  it("cannot submit incomplete; completes with docs; verification requires approved docs", async () => {
    await startCase(org, M); await startCase(org, M); // idempotent
    let c = await fresh(org); expect(c.status).toBe("draft");
    await expect(submitCase(c, M)).rejects.toThrow(/incomplet/);
    c = await fill(c);
    const need = ["doc_id_card", "doc_register", "doc_tax", "doc_statutes", "doc_address", "doc_bank"], future = new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 10);
    await expect(addDocument(c, M, "doc_id_card", { name: "id.pdf", data: PDF }, null)).rejects.toThrow(/expiration/); // expiring doc needs a date
    await expect(addDocument(c, M, "doc_id_card", { name: "id.exe", data: Buffer.from("MZ\x90\x00\x03") }, future)).rejects.toThrow(/non autorisé/);
    await expect(addDocument(c, M, "doc_passport", { name: "p.pdf", data: PDF }, future)).rejects.toThrow(/inconnu/); // hidden for Algerian nationals
    await expect(addDocument(c, M, "doc_tax", { name: "x.png", data: Buffer.concat([PNG, Buffer.from("X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*")]) }, null)).rejects.toThrow(/analyse/);
    expect((await q("select 1 from kyb_documents where scan_status='quarantined'")).length).toBe(1); // recorded, not lost, and blocks submission/download
    for (const k of need) await addDocument(c, M, k, { name: `${k}.pdf`, data: PDF }, ["doc_id_card", "doc_address"].includes(k) ? future : null);
    await submitCase(c, M); c = await fresh(org); expect(c.status).toBe("submitted");
    expect((await q<{ status: string }>("select status from organizations where id=$1", [org]))[0].status).toBe("submitted");
    await expect(saveSection(c, M, "person", fd(person))).rejects.toThrow(/non modifiable/);
    await assignToMe(c, S); c = await fresh(org); expect(c.status).toBe("under_review");
    await expect(decide(S, c, "verified", "Vérification en cours")).rejects.toThrow(/non approuvé/); // docs still pending
    for (const d of await latestDocs(c.id)) await reviewDocument(S, d.id, true);
    await decide(S, c, "verified", "Dossier conforme"); c = await fresh(org); expect(c.status).toBe("verified");
    expect((await q<{ status: string }>("select status from organizations where id=$1", [org]))[0].status).toBe("verified");
    await expect(decide(S, c, "rejected", "retour")).rejects.toThrow(/Transition/);
  });
  it("document versioning keeps history; rejection forces resubmission; info requests gate submission", async () => {
    let c = await fresh(org); await decide(S, c, "restricted", "Revue périodique"); c = await fresh(org); await q("update kyb_cases set status='under_review' where id=$1", [c.id]); c = await fresh(org);
    const d1 = (await latestDocs(c.id)).find((d) => d.field_key === "doc_tax")!;
    await reviewDocument(S, d1.id, false, "illisible"); await requestDocument(S, c, "Relevé bancaire récent", "3 derniers mois"); c = await fresh(org); expect(c.status).toBe("info_required");
    await expect(submitCase(c, M)).rejects.toThrow(/rejeté|en attente|incomplet/);
    await addDocument(c, M, "doc_tax", { name: "tax2.png", data: PNG }, null);
    const reqId = (await q<{ id: string }>("select id from kyb_requests where case_id=$1 and status='open'", [c.id]))[0].id;
    await addDocument(c, M, `req:${reqId}`, { name: "releve.pdf", data: PDF }, null);
    const vers = await q<{ version: number; status: string }>("select version,status from kyb_documents where case_id=$1 and field_key='doc_tax' order by version", [c.id]);
    expect(vers.map((v) => v.version)).toEqual([1, 2, 3]); expect(vers[1].status).toBe("rejected"); // v1 quarantined + v2 rejected stay in history
    await submitCase(c, M);
  });
  it("events are append-only; documents cannot be deleted", async () => {
    await expect(q("update kyb_events set body='x'")).rejects.toThrow(); await expect(q("delete from kyb_events")).rejects.toThrow(); await expect(q("delete from kyb_documents")).rejects.toThrow();
  });
  it("document access: owner and reviewers only, others get null; access is audited", async () => {
    const c = await fresh(org); const d = (await latestDocs(c.id))[0];
    expect(await readDocument({ id: M.id, role: "owner", kind: "merchant", org_id: org }, d.id)).not.toBeNull();
    expect(await readDocument({ id: S.id, role: S.role, kind: "staff", org_id: null }, d.id)).not.toBeNull();
    expect(await readDocument({ id: "x", role: "owner", kind: "merchant", org_id: org2 }, d.id)).toBeNull();
    expect(await readDocument({ id: "x", role: "finance_admin", kind: "staff", org_id: null }, d.id)).toBeNull();
    expect((await q("select 1 from audit_logs where action='kyb.document_accessed'")).length).toBeGreaterThan(1);
  });
});
describe("form builder", () => {
  it("publishes new versions without touching cases on older versions", async () => {
    const before = (await fresh(org)).form_version;
    const v = await publishVersion({ id: S.id, role: "compliance_admin" }, (s) => s.sections[1].fields.push({ key: "vat_number", type: "text", label: { fr: "N° TVA", en: "VAT", ar: "TVA" }, required: false }), "Ajout TVA");
    expect(v).toBe(before + 1); expect((await fresh(org)).form_version).toBe(before);
    expect((await loadForm("kyb_default")).schema.sections[1].fields.some((f) => f.key === "vat_number")).toBe(true);
    expect((await loadForm("kyb_default", before)).schema.sections[1].fields.some((f) => f.key === "vat_number")).toBe(false);
    await expect(publishVersion(S, (s) => s.sections[0].fields.push({ ...s.sections[0].fields[0] }), "dup")).rejects.toThrow(/dupliqué/);
    await expect(publishVersion(S, (s) => s.sections[0].fields.push({ key: "Bad Key", type: "text", label: { fr: "x", en: "x", ar: "x" } }), "bad")).rejects.toThrow(/invalide/);
    await expect(publishVersion(S, (s) => s.sections[0].fields.push({ key: "zz", type: "text", label: { fr: "x", en: "x", ar: "x" }, validation: { pattern: "(" } }), "re")).rejects.toThrow(/régulière/);
  });
});
void validateAll;
