import { randomUUID } from "node:crypto";
import { q, withTx, type Tx } from "./db";
import { audit } from "./audit";
import { redact } from "./log";
import { withSpan } from "./telemetry";
import { context } from "@opentelemetry/api";
import { suppressTracing } from "@opentelemetry/core";

/**
 * Durable workflows on PostgreSQL (no extra infrastructure).
 * - A run is a row: current step, accumulated JSON state, timers (`next_run_at`), signals, retry counters. Every step transition is ONE atomic update, so a crash/restart resumes exactly at the checkpoint.
 * - Execution is AT-LEAST-ONCE: a step may run again after a crash or timeout, so steps must be idempotent (use `ctx.idem` as the idempotency key for side effects).
 * - Several workers/replicas are safe: runs are claimed with `FOR UPDATE SKIP LOCKED` + a lease; a stale worker whose lease was taken over cannot overwrite the checkpoint (compare-and-set on lease owner).
 * - Workflow state/input must NEVER contain personal data or secrets: store ids and timestamps only (they are shown in the admin UI and exported in traces/metrics).
 */
export type RunStatus = "pending" | "running" | "waiting" | "succeeded" | "failed" | "cancelled";
export type StepResult = void | { state?: Record<string, unknown>; next?: string | "end"; sleepSec?: number; waitSignal?: { name: string; timeoutSec: number }; repeat?: { afterSec: number } };
export type Ctx = { run: { id: string; type: string; key: string; orgId: string | null; input: Record<string, unknown>; state: Record<string, unknown>; attempt: number }; idem: string; signal: { name: string; payload: unknown } | null; timedOut: boolean };
/** `quiet`: do not record a history event or trace span for each successful step (high-frequency recurring jobs). `leaseSec`: how long a worker may hold the run (long-running steps). */
export type StepDef = { name: string; run: (ctx: Ctx) => Promise<StepResult>; retry?: { max: number; backoffSec: number[] }; timeoutMs?: number; quiet?: boolean; leaseSec?: number };
export type WorkflowDef = { type: string; steps: StepDef[]; onFail?: (run: Ctx["run"], error: string) => Promise<void> };
export class FatalWorkflowError extends Error {}

const DEFAULT_RETRY = { max: 5, backoffSec: [10, 60, 300, 1800, 7200] };
const LEASE_SEC = 60, STEP_TIMEOUT_MS = 30_000;
const registry = new Map<string, WorkflowDef>();
export const registerWorkflow = (d: WorkflowDef) => { if (!d.steps.length) throw new Error("workflow needs steps"); registry.set(d.type, d); };
async function defOf(type: string) { if (!registry.size || !registry.has(type)) { try { (await import("./workflow-defs")).registerAll(); } catch { /* defs unavailable */ } } return registry.get(type) ?? null; }
const workerId = () => `${process.pid}:${randomUUID().slice(0, 8)}`;
const ME = workerId();
const clean = (e: unknown) => redact(`${e instanceof Error ? e.constructor.name : "Error"}: ${e instanceof Error ? e.message : String(e)}`).slice(0, 300);
const ev = (runId: string, kind: string, step: string | null, detail: Record<string, unknown> = {}, tx?: Tx) => q("insert into workflow_events(run_id,kind,step,detail) values($1,$2,$3,$4)", [runId, kind, step, JSON.stringify(detail)], tx);

/** Idempotent: the same (type, key) never creates a second run. Pass `tx` to start the workflow atomically with the business change that needs it. */
export async function startWorkflow(type: string, key: string, input: Record<string, unknown> = {}, o: { runAt?: Date; orgId?: string; tx?: Tx; firstStep?: string } = {}) {
  const first = o.firstStep ?? (await defOf(type))?.steps[0].name ?? "start";
  const r = await q<{ id: string }>("insert into workflow_runs(type,key,org_id,step,input,next_run_at) values($1,$2,$3,$4,$5,coalesce($6::timestamptz, now())) on conflict (type,key) do nothing returning id", [type, key, o.orgId ?? null, first, JSON.stringify(input), o.runAt?.toISOString() ?? null], o.tx);
  if (r[0]) { await ev(r[0].id, "started", first, {}, o.tx); return { id: r[0].id, created: true }; }
  return { id: (await q<{ id: string }>("select id from workflow_runs where type=$1 and key=$2", [type, key], o.tx))[0].id, created: false };
}
/** Delivers a signal to a run (buffered if the run is not waiting yet). A waiting run becomes due immediately. */
export async function signalWorkflow(runId: string, name: string, payload: unknown = null) {
  const r = await q<{ id: string }>("update workflow_runs set signals=signals || $2::jsonb, next_run_at=case when status='waiting' and waiting_for=$3 then now() else next_run_at end, updated_at=now() where id=$1 and status in ('pending','waiting','running') returning id", [runId, JSON.stringify([{ name, payload, at: new Date().toISOString() }]), name]);
  if (r[0]) await ev(runId, "signal", null, { name }); return !!r[0];
}
export async function cancelWorkflow(runId: string, reason: string, actor?: { id: string; role: string }) {
  const r = await q<{ step: string }>("update workflow_runs set status='cancelled', finished_at=now(), lease_owner=null, lease_until=null, updated_at=now() where id=$1 and status in ('pending','waiting','running') returning step", [runId]);
  if (r[0]) { await ev(runId, "cancelled", r[0].step, { reason: redact(reason).slice(0, 200) }); if (actor) await audit({ actorId: actor.id, role: actor.role, action: "workflow.cancelled", resource: "workflow_run", resourceId: runId }); }
  return !!r[0];
}
/** Operator retry of a dead-lettered run: resumes at the step that failed with a fresh attempt budget. */
export async function retryWorkflow(runId: string, actor: { id: string; role: string }) {
  const r = await q<{ step: string }>("update workflow_runs set status='pending', attempt=0, next_run_at=now(), last_error=null, finished_at=null, updated_at=now() where id=$1 and status='failed' returning step", [runId]);
  if (r[0]) { await ev(runId, "retried", r[0].step, { by: actor.id }); await audit({ actorId: actor.id, role: actor.role, action: "workflow.retried", resource: "workflow_run", resourceId: runId }); }
  return !!r[0];
}

type Row = { id: string; type: string; key: string; org_id: string | null; step: string; input: Record<string, unknown>; state: Record<string, unknown>; attempt: number; waiting_for: string | null; signals: { name: string; payload: unknown; at: string }[]; status: string; next_run_at: string };
/** Claims due runs (and runs whose worker died: expired lease), then executes one step of each. Returns how many steps were executed. */
async function claim(limit: number) {
  return q<Row & { reclaimed: boolean }>(
    `with due as (select id, (status='running') reclaimed from workflow_runs where ((status in ('pending','waiting') and next_run_at<=now()) or (status='running' and lease_until<now())) order by next_run_at limit $2 for update skip locked)
     update workflow_runs r set status='running', lease_owner=$1, lease_until=now() + ($3 || ' seconds')::interval, attempt=r.attempt + (case when due.reclaimed then 1 else 0 end), updated_at=now() from due where r.id=due.id returning r.*, due.reclaimed`, [ME, limit, String(LEASE_SEC)]);
}
/** Claims due runs (and runs whose worker died: expired lease), executes one step of each and waits for all of them. Used by tests and one-off draining; the background loop uses the non-blocking pump below. */
export async function runDue(limit = 10, concurrency = 3): Promise<number> {
  const claimed = await claim(limit); let n = 0; const queue = [...claimed];
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, async () => { for (let r = queue.shift(); r; r = queue.shift()) { n += await execute(r); } }));
  return n;
}
async function execute(run: Row & { reclaimed: boolean }): Promise<number> {
  const def = await defOf(run.type); const idx = def ? def.steps.findIndex((s) => s.name === run.step) : -1;
  if (run.reclaimed) await ev(run.id, "lease_expired", run.step, { attempt: run.attempt });
  if (!def || idx < 0) { await fail(run, def, `unknown workflow/step ${run.type}/${run.step}`); return 0; }
  const step = def.steps[idx], retry = step.retry ?? DEFAULT_RETRY;
  if (run.reclaimed && run.attempt >= retry.max) { await fail(run, def, "worker crashed repeatedly during this step"); return 1; }
  const sigIdx = run.waiting_for ? run.signals.findIndex((s) => s.name === run.waiting_for) : -1, sig = sigIdx >= 0 ? run.signals[sigIdx] : null;
  const ctx: Ctx = { run: { id: run.id, type: run.type, key: run.key, orgId: run.org_id, input: run.input, state: run.state, attempt: run.attempt }, idem: `${run.id}:${step.name}`, signal: sig ? { name: sig.name, payload: sig.payload } : null, timedOut: !!run.waiting_for && !sig };
  if (step.leaseSec && step.leaseSec > LEASE_SEC) await q("update workflow_runs set lease_until=now() + ($3 || ' seconds')::interval where id=$1 and lease_owner=$2 and status='running'", [run.id, ME, String(step.leaseSec)]);
  let res: StepResult;
  try {
    const exec = () => Promise.race([step.run(ctx), new Promise<never>((_, rej) => setTimeout(() => rej(new Error("step timeout")), step.timeoutMs ?? STEP_TIMEOUT_MS).unref?.())]);
    res = step.quiet && process.env.OTEL_TRACE_BACKGROUND !== "1" ? await context.with(suppressTracing(context.active()), exec) : await withSpan(`workflow.step ${run.type}.${step.name}`, { "workflow.type": run.type, "workflow.step": step.name, "workflow.attempt": run.attempt }, exec);
  } catch (e) {
    const fatal = e instanceof FatalWorkflowError, attempt = run.attempt + 1, err = clean(e);
    if (fatal || attempt >= retry.max) { await fail(run, def, err); return 1; }
    const delay = retry.backoffSec[Math.min(attempt - 1, retry.backoffSec.length - 1)] ?? 60;
    const u = await q("update workflow_runs set status='pending', attempt=$3, next_run_at=now() + ($4 || ' seconds')::interval, last_error=$5, lease_owner=null, lease_until=null, updated_at=now() where id=$1 and lease_owner=$2 and status='running' returning id", [run.id, ME, attempt, String(delay), err]);
    if (u.length) await ev(run.id, "step_retry", step.name, { attempt, in_sec: delay, error: err }); else await ev(run.id, "lost_lease", step.name);
    return 1;
  }
  const r = res ?? {}; const state = { ...run.state, ...(r.state ?? {}) };
  const nextName = r.repeat ? step.name : r.next === "end" ? null : r.next ?? def.steps[idx + 1]?.name ?? null;
  if (nextName !== null && !def.steps.some((s) => s.name === nextName)) { await fail(run, def, `step ${step.name} returned unknown next step`); return 1; }
  const remaining = sig ? run.signals.filter((_, i) => i !== sigIdx) : run.signals;
  if (nextName === null) {
    const u = await q("update workflow_runs set status='succeeded', state=$3, signals=$4, finished_at=now(), waiting_for=null, last_error=null, lease_owner=null, lease_until=null, updated_at=now() where id=$1 and lease_owner=$2 and status='running' returning id", [run.id, ME, JSON.stringify(state), JSON.stringify(remaining)]);
    await ev(run.id, u.length ? "succeeded" : "lost_lease", step.name); return 1;
  }
  const wait = r.waitSignal ?? null, delaySec = wait ? wait.timeoutSec : r.repeat ? r.repeat.afterSec : Math.max(0, r.sleepSec ?? 0);
  const buffered = wait ? remaining.some((s) => s.name === wait.name) : false; // a signal that arrived early is consumed by the next step immediately
  const u = await q("update workflow_runs set status=$3, step=$4, state=$5, signals=$6, attempt=0, waiting_for=$7, next_run_at=now() + ($8 || ' seconds')::interval, last_error=null, lease_owner=null, lease_until=null, updated_at=now() where id=$1 and lease_owner=$2 and status='running' returning id",
    [run.id, ME, wait && !buffered ? "waiting" : "pending", nextName, JSON.stringify(state), JSON.stringify(remaining), wait?.name ?? null, String(buffered ? 0 : delaySec)]);
  if (!u.length) await ev(run.id, "lost_lease", step.name); else if (!step.quiet || wait) await ev(run.id, wait ? "waiting" : "step_ok", step.name, { next: nextName, in_sec: delaySec }); return 1;
}
async function fail(run: Row, def: WorkflowDef | null, error: string) {
  const u = await q("update workflow_runs set status='failed', last_error=$3, finished_at=now(), lease_owner=null, lease_until=null, updated_at=now() where id=$1 and lease_owner=$2 and status='running' returning id", [run.id, ME, error]);
  if (!u.length) return; await ev(run.id, "failed", run.step, { error });
  try { await def?.onFail?.({ id: run.id, type: run.type, key: run.key, orgId: run.org_id, input: run.input, state: run.state, attempt: run.attempt }, error); } catch { /* alerting must not mask the failure */ }
  try { const { notifyStaff } = await import("./notify"); await notifyStaff("workflows:manage", { category: "security", template: "staff_alert", data: { title: "Workflow en échec", body: `${run.type} (${run.key.slice(0, 8)}) — ${error.slice(0, 120)}` }, dedupeKey: `wf-fail:${run.id}`, url: `/admin/workflows/${run.id}`, inApp: { title: "Workflow en échec", body: run.type } }); } catch { /* ignore */ }
}
/** Operator resume of a deliberately cancelled recurring job (never for business workflows). */
export async function resumeJob(runId: string, actor: { id: string; role: string }) {
  const r = await q<{ step: string }>("update workflow_runs set status='pending', attempt=0, next_run_at=now(), last_error=null, finished_at=null, updated_at=now() where id=$1 and status='cancelled' and type like 'job\\_%' returning step", [runId]);
  if (r[0]) { await ev(runId, "resumed", r[0].step, { by: actor.id }); await audit({ actorId: actor.id, role: actor.role, action: "workflow.resumed", resource: "workflow_run", resourceId: runId }); }
  return !!r[0];
}
export async function workflowStats() {
  const rows = await q<{ status: string; n: string }>("select status, count(*) n from workflow_runs group by status");
  const lag = Number((await q<{ s: string }>("select coalesce(extract(epoch from now()-min(next_run_at)),0)::int s from workflow_runs where status in ('pending','waiting') and next_run_at<now()"))[0].s);
  const inactiveJobs = Number((await q<{ n: string }>("select count(*) n from workflow_runs where type like 'job\\_%' and status not in ('pending','waiting','running')"))[0].n);
  return { byStatus: Object.fromEntries(rows.map((r) => [r.status, Number(r.n)])) as Record<string, number>, overdueSeconds: lag, inactiveJobs };
}
/** Non-blocking pump: every poll it claims only as many runs as there are free slots and does NOT wait for them, so one slow job (e.g. a webhook tick) can never starve the others. */
export function startWorkflowLoop() {
  const g = globalThis as unknown as { __wfTimer?: NodeJS.Timeout }; if (g.__wfTimer || process.env.PG_PATH) return;
  const MAX = Math.max(1, Number(process.env.WORKFLOW_CONCURRENCY ?? 8)); let inflight = 0, pumping = false;
  g.__wfTimer = setInterval(async () => {
    if (pumping || inflight >= MAX) return; pumping = true;
    try { for (const r of await claim(MAX - inflight)) { inflight++; execute(r).catch(() => undefined).finally(() => { inflight--; }); } } catch { /* next poll */ } finally { pumping = false; }
  }, Math.max(250, Number(process.env.WORKFLOW_POLL_MS ?? 1000))); g.__wfTimer.unref?.();
}
export { withTx };
