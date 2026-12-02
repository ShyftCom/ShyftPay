import { traced } from "./telemetry";
import { q, num } from "./db";
import { verifyAuditChain, audit } from "./audit";
import { notifyStaff } from "./notify";
/** Daily integrity check + queue metrics. Read-only; alerts staff (audit:read holders) once per day per failing check, even with several replicas (dedupe key). */
export async function integrityReport() {
  const chain = await verifyAuditChain();
  const lines = (await q<{ d: string; c: string }>("select coalesce(sum(debit),0) d, coalesce(sum(credit),0) c from journal_lines"))[0];
  const unbalanced = num((await q<{ n: string }>("select count(*) n from (select entry_id from journal_lines group by 1 having sum(debit)<>sum(credit)) x"))[0].n);
  const mailQueued = num((await q<{ n: string }>("select count(*) n from email_messages where status in ('queued','retry')"))[0].n);
  const mailLagS = num((await q<{ s: string }>("select coalesce(extract(epoch from now()-min(next_attempt_at)),0)::int s from email_messages where status in ('queued','retry') and next_attempt_at<now()"))[0].s);
  const hooksPending = num((await q<{ n: string }>("select count(*) n from webhook_deliveries where status in ('pending','retry')"))[0].n);
  const hooksDead = num((await q<{ n: string }>("select count(*) n from webhook_deliveries where status='dead'"))[0].n);
  const { workflowStats } = await import("./workflow"); const wf = await workflowStats();
  return { workflows: wf, auditChainOk: chain.ok, auditChecked: chain.checked, ledgerBalanced: lines.d === lines.c, unbalancedEntries: unbalanced, mailQueued, mailLagSeconds: mailLagS, webhooksPending: hooksPending, webhooksDead: hooksDead, problems: [!chain.ok && "audit chain broken", (lines.d !== lines.c || unbalanced > 0) && "ledger unbalanced"].filter(Boolean) as string[] };
}
async function _runIntegrityJob(now = new Date()) {
  const r = await integrityReport();
  if (r.problems.length) {
    await audit({ action: "integrity.failed", resource: "system", meta: { problems: r.problems } });
    await notifyStaff("audit:read", { category: "security", template: "staff_alert", data: { title: "Integrity check failed", body: r.problems.join(", ") }, dedupeKey: `integrity:${now.toISOString().slice(0, 10)}`, inApp: { title: "Integrity check failed", body: r.problems.join(", ") }, url: "/admin/audit" });
  }
  return r;
}
export function startIntegrityLoop() {
  const g = globalThis as unknown as { __intTimer?: NodeJS.Timeout }; if (g.__intTimer) return;
  g.__intTimer = setInterval(() => { runIntegrityJob().catch(() => undefined); }, 24 * 3_600_000); g.__intTimer.unref?.();
}
export const runIntegrityJob = traced("job.integrity", _runIntegrityJob);
