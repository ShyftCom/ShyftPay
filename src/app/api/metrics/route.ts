import { timingSafeEqual } from "node:crypto";
import { integrityReport } from "@/lib/integrity";
export const dynamic = "force-dynamic";
/** Prometheus text format. Disabled (404) unless METRICS_TOKEN is set; requires `Authorization: Bearer <token>`. Exposes counts only, never data. */
export async function GET(req: Request) {
  const tok = process.env.METRICS_TOKEN; if (!tok) return new Response("not found", { status: 404 });
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer /, ""), a = Buffer.from(got), b = Buffer.from(tok);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return new Response("unauthorized", { status: 401, headers: { "www-authenticate": "Bearer" } });
  const r = await integrityReport();
  const m: [string, string, number][] = [["shyftpay_audit_chain_ok", "1 if the audit hash chain verifies", +r.auditChainOk], ["shyftpay_audit_rows_checked", "Audit rows verified", r.auditChecked], ["shyftpay_ledger_balanced", "1 if total debits equal total credits", +r.ledgerBalanced], ["shyftpay_ledger_unbalanced_entries", "Journal entries that do not balance", r.unbalancedEntries], ["shyftpay_email_queue", "Emails queued or retrying", r.mailQueued], ["shyftpay_email_queue_lag_seconds", "Age of the oldest due email", r.mailLagSeconds], ["shyftpay_webhook_pending", "Webhook deliveries pending or retrying", r.webhooksPending], ["shyftpay_webhook_dead", "Dead-lettered webhook deliveries", r.webhooksDead], ["shyftpay_workflow_failed", "Dead-lettered workflow runs awaiting operator action", r.workflows.byStatus.failed ?? 0], ["shyftpay_workflow_pending", "Workflow runs pending or waiting", (r.workflows.byStatus.pending ?? 0) + (r.workflows.byStatus.waiting ?? 0)], ["shyftpay_workflow_running", "Workflow runs currently leased by a worker", r.workflows.byStatus.running ?? 0], ["shyftpay_recurring_jobs_inactive", "Recurring background jobs that are paused, failed or finished (should be 0)", r.workflows.inactiveJobs], ["shyftpay_workflow_overdue_seconds", "Age of the oldest due workflow run (0 = on time)", r.workflows.overdueSeconds]];
  return new Response(m.map(([n, h, v]) => `# HELP ${n} ${h}\n# TYPE ${n} gauge\n${n} ${v}`).join("\n") + "\n", { headers: { "content-type": "text/plain; version=0.0.4", "cache-control": "no-store" } });
}
