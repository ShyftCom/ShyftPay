import { describe, it, expect, beforeAll } from "vitest";
import { q, num } from "@/lib/db";
import { parseRange, bucketKeys, bucketStart, overview, pct, MAX_DAYS } from "@/lib/analytics";
import { toCsv, toXlsx, maskEmail, exportReport, generate, nextRun, periodRange, createSchedule, deleteSchedule, runSchedules, readRun, REPORTS, type Col } from "@/lib/reports";
import { zipRead, crc32, buildXlsx } from "@/lib/xlsx";
import { getObject } from "@/lib/storage";

const NOW = new Date("2026-06-30T12:00:00Z"); let A: string, B: string, owner: string, acct: string, emp: string;
const ins = (org: string, amount: number, status: string, at: string, o: { fee?: number; refunded?: number; cat?: string; email?: string; link?: string; desc?: string } = {}) => q<{ id: string }>("insert into payments(org_id,amount_minor,status,fee_bps,fee_minor,refunded_minor,category,customer_email,link_id,description,created_at,updated_at) values($1,$2,$3,150,$4,$5,$6,$7,$8,$9,$10,$10) returning id", [org, amount, status, o.fee ?? Math.floor(amount * 0.015), o.refunded ?? 0, o.cat ?? "physical", o.email ?? null, o.link ?? null, o.desc ?? null, at]).then((r) => r[0].id);
const rng = (extra: Record<string, string> = {}) => parseRange({ from: "2026-06-01", to: "2026-06-30", ...extra }, NOW);
const OWNER = () => ({ id: owner, role: "owner", orgId: A, kind: "merchant" as const }), ACCT = () => ({ id: acct, role: "accountant", orgId: A, kind: "merchant" as const }), EMP = () => ({ id: emp, role: "employee", orgId: A, kind: "merchant" as const });
const FIN = { id: "00000000-0000-0000-0000-0000000000f1", role: "finance_admin", orgId: null, kind: "staff" as const };
const user = async (o: string | null, email: string, role: string, kind: string) => (await q<{ id: string }>("insert into users(email,name,password_hash,kind,role,org_id) values($1,$2,'x',$3,$4,$5) returning id", [email, email.split("@")[0], kind, role, o]))[0].id;

beforeAll(async () => {
  await q("insert into protection_policies(category,version,days) values('physical',1,7) on conflict do nothing");
  A = (await q<{ id: string }>("insert into organizations(name,status,created_at) values('An A','verified','2026-05-01') returning id"))[0].id; B = (await q<{ id: string }>("insert into organizations(name,status,created_at) values('An B','verified','2026-06-15') returning id"))[0].id;
  owner = await user(A, "owner@a.dz", "owner", "merchant"); acct = await user(A, "acct@a.dz", "accountant", "merchant"); emp = await user(A, "emp@a.dz", "employee", "merchant");
  await ins(A, 80000, "succeeded", "2026-05-20T10:00:00Z", { fee: 1200, email: "a@x.dz" });
  const prod = (await q<{ id: string }>("insert into products(org_id,name) values($1,'Casque Pro') returning id", [A]))[0].id; const price = (await q<{ id: string }>("insert into prices(org_id,product_id,amount_minor,type) values($1,$2,100000,'one_time') returning id", [A, prod]))[0].id; const link = (await q<{ id: string }>("insert into payment_links(org_id,slug,type,price_id,created_by) values($1,'slug-analytics-1','product',$2,$3) returning id", [A, price, owner]))[0].id;
  const p1 = await ins(A, 100000, "succeeded", "2026-06-03T09:00:00Z", { fee: 1500, email: "a@x.dz", link, desc: "Casque Pro", cat: "physical" });
  const p2 = await ins(A, 200000, "succeeded", "2026-06-04T09:00:00Z", { fee: 3000, email: "b@x.dz", cat: "electronics", desc: "=HYPERLINK(\"http://evil\")" });
  await ins(A, 50000, "failed", "2026-06-05T09:00:00Z", { email: "c@x.dz" });
  const p4 = await ins(A, 100000, "partially_refunded", "2026-06-10T09:00:00Z", { fee: 1500, refunded: 30000, email: "a@x.dz", desc: 'Commande, "spéciale"\nligne 2' });
  await q("insert into refunds(payment_id,amount_minor,reason,created_at) values($1,30000,'retour','2026-06-11T09:00:00Z')", [p4]);
  await ins(B, 999999, "succeeded", "2026-06-03T09:00:00Z", { email: "z@y.dz" });
  const o1 = (await q<{ id: string }>("insert into orders(org_id,payment_id,category,policy_version,protection_days,status,delivered_at,created_at) values($1,$2,'physical',1,7,'delivered','2026-06-05T09:00:00Z','2026-06-03T09:00:00Z') returning id", [A, p1]))[0].id;
  await q("insert into orders(org_id,payment_id,category,policy_version,protection_days,status,created_at) values($1,$2,'physical',1,7,'shipped','2026-06-04T09:00:00Z')", [A, p2]);
  await q("insert into disputes(order_id,category,description) values($1,'damaged','Produit abîmé à la livraison')", [o1]);
  await q("insert into settlements(order_id,org_id,amount_minor,status,created_at,confirmed_at) values($1,$2,98000,'confirmed','2026-06-12T08:00:00Z','2026-06-12T18:00:00Z')", [o1, A]);
  const inv = (await q<{ id: string }>("insert into invoices(org_id,customer_name,customer_email,subtotal_minor,total_minor,status) values($1,'Client Inv','inv@c.dz',50000,50000,'draft') returning id", [A]))[0].id;
  await q("insert into invoice_lines(invoice_id,description,quantity,unit_amount_minor) values($1,'Conseil SEO',2,25000)", [inv]);
  await q("update invoices set status='paid', number='INV-T-1', issued_at='2026-06-06', due_date='2026-06-20', paid_at='2026-06-08T10:00:00Z' where id=$1", [inv]);
});

describe("range parsing", () => {
  it("presets, inclusive custom end dates, comparison ranges and bucket granularity", () => {
    const d = parseRange({}, NOW); expect(d.range.to.toISOString()).toBe("2026-07-01T00:00:00.000Z"); expect(d.range.from.toISOString()).toBe("2026-06-01T00:00:00.000Z"); expect(d.bucket).toBe("day");
    const c = rng(); expect(c.range.from.toISOString()).toBe("2026-06-01T00:00:00.000Z"); expect(c.range.to.toISOString()).toBe("2026-07-01T00:00:00.000Z");
    const p = rng({ compare: "previous" }); expect(p.prev!.to.toISOString()).toBe("2026-06-01T00:00:00.000Z"); expect(p.prev!.from.toISOString()).toBe("2026-05-02T00:00:00.000Z");
    expect(rng({ compare: "year" }).prev!.from.toISOString()).toBe("2025-06-01T00:00:00.000Z"); expect(rng({ compare: "nope" }).prev).toBeNull();
    expect(parseRange({ preset: "90d" }, NOW).bucket).toBe("week"); expect(parseRange({ preset: "365d" }, NOW).bucket).toBe("month"); expect(parseRange({ preset: "weird" }, NOW).range.to.getTime() - parseRange({ preset: "weird" }, NOW).range.from.getTime()).toBe(30 * 864e5);
  });
  it("rejects invalid, reversed and oversized ranges", () => {
    for (const bad of [{ from: "2026-13-01", to: "2026-06-30" }, { from: "2026-06-01" }, { from: "06/01/2026", to: "2026-06-30" }, { from: "2026-02-30", to: "2026-03-05" }]) expect(() => parseRange(bad, NOW)).toThrow(/invalides/);
    expect(() => parseRange({ from: "2026-06-30", to: "2026-06-01" }, NOW)).toThrow(/précéder/); expect(() => parseRange({ from: "2020-01-01", to: "2026-06-30" }, NOW)).toThrow(new RegExp(String(MAX_DAYS)));
  });
  it("bucket keys are continuous and aligned (Monday weeks, month starts)", () => {
    expect(bucketKeys({ from: new Date("2026-06-01T00:00:00Z"), to: new Date("2026-06-04T00:00:00Z") }, "day")).toEqual(["2026-06-01", "2026-06-02", "2026-06-03"]);
    expect(bucketStart(new Date("2026-06-03T15:00:00Z"), "week").toISOString().slice(0, 10)).toBe("2026-06-01"); expect(bucketKeys({ from: new Date("2026-01-15T00:00:00Z"), to: new Date("2026-04-02T00:00:00Z") }, "month")).toEqual(["2026-01-01", "2026-02-01", "2026-03-01", "2026-04-01"]);
    expect(pct(150, 100)).toBe(50); expect(pct(5, 0)).toBeNull();
  });
});

describe("merchant analytics", () => {
  it("computes money KPIs exactly (gross, fees, refunds, net, rates, AOV)", async () => {
    const o = await overview(A, rng()); const k = o.kpis;
    expect(k.gross).toBe(400000); expect(k.fees).toBe(6000); expect(k.refunds).toBe(30000); expect(k.net).toBe(400000 - 6000 - 30000 + 450); expect(k.platformRevenue).toBe(5550); expect(k.count).toBe(3); expect(k.failed).toBe(1); expect(k.aov).toBe(133333);
    expect(k.successRate).toBeCloseTo(75, 5); expect(k.refundRate).toBeCloseTo(100 / 3, 5);
  });
  it("orders, disputes, delivery, settlements and customers", async () => {
    const k = (await overview(A, rng())).kpis; expect(k.orders).toBe(2); expect(k.delivered).toBe(1); expect(k.deliveredPct).toBe(50); expect(k.avgDeliveryDays).toBeCloseTo(2, 5); expect(k.disputeRate).toBe(50);
    expect(k.settlementsRequested).toBe(1); expect(k.settlementsConfirmed).toBe(1); expect(k.avgSettlementHours).toBeCloseTo(10, 5); expect(k.customers).toBe(2); expect(k.newCustomers).toBe(1); expect(k.returningCustomers).toBe(1);
  });
  it("time series is gap-free with zeros, and comparison aligns the previous period", async () => {
    const o = await overview(A, rng({ compare: "previous" })); expect(o.series).toHaveLength(30); const byDay = Object.fromEntries(o.series.map((s) => [s.bucket, s.gross])); expect(byDay["2026-06-03"]).toBe(100000); expect(byDay["2026-06-04"]).toBe(200000); expect(byDay["2026-06-10"]).toBe(100000); expect(byDay["2026-06-20"]).toBe(0);
    expect(o.series.reduce((s, x) => s + x.gross, 0)).toBe(400000); expect(o.prevKpis!.gross).toBe(80000); expect(pct(o.kpis.gross, o.prevKpis!.gross)).toBe(400); expect(o.series.some((s) => s.prevGross !== null)).toBe(true); expect(o.series[18].prevGross).toBe(80000); // 2026-05-20 aligns with index 18
  });
  it("breakdowns: categories, statuses, products, invoice items", async () => {
    const o = await overview(A, rng()); expect(Object.fromEntries(o.byCategory.map((c) => [c.name, c.value]))).toEqual({ physical: 200000, electronics: 200000 }); expect(Object.fromEntries(o.byStatus.map((s) => [s.name, s.value]))).toMatchObject({ succeeded: 2, failed: 1, partially_refunded: 1 });
    expect(o.topProducts[0]).toMatchObject({ name: "Casque Pro", value: 100000, n: 1 }); expect(o.topItems[0]).toMatchObject({ name: "Conseil SEO", value: 50000, n: 2 }); expect(Object.fromEntries(o.delivery.map((d) => [d.name, d.value]))).toEqual({ delivered: 1, shipped: 1 });
  });
  it("is tenant-isolated; platform view aggregates; boundaries are [from, to)", async () => {
    expect((await overview(B, rng())).kpis.gross).toBe(999999); const pl = await overview(null, rng()); expect(pl.kpis.gross).toBe(1399999); expect(pl.platform!.merchantsActive).toBe(2); expect(pl.platform!.merchantsNew).toBe(1); expect(pl.platform!.topMerchants[0].name).toBe("An B");
    const day = parseRange({ from: "2026-06-03", to: "2026-06-03" }, NOW); expect((await overview(A, day)).kpis.gross).toBe(100000); // only that day, end date inclusive
    expect((await overview(A, parseRange({ from: "2026-06-05", to: "2026-06-09" }, NOW))).kpis.gross).toBe(0); expect((await overview(A, parseRange({ from: "2026-06-04", to: "2026-06-04" }, NOW))).kpis.gross).toBe(200000);
  });
});

describe("exports", () => {
  const cols: Col[] = [{ key: "t", label: "Texte", kind: "text" }, { key: "m", label: "Montant", kind: "money" }, { key: "n", label: "N", kind: "int" }];
  it("CSV: BOM, quoting, newline handling, money formatting and formula-injection protection", () => {
    const csv = toCsv(cols, [{ t: '=1+1', m: 12345, n: 3 }, { t: '+cmd|calc', m: 5, n: null }, { t: 'a, "b"\nc', m: 100, n: 0 }, { t: "@SUM(A1)", m: null, n: 1 }, { t: "-2+3", m: 0, n: 1 }, { t: "normal", m: 1, n: 1 }]).toString("utf8");
    expect(csv.charCodeAt(0)).toBe(0xfeff); const lines = csv.split("\r\n"); expect(lines[0]).toBe("﻿Texte,Montant,N"); expect(lines[1]).toBe("'=1+1,123.45,3"); expect(lines[2]).toBe("'+cmd|calc,0.05,"); expect(csv).toContain('"a, ""b""\nc",1.00,0'); expect(csv).toContain("'@SUM(A1),,1"); expect(csv).toContain("'-2+3,0.00,1"); expect(csv).toContain("normal,0.01,1");
  });
  it("XLSX: structurally valid zip (CRC checked), escaped content, numeric money, frozen header", () => {
    const x = toXlsx("Ventes <2026>", [{ key: "t", label: "Texte & co", kind: "text" }, { key: "m", label: "M", kind: "money" }], [{ t: '<script>alert("x")</script>', m: 12345 }, { t: "é\u0007x", m: null }]);
    const z = zipRead(x); expect(Object.keys(z).sort()).toEqual(["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml"]);
    const sheet = z["xl/worksheets/sheet1.xml"].toString(); expect(sheet).not.toContain("<script>"); expect(sheet).toContain("&lt;script&gt;"); expect(sheet).toContain("<v>123.45</v>"); expect(sheet).toContain("Texte &amp; co"); expect(sheet).toContain('state="frozen"'); expect(sheet).not.toContain("\u0007"); expect(z["xl/workbook.xml"].toString()).toContain('name="Ventes &lt;2026&gt;"');
    expect(crc32(Buffer.from("123456789"))).toBe(0xcbf43926); expect(() => zipRead(Buffer.concat([x.subarray(0, 60), Buffer.from("X"), x.subarray(61)]))).toThrow(); expect(buildXlsx("S", ["a"], []).length).toBeGreaterThan(300);
  });
  it("sales export masks customer emails by default; full emails need the PII permission; everything is audited without data", async () => {
    const r = await exportReport(OWNER(), "sales", rng().range, "csv"); const csv = r.data.toString("utf8"); expect(csv).toContain("a***@x.dz"); expect(csv).not.toContain("a@x.dz"); expect(csv).toContain("'=HYPERLINK"); expect(r.rows).toBe(4); expect(r.filename).toBe("sales-2026-06-01_2026-06-30.csv"); expect(csv).not.toContain("z@y.dz"); // other tenant never appears
    const pii = (await exportReport(OWNER(), "sales", rng().range, "csv", { includePii: true })).data.toString("utf8"); expect(pii).toContain("a@x.dz"); await expect(exportReport(ACCT(), "sales", rng().range, "csv", { includePii: true })).rejects.toThrow(/personnelles/);
    const log = JSON.stringify(await q("select meta from audit_logs where action='report.exported'")); expect(log).not.toContain("@x.dz"); expect(log).toContain('"rows":4'); expect(log).toContain('"pii":true');
  });
  it("authorization: roles, audiences, unknown reports and formats", async () => {
    await exportReport(ACCT(), "sales", rng().range, "xlsx"); await expect(exportReport(EMP(), "sales", rng().range, "csv")).rejects.toThrow(/Permission/); await expect(exportReport(OWNER(), "platform_daily", rng().range, "csv")).rejects.toThrow(/non disponible/); await expect(exportReport(FIN, "sales", rng().range, "csv")).rejects.toThrow(/non disponible/);
    await expect(exportReport(ACCT(), "transfers", rng().range, "csv")).resolves.toBeDefined(); await expect(exportReport(OWNER(), "nope", rng().range, "csv")).rejects.toThrow(/inconnu/); await expect(generate("sales", { orgId: A, range: rng().range, includePii: false }, "docx" as never)).rejects.toThrow(/Format/);
    expect((await exportReport(FIN, "platform_daily", rng().range, "csv")).data.toString()).toContain("1399999".length ? "Volume brut" : ""); const m = (await exportReport(FIN, "platform_merchants", rng().range, "csv")).data.toString(); expect(m).toContain("An A"); expect(m).toContain("An B");
    await expect(exportReport({ ...FIN, role: "support_agent" }, "platform_daily", rng().range, "csv")).rejects.toThrow(/Permission/);
  });
  it("search narrows rows; other reports return correct shapes; PDF is valid", async () => {
    expect((await exportReport(OWNER(), "sales", rng().range, "csv", { q: "casque" })).rows).toBe(1); expect((await exportReport(OWNER(), "sales", rng().range, "csv", { q: "100%_\\" })).rows).toBe(0);
    expect((await exportReport(OWNER(), "refunds", rng().range, "csv")).rows).toBe(1); expect((await exportReport(OWNER(), "settlements", rng().range, "csv")).data.toString()).toContain("10"); const inv = (await exportReport(OWNER(), "invoices", rng().range, "csv")).data.toString(); expect(inv).toContain("INV-T-1"); const pr = (await exportReport(OWNER(), "products", rng().range, "csv")).data.toString(); expect(pr).toContain("Casque Pro"); expect(pr).toContain("Conseil SEO");
    const pdf = (await exportReport(OWNER(), "sales", rng().range, "pdf")).data; const s = pdf.toString("latin1"); expect(s.startsWith("%PDF-1.4")).toBe(true); expect(s.trimEnd().endsWith("%%EOF")).toBe(true); expect(s).toContain("Transactions"); expect(s).toContain("Document sandbox");
  });
});

describe("scheduled reports", () => {
  it("computes next runs and period ranges", () => {
    expect(nextRun("weekly", new Date("2026-06-30T12:00:00Z")).toISOString()).toBe("2026-07-06T06:00:00.000Z"); expect(nextRun("weekly", new Date("2026-06-29T12:00:00Z")).toISOString()).toBe("2026-07-06T06:00:00.000Z"); expect(nextRun("monthly", new Date("2026-06-30T12:00:00Z")).toISOString()).toBe("2026-07-01T06:00:00.000Z"); expect(nextRun("monthly", new Date("2026-12-15T00:00:00Z")).toISOString()).toBe("2027-01-01T06:00:00.000Z");
    const m = periodRange("last_month", new Date("2026-07-03T10:00:00Z")); expect(m.from.toISOString()).toBe("2026-06-01T00:00:00.000Z"); expect(m.to.toISOString()).toBe("2026-07-01T00:00:00.000Z"); expect(periodRange("last_7d", new Date("2026-07-03T10:00:00Z")).from.toISOString()).toBe("2026-06-26T00:00:00.000Z"); expect(periodRange("last_month", new Date("2026-01-10T00:00:00Z")).from.toISOString()).toBe("2025-12-01T00:00:00.000Z");
  });
  it("validates, enforces permissions, runs once per due time, stores encrypted files and notifies without attaching data", async () => {
    await expect(createSchedule(A, EMP(), { name: "Ventes hebdo", key: "sales", period: "last_7d", frequency: "weekly", format: "csv" })).rejects.toThrow(/Permission/); await expect(createSchedule(A, OWNER(), { name: "x", key: "sales", period: "last_7d", frequency: "weekly", format: "csv" })).rejects.toThrow(/Nom/); await expect(createSchedule(A, OWNER(), { name: "Staff only", key: "platform_daily", period: "last_7d", frequency: "weekly", format: "csv" })).rejects.toThrow(/non programmable/); await expect(createSchedule(A, ACCT(), { name: "Compta mensuelle", key: "sales", period: "last_month", frequency: "monthly", format: "csv" })).rejects.toThrow(/Permission/);
    const id = await createSchedule(A, OWNER(), { name: "Ventes juin", key: "sales", period: "last_month", frequency: "monthly", format: "csv" }); await q("update scheduled_reports set next_run_at=$2 where id=$1", [id, "2026-07-01T06:00:00Z"]);
    const now = new Date("2026-07-01T07:00:00Z"); expect(await runSchedules(now)).toBe(1); expect(await runSchedules(now)).toBe(0); // idempotent
    const run = (await q<{ id: string; rows: number; storage_key: string; period_from: string }>("select id,rows,storage_key,period_from from report_runs where schedule_id=$1", [id]))[0]; expect(run.rows).toBe(4); expect(new Date(run.period_from).toISOString().slice(0, 10)).toBe("2026-06-01");
    expect((await getObject(run.storage_key)).toString("utf8")).not.toContain("Transactions"); expect((await getObject(run.storage_key)).toString("latin1")).not.toContain("Casque"); // encrypted at rest
    const next = (await q<{ next_run_at: string }>("select next_run_at from scheduled_reports where id=$1", [id]))[0].next_run_at; expect(new Date(next).toISOString()).toBe("2026-08-01T06:00:00.000Z");
    const dl = await readRun({ kind: "merchant", orgId: A, role: "owner", id: owner }, run.id); expect(dl!.data.toString("utf8")).toContain("a***@x.dz"); expect(dl!.data.toString("utf8")).not.toContain("a@x.dz"); // scheduled files never include PII
    expect(await readRun({ kind: "merchant", orgId: B, role: "owner", id: "00000000-0000-0000-0000-0000000000f9" }, run.id)).toBeNull(); expect(await readRun({ kind: "merchant", orgId: A, role: "customer_support", id: "00000000-0000-0000-0000-0000000000f9" }, run.id)).toBeNull(); expect(await readRun({ kind: "staff", role: "support_agent", id: "00000000-0000-0000-0000-0000000000f9" }, run.id)).toBeNull(); expect(await readRun({ kind: "staff", role: "finance_admin", id: "00000000-0000-0000-0000-0000000000f9" }, run.id)).not.toBeNull();
    const mail = (await q<{ html: string }>("select html from email_messages where template='report_ready'")); expect(mail.length).toBeGreaterThan(0); expect(mail[0].html).not.toContain("a***@x.dz"); expect((await q("select 1 from notifications where title like 'Rapport prêt%'")).length).toBeGreaterThan(0);
    await deleteSchedule(A, OWNER(), id); await expect(deleteSchedule(B, { id: "00000000-0000-0000-0000-0000000000f9", role: "owner" }, id)).rejects.toThrow(); expect(await runSchedules(new Date("2026-09-01T00:00:00Z"))).toBe(0);
  });
  it("limits active schedules and exposes only merchant reports to merchants", async () => {
    const o = (await q<{ id: string }>("insert into organizations(name) values('Lim') returning id"))[0].id; const u = await user(o, "o@lim.dz", "owner", "merchant");
    for (let i = 0; i < 10; i++) await createSchedule(o, { id: u, role: "owner" }, { name: `Rapport ${i}`, key: "refunds", period: "last_7d", frequency: "weekly", format: "xlsx" }); await expect(createSchedule(o, { id: u, role: "owner" }, { name: "Onzième", key: "refunds", period: "last_7d", frequency: "weekly", format: "xlsx" })).rejects.toThrow(/Maximum/);
    expect(Object.values(REPORTS).filter((r) => r.audience === "merchant").length).toBeGreaterThanOrEqual(6); expect(num(1)).toBe(1);
  });
});
