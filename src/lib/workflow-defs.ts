import { registerWorkflow, type WorkflowDef } from "./workflow";
import { q } from "./db";
import { registerJobs } from "./recurring";
/** Business workflows. Rules: ids/timestamps only in state; every step idempotent; no personal data in errors. */
export const DISPUTE_RESPONSE_HOURS = () => Number(process.env.DISPUTE_RESPONSE_HOURS ?? 48);
export const PAYMENT_EXPIRY_HOURS = () => Number(process.env.PAYMENT_EXPIRY_HOURS ?? 168);

/** Unpaid payments stop being payable after PAYMENT_EXPIRY_HOURS (0 = never). Runs once, at the deadline. */
export const paymentExpiry: WorkflowDef = { type: "payment_expiry", steps: [{ name: "expire", run: async (ctx) => {
  const { expirePayment } = await import("./payments"); const done = await expirePayment(String(ctx.run.key)); return { state: { expired: done }, next: "end" };
} }] };

/** After a dispute opens: remind the merchant if they have not answered within the response window, then alert dispute agents after a second window. */
export const disputeDeadline: WorkflowDef = { type: "dispute_deadline", steps: [
  { name: "remind", run: async (ctx) => {
    const d = await openUnanswered(ctx.run.key); if (!d) return { next: "end" };
    const { notifyOrg } = await import("./notify");
    await notifyOrg(d.org_id, { category: "orders", template: "staff_alert", data: { title: "Litige : réponse attendue", body: "Un client a ouvert un litige. Répondez avant l’échéance pour fournir votre version." }, url: `/dashboard/orders`, dedupeKey: `dispute-remind:${ctx.run.key}`, inApp: { title: "Litige : réponse attendue" } });
    return { state: { reminded: true }, sleepSec: DISPUTE_RESPONSE_HOURS() * 3600 };
  } },
  { name: "escalate", run: async (ctx) => {
    const d = await openUnanswered(ctx.run.key); if (!d) return { next: "end" };
    const { notifyStaff } = await import("./notify");
    await notifyStaff("disputes:resolve", { category: "compliance", template: "staff_alert", data: { title: "Litige sans réponse du marchand", body: `Litige ${ctx.run.key.slice(0, 8)} : aucune réponse après deux échéances.` }, url: "/admin/disputes", dedupeKey: `dispute-escalate:${ctx.run.key}`, inApp: { title: "Litige sans réponse" } });
    return { state: { escalated: true }, next: "end" };
  } },
] };
async function openUnanswered(disputeId: string) {
  return (await q<{ org_id: string }>("select o.org_id from disputes d join orders o on o.id=d.order_id where d.id=$1 and d.status='open' and not exists (select 1 from dispute_messages m where m.dispute_id=d.id and m.author='merchant')", [disputeId]))[0] ?? null;
}
/** Owner transfer timers: wait for acceptance (or expire), honour the cooling-off delay, then apply. Rules live in src/lib/ownership.ts. */
export const ownershipTransfer: WorkflowDef = { type: "ownership_transfer", steps: [
  { name: "await_accept", run: async (ctx) => { const { EXPIRY_DAYS } = await import("./ownership"); return { waitSignal: { name: "accepted", timeoutSec: EXPIRY_DAYS() * 86400 } }; } },
  { name: "decide", run: async (ctx) => {
    const { expireTransfer } = await import("./ownership");
    if (!ctx.signal) { await expireTransfer(ctx.run.key); return { next: "end" }; }
    const t = (await q<{ effective_at: string | null; status: string }>("select effective_at,status from ownership_transfers where id=$1", [ctx.run.key]))[0];
    if (!t || t.status !== "accepted") return { next: "end" };
    return { sleepSec: Math.max(0, Math.ceil((new Date(t.effective_at ?? Date.now()).getTime() - Date.now()) / 1000)) };
  } },
  { name: "apply", run: async (ctx) => { const { applyTransfer } = await import("./ownership"); return { state: { result: await applyTransfer(ctx.run.key) }, next: "end" }; } },
] };
export function registerAll() { registerJobs(); registerWorkflow(ownershipTransfer); registerWorkflow(paymentExpiry); registerWorkflow(disputeDeadline); }
