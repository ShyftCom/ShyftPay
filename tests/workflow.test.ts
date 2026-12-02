import { describe, it, expect, beforeAll } from "vitest";
import { q } from "@/lib/db";
import { registerWorkflow, startWorkflow, runDue, signalWorkflow, cancelWorkflow, retryWorkflow, FatalWorkflowError } from "@/lib/workflow";
import { createPayment } from "@/lib/payments";
import { expirePayment } from "@/lib/payments";

const calls: Record<string, number> = {}; const hit = (k: string) => (calls[k] = (calls[k] ?? 0) + 1);
const due = (id: string) => q("update workflow_runs set next_run_at=now()-interval '1 second' where id=$1", [id]);
const row = async (id: string) => (await q<{ status: string; step: string; attempt: number; state: Record<string, unknown>; last_error: string | null }>("select status,step,attempt,state,last_error from workflow_runs where id=$1", [id]))[0];
const actor = { id: "00000000-0000-0000-0000-000000000001", role: "super_admin" };
beforeAll(async () => {
  await q("insert into users(id,email,name,password_hash,kind,role) values($1,'wf@x.dz','W','x','staff','super_admin') on conflict do nothing", [actor.id]);
  registerWorkflow({ type: "t_flow", steps: [{ name: "a", run: async () => { hit("a"); return { state: { a: 1 } }; } }, { name: "b", run: async () => { hit("b"); return { state: { b: 2 }, sleepSec: 3600 }; } }, { name: "c", run: async (c) => { hit("c"); return { state: { sawA: c.run.state.a }, next: "end" }; } }] });
  registerWorkflow({ type: "t_retry", steps: [{ name: "x", retry: { max: 3, backoffSec: [0, 0] }, run: async (c) => { hit("retry"); if (c.run.attempt < 2) throw new Error("boom jean@x.dz"); return { next: "end" }; } }] });
  registerWorkflow({ type: "t_fail", steps: [{ name: "x", retry: { max: 2, backoffSec: [0] }, run: async () => { throw new Error("always"); } }] });
  registerWorkflow({ type: "t_fatal", steps: [{ name: "x", run: async () => { throw new FatalWorkflowError("no retry"); } }] });
  registerWorkflow({ type: "t_wait", steps: [{ name: "ask", run: async () => ({ waitSignal: { name: "ok", timeoutSec: 3600 } }) }, { name: "got", run: async (c) => ({ state: { signal: c.signal?.name ?? null, timedOut: c.timedOut }, next: "end" }) }] });
  registerWorkflow({ type: "t_slow", steps: [{ name: "x", run: async () => { hit("slow"); await new Promise((r) => setTimeout(r, 150)); return { next: "end" }; } }] });
});

describe("engine", () => {
  it("is idempotent per (type,key), checkpoints state across steps and honours timers", async () => {
    const a = await startWorkflow("t_flow", "k1"), b = await startWorkflow("t_flow", "k1"); expect(a.created).toBe(true); expect(b).toEqual({ id: a.id, created: false });
    await runDue(); expect((await row(a.id)).step).toBe("b"); await runDue(); expect((await row(a.id)).step).toBe("c"); const before = calls.c ?? 0; await runDue(); expect(calls.c ?? 0).toBe(before); // timer: not due yet
    await due(a.id); await runDue(); const r = await row(a.id); expect(r.status).toBe("succeeded"); expect(r.state).toMatchObject({ a: 1, b: 2, sawA: 1 });
  });
  it("retries with backoff, scrubs errors, dead-letters after max attempts, and operators can retry; fatal errors skip retries", async () => {
    const r = await startWorkflow("t_retry", "k2"); await runDue(); let s = await row(r.id); expect(s.status).toBe("pending"); expect(s.last_error).not.toContain("jean@x.dz"); await runDue(); await runDue(); expect((await row(r.id)).status).toBe("succeeded");
    const f = await startWorkflow("t_fail", "k3"); await runDue(); await runDue(); s = await row(f.id); expect(s.status).toBe("failed"); expect(await retryWorkflow(f.id, actor)).toBe(true); expect((await row(f.id)).status).toBe("pending");
    const x = await startWorkflow("t_fatal", "k4"); await runDue(); expect((await row(x.id)).status).toBe("failed"); expect((await row(x.id)).attempt).toBe(0);
  });
  it("signals resume a waiting run; timeouts resume with timedOut; cancel stops it", async () => {
    const w = await startWorkflow("t_wait", "k5"); await runDue(); expect((await row(w.id)).status).toBe("waiting"); expect(await signalWorkflow(w.id, "ok", { v: 1 })).toBe(true); await runDue(); expect((await row(w.id)).state).toMatchObject({ signal: "ok", timedOut: false });
    const t = await startWorkflow("t_wait", "k6"); await runDue(); await due(t.id); await runDue(); expect((await row(t.id)).state).toMatchObject({ signal: null, timedOut: true });
    const c = await startWorkflow("t_wait", "k7"); expect(await cancelWorkflow(c.id, "test")).toBe(true); await runDue(); expect((await row(c.id)).status).toBe("cancelled"); expect(await cancelWorkflow(c.id, "again")).toBe(false);
  });
  it("two concurrent workers execute a run exactly once; a crashed worker's expired lease is reclaimed", async () => {
    const s = await startWorkflow("t_slow", "k8"); await Promise.all([runDue(), runDue()]); expect(calls.slow).toBe(1); expect((await row(s.id)).status).toBe("succeeded");
    const z = await startWorkflow("t_retry", "k9"); await q("update workflow_runs set status='running', lease_owner='dead:1', lease_until=now()-interval '1 minute', attempt=2 where id=$1", [z.id]); await runDue(); expect((await q("select 1 from workflow_events where run_id=$1 and kind='lease_expired'", [z.id])).length).toBe(1);
  });
});

describe("business workflows", () => {
  it("unpaid payments get an expiry timer; expiring is idempotent and skips paid payments", async () => {
    const org = (await q<{ id: string }>("insert into organizations(name,status) values('WF','verified') returning id"))[0].id; const id = await createPayment(org, { amount: 100000 });
    const run = (await q<{ id: string; step: string }>("select id,step from workflow_runs where type='payment_expiry' and key=$1", [id]))[0]; expect(run.step).toBe("expire");
    await due(run.id); await runDue(); expect((await q<{ status: string }>("select status from payments where id=$1", [id]))[0].status).toBe("expired"); expect(await expirePayment(id)).toBe(false);
    const inv = await createPayment(org, { amount: 100000, invoiceId: undefined }); await q("update payments set status='succeeded' where id=$1", [inv]); expect(await expirePayment(inv)).toBe(false);
  });
});
