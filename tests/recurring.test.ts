import { describe, it, expect, beforeAll } from "vitest";
import { q } from "@/lib/db";
import { runDue, cancelWorkflow, resumeJob, workflowStats } from "@/lib/workflow";
import { JOBS, ensureRecurringJobs, __overrideJob } from "@/lib/recurring";
import { registerAll } from "@/lib/workflow-defs";

const actor = { id: "00000000-0000-0000-0000-0000000000aa", role: "super_admin" };
const run = async (name: string) => (await q<{ id: string; status: string; step: string; next_run_at: string; state: { failures?: number; lastError?: string } }>("select id,status,step,next_run_at,state from workflow_runs where type=$1", [`job_${name}`]))[0];
const due = (id: string) => q("update workflow_runs set next_run_at=now()-interval '1 second' where id=$1", [id]);
const events = async (id: string) => (await q<{ kind: string }>("select kind from workflow_events where run_id=$1 order by id", [id])).map((e) => e.kind);
beforeAll(async () => { registerAll(); await q("insert into users(id,email,name,password_hash,kind,role) values($1,'rj@x.dz','R','x','staff','super_admin') on conflict do nothing", [actor.id]); });

describe("recurring jobs on the workflow engine", () => {
  it("seeds one singleton per job, idempotently, with the daily/hourly jobs delayed", async () => {
    await ensureRecurringJobs(); await ensureRecurringJobs();
    expect((await q("select 1 from workflow_runs where type like 'job\\_%'")).length).toBe(JOBS.length);
    const integ = await run("integrity"), web = await run("webhooks"); expect(new Date(integ.next_run_at).getTime()).toBeGreaterThan(Date.now() + 1800_000); expect(new Date(web.next_run_at).getTime()).toBeLessThanOrEqual(Date.now() + 1000);
  });
  it("a tick runs the job, reschedules itself at its interval, and stays quiet (no per-tick history)", async () => {
    let ticks = 0; __overrideJob("webhooks", async () => { ticks++; });
    const r = await run("webhooks"); await due(r.id); await runDue(); const after = await run("webhooks");
    expect(ticks).toBe(1); expect(after.status).toBe("pending"); expect(after.step).toBe("tick"); const gap = new Date(after.next_run_at).getTime() - Date.now(); expect(gap).toBeGreaterThan(500); expect(gap).toBeLessThan(4000);
    for (let i = 0; i < 3; i++) { await due(r.id); await runDue(); } expect(ticks).toBe(4); expect((await events(r.id)).filter((k) => k === "step_ok").length).toBe(0); expect((await events(r.id))).toEqual(["started"]);
  });
  it("a failing job never dies: it backs off, counts failures, alerts staff once at 5, and recovers", async () => {
    await q("insert into users(email,name,password_hash,kind,role) values('alert@x.dz','A','x','staff','super_admin') on conflict do nothing");
    __overrideJob("mail", async () => { throw new Error("provider exploded for secret@x.dz"); }); const r = await run("mail");
    for (let i = 1; i <= 5; i++) { await due(r.id); await runDue(); const s = await run("mail"); expect(s.status).toBe("pending"); expect(s.state.failures).toBe(i); }
    expect((await run("mail")).state.lastError).toBe("Error"); expect(JSON.stringify((await run("mail")).state)).not.toContain("secret@x.dz");
    expect((await q("select 1 from email_messages where to_email='alert@x.dz' and html like '%Tâche de fond%'")).length).toBe(1); expect((await run("mail")).status).not.toBe("failed");
    const delay = new Date((await run("mail")).next_run_at).getTime() - Date.now(); expect(delay).toBeGreaterThan(60_000); expect(delay).toBeLessThanOrEqual(300_000); // exponential backoff, capped at 5 min
    __overrideJob("mail", async () => undefined); await due(r.id); await runDue(); expect((await run("mail")).state.failures).toBe(0);
  });
  it("only one worker runs a given tick at a time across concurrent runDue calls", async () => {
    let active = 0, maxActive = 0, ticks = 0; __overrideJob("banking", async () => { ticks++; active++; maxActive = Math.max(maxActive, active); await new Promise((r) => setTimeout(r, 120)); active--; });
    const r = await run("banking"); await due(r.id); await Promise.all([runDue(), runDue(), runDue()]); expect(ticks).toBe(1); expect(maxActive).toBe(1);
  });
  it("operators can pause (cancel) and resume a job; resume is refused for business workflows; stats flag inactive jobs", async () => {
    const r = await run("billing"); await cancelWorkflow(r.id, "maintenance", actor); expect((await workflowStats()).inactiveJobs).toBe(1); await ensureRecurringJobs(); expect((await run("billing")).status).toBe("cancelled"); // seeding does not override a deliberate pause
    expect(await resumeJob(r.id, actor)).toBe(true); expect((await run("billing")).status).toBe("pending"); expect((await workflowStats()).inactiveJobs).toBe(0);
    const biz = (await q<{ id: string }>("insert into workflow_runs(type,key,step,status) values('payment_expiry','x','expire','cancelled') returning id"))[0].id; expect(await resumeJob(biz, actor)).toBe(false);
  });
});
