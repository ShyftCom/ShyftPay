import { describe, it, expect, vi } from "vitest";
const chain = { ok: true }; vi.mock("@/lib/audit", async (orig) => ({ ...(await orig<typeof import("@/lib/audit")>()), verifyAuditChain: async () => ({ ok: chain.ok, checked: 5, firstBroken: null }) }));
import { q } from "@/lib/db";
import { integrityReport, runIntegrityJob } from "@/lib/integrity";
import { GET } from "@/app/api/metrics/route";
describe("integrity + metrics", () => {
  it("reports a healthy empty system", async () => { const r = await integrityReport(); expect(r.problems).toEqual([]); expect(r.ledgerBalanced && r.auditChainOk).toBe(true); });
  it("alerts staff once per day when the audit chain is broken", async () => {
    await q("insert into users(email,name,password_hash,kind,role) values('aud@s.dz','A','x','staff','auditor')");
    chain.ok = false;
    const r = await runIntegrityJob(new Date("2026-01-01T10:00:00Z")); expect(r.problems).toContain("audit chain broken");
    await runIntegrityJob(new Date("2026-01-01T20:00:00Z")); expect((await q("select 1 from email_messages where to_email='aud@s.dz'")).length).toBe(1);
    await runIntegrityJob(new Date("2026-01-02T10:00:00Z")); expect((await q("select 1 from email_messages where to_email='aud@s.dz'")).length).toBe(2);
  });
  it("metrics are 404 without a token, 401 on a bad one, and expose gauges with the right one", async () => {
    delete process.env.METRICS_TOKEN; expect((await GET(new Request("http://x/api/metrics"))).status).toBe(404);
    process.env.METRICS_TOKEN = "tok-123"; expect((await GET(new Request("http://x/api/metrics", { headers: { authorization: "Bearer nope" } }))).status).toBe(401);
    const ok = await GET(new Request("http://x/api/metrics", { headers: { authorization: "Bearer tok-123" } })); expect(ok.status).toBe(200);
    const t = await ok.text(); expect(t).toContain("shyftpay_ledger_balanced 1"); expect(t).toContain("shyftpay_audit_chain_ok 0"); delete process.env.METRICS_TOKEN;
  });
});
