import { startWorkflow, registerWorkflow, type WorkflowDef } from "./workflow";
import { q } from "./db";

/**
 * Recurring background jobs run as DURABLE workflows: one singleton run per job (`type job_<name>`, key `singleton`) whose single `tick` step does the work and then re-schedules itself (`repeat`).
 * Gains over per-process timers: exactly one replica runs a given tick at a time (no per-process `busy` flags), the schedule survives restarts/deploys (next_run_at is persisted), failures back off instead of spinning, five consecutive failures alert staff, and every job is visible/pausable in /admin/workflows.
 * Work items (webhook deliveries, emails, transfers...) keep their own row leases, so a tick is safe to repeat. Tick functions must be idempotent.
 */
export type JobSpec = { name: string; everySec: number; firstDelaySec?: number; leaseSec: number; timeoutMs: number; run: () => Promise<unknown> };
export const JOBS: JobSpec[] = [
  { name: "webhooks", everySec: 2, leaseSec: 120, timeoutMs: 100_000, run: async () => (await import("./webhooks")).dispatchDue(25) },
  { name: "mail", everySec: 3, leaseSec: 120, timeoutMs: 100_000, run: async () => { await (await import("./mail")).processQueue(); await (await import("./notify")).runNotificationJobs(); await (await import("./support")).runSupportJobs(); await (await import("./reports")).runSchedules(); } },
  { name: "billing", everySec: 60, leaseSec: 300, timeoutMs: 250_000, run: async () => (await import("./billing")).runBilling() },
  { name: "banking", everySec: 5, leaseSec: 120, timeoutMs: 100_000, run: async () => (await import("./transfers")).runTransferJobs() },
  { name: "prestashop", everySec: 300, firstDelaySec: 60, leaseSec: 300, timeoutMs: 250_000, run: async () => (await import("./prestashop")).syncPrestaShop() },
  { name: "magento", everySec: 300, firstDelaySec: 90, leaseSec: 300, timeoutMs: 250_000, run: async () => (await import("./magento")).syncMagento() },
  { name: "integrity", everySec: 24 * 3600, firstDelaySec: 3600, leaseSec: 600, timeoutMs: 500_000, run: async () => (await import("./integrity")).runIntegrityJob() },
  { name: "housekeeping", everySec: 3600, firstDelaySec: 600, leaseSec: 120, timeoutMs: 100_000, run: async () => { await (await import("./ratelimit")).purgeRateLimits(); await (await import("./webauthn")).purgeChallenges(); await (await import("./risk")).purgeCheckoutAttempts(); } },
];
const MAX_BACKOFF_SEC = 300, ALERT_AFTER = 5;
const runners = new Map<string, () => Promise<unknown>>(); /** test hook */ export const __overrideJob = (name: string, fn: (() => Promise<unknown>) | null) => { if (fn) runners.set(name, fn); else runners.delete(name); };

export function jobDef(j: JobSpec): WorkflowDef {
  return { type: `job_${j.name}`, steps: [{ name: "tick", quiet: true, leaseSec: j.leaseSec, timeoutMs: j.timeoutMs, retry: { max: 1_000_000, backoffSec: [j.everySec] }, run: async (ctx) => {
    const failures = Number(ctx.run.state.failures ?? 0);
    try { await (runners.get(j.name) ?? j.run)(); return { state: { failures: 0, lastOkAt: new Date().toISOString() }, repeat: { afterSec: j.everySec } }; }
    catch (e) {
      const n = failures + 1, delay = Math.min(MAX_BACKOFF_SEC, j.everySec * 2 ** Math.min(n, 10));
      if (n === ALERT_AFTER) { try { const { notifyStaff } = await import("./notify"); await notifyStaff("workflows:manage", { category: "security", template: "staff_alert", data: { title: "Tâche de fond en échec", body: `${j.name} : ${ALERT_AFTER} échecs consécutifs (${e instanceof Error ? e.constructor.name : "Error"})` }, dedupeKey: `job-fail:${j.name}:${new Date().toISOString().slice(0, 13)}`, url: "/admin/workflows", inApp: { title: "Tâche de fond en échec", body: j.name } }); } catch { /* alerting must not break the job */ } }
      return { state: { failures: n, lastError: e instanceof Error ? e.constructor.name : "Error" }, repeat: { afterSec: delay } };
    }
  } }] };
}
export const registerJobs = () => { for (const j of JOBS) registerWorkflow(jobDef(j)); };
/** Idempotent: creates the singleton run for each job if missing (cancelled runs stay paused until an operator resumes them). */
export async function ensureRecurringJobs() {
  for (const j of JOBS) await startWorkflow(`job_${j.name}`, "singleton", {}, { runAt: new Date(Date.now() + (j.firstDelaySec ?? 0) * 1000), firstStep: "tick" });
}
void q;
