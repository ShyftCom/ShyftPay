import { registerWorkflow, type WorkflowDef } from "./workflow";
import { q } from "./db";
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
export function registerAll() { registerWorkflow(paymentExpiry); registerWorkflow(disputeDeadline); }
