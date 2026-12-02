import { startWorkflow } from "./workflow";
import { DISPUTE_RESPONSE_HOURS } from "./workflow-defs";
import { q, withTx, num, type Tx } from "./db";
import { ACCOUNTS, account, merchantPayable, post } from "./ledger";
import { audit } from "./audit";
import { refundPayment } from "./payments";
import { emitEvent } from "./webhooks";
import { notifyOrg } from "./notify";
import { fmtMoney } from "./mail-templates";
import { evaluate, settlementHeld } from "./risk";

export const CARRIERS = ["Yalidine", "ZR Express", "Maystro Delivery", "Ecotrack", "NOEST Express", "Guepex", "Autre"];
export type ShipStatus = "pending"|"preparing"|"picked_up"|"in_transit"|"out_for_delivery"|"delivered"|"failed_delivery"|"refused"|"returned"|"lost"|"cancelled"|"unknown";
export const SHIP_STATUSES: ShipStatus[] = ["pending","preparing","picked_up","in_transit","out_for_delivery","delivered","failed_delivery","refused","returned","lost","cancelled","unknown"];

type Actor = { id: string; role: string; org_id: string | null };
export type Order = { id: string; org_id: string; payment_id: string; category: string; protection_days: number; status: string; delivered_at: string | null; protection_ends_at: string | null; access_token: string };

export async function addShipment(a: Actor, orderId: string, carrier: string, tracking: string) {
  if (!CARRIERS.includes(carrier) || !/^[\w\-./ ]{3,60}$/.test(tracking)) throw new Error("Transporteur ou numéro de suivi invalide");
  return withTx(async (tx) => {
    const o = (await q<Order & { pstatus: string }>("select o.*, p.status pstatus from orders o join payments p on p.id=o.payment_id where o.id=$1 for update of o", [orderId], tx))[0];
    if (!o || (a.org_id && o.org_id !== a.org_id)) throw new Error("Commande introuvable");
    if (!["succeeded", "partially_refunded"].includes(o.pstatus)) throw new Error("Paiement non confirmé");
    const s = (await q<{ id: string }>("insert into shipments(order_id,carrier,tracking,status) values($1,$2,$3,'preparing') returning id", [orderId, carrier, tracking], tx))[0].id;
    if (o.status === "awaiting_shipment") await q("update orders set status='shipped' where id=$1", [orderId], tx);
    await audit({ actorId: a.id, role: a.role, action: "shipment.created", resource: "order", resourceId: orderId, meta: { carrier } }, tx);
    return s;
  });
}

/** Ingest a carrier event. Duplicates are ignored; older (out-of-order) events are logged but never regress state. */
export async function recordShipmentEvent(shipmentId: string, eventId: string, status: ShipStatus, source: string, occurredAt: Date = new Date()) {
  if (!SHIP_STATUSES.includes(status)) throw new Error("Statut invalide");
  return withTx(async (tx) => {
    const sh = (await q<{ id: string; order_id: string; last_event_at: string | null }>("select * from shipments where id=$1 for update", [shipmentId], tx))[0];
    if (!sh) throw new Error("Expédition introuvable");
    const ins = await q("insert into shipment_events(shipment_id,event_id,status,source,occurred_at) values($1,$2,$3,$4,$5) on conflict (shipment_id,event_id) do nothing returning id", [shipmentId, eventId, status, source, occurredAt.toISOString()], tx);
    if (!ins.length) return "duplicate" as const;
    if (sh.last_event_at && new Date(sh.last_event_at) > occurredAt) return "stale" as const;
    await q("update shipments set status=$2,last_event_at=$3 where id=$1", [shipmentId, status, occurredAt.toISOString()], tx);
    await applyOrderStatus(tx, sh.order_id, status, source, occurredAt);
    return "applied" as const;
  });
}
async function applyOrderStatus(tx: Tx, orderId: string, s: ShipStatus, source: string, at: Date) {
  const o = (await q<Order>("select * from orders where id=$1 for update", [orderId], tx))[0];
  if (s === "delivered") {
    const ends = new Date(at.getTime() + o.protection_days * 86_400_000);
    await q("update orders set status='delivered', delivered_at=$2, protection_ends_at=$3 where id=$1", [orderId, at.toISOString(), ends.toISOString()], tx);
    await emitEvent(o.org_id, "order.delivered", { id: orderId, payment_id: o.payment_id, delivered_at: at.toISOString(), protection_ends_at: ends.toISOString() }, tx);
  } else if (s === "returned" || s === "refused" || s === "lost") {
    await q("update orders set status='returned', delivered_at=null, protection_ends_at=null where id=$1", [orderId], tx); // blocks settlement until staff review
  } else if (["picked_up", "in_transit", "out_for_delivery", "failed_delivery"].includes(s) && o.status === "delivered") {
    await q("update orders set status='shipped', delivered_at=null, protection_ends_at=null where id=$1", [orderId], tx);
  } else if (["picked_up", "in_transit", "out_for_delivery", "failed_delivery"].includes(s) && o.status !== "returned") {
    await q("update orders set status='shipped' where id=$1", [orderId], tx);
  }
  await audit({ action: "shipment.event", resource: "order", resourceId: orderId, meta: { status: s, source } }, tx);
}

// ---------- disputes ----------
export async function openDispute(token: string, category: string, description: string) {
  if (description.trim().length < 10 || description.length > 2000) throw new Error("Description: 10 à 2000 caractères");
  if (!["non_delivery", "damaged", "wrong_item", "missing_items", "not_as_described", "other"].includes(category)) throw new Error("Catégorie invalide");
  return withTx(async (tx) => {
    const o = (await q<Order & { pstatus: string }>("select o.*, p.status pstatus from orders o join payments p on p.id=o.payment_id where o.access_token=$1 for update of o", [token], tx))[0];
    if (!o) throw new Error("Commande introuvable");
    if (!["succeeded", "partially_refunded"].includes(o.pstatus)) throw new Error("Cette commande n’est pas éligible");
    const settled = await q("select 1 from settlements where order_id=$1 and status='confirmed'", [o.id], tx);
    if (settled.length) throw new Error("Période de protection terminée (déjà réglé)");
    if (o.protection_ends_at && new Date(o.protection_ends_at) < new Date()) throw new Error("Période de protection expirée");
    const d = await q<{ id: string }>("insert into disputes(order_id,category,description) values($1,$2,$3) on conflict do nothing returning id", [o.id, category, description.trim()], tx);
    if (!d[0]) throw new Error("Un litige est déjà ouvert pour cette commande");
    await q("insert into dispute_messages(dispute_id,author,body) values($1,'customer',$2)", [d[0].id, description.trim()], tx);
    await startWorkflow("dispute_deadline", d[0].id, {}, { runAt: new Date(Date.now() + DISPUTE_RESPONSE_HOURS() * 3_600_000), orgId: o.org_id, tx, firstStep: "remind" });
    await emitEvent(o.org_id, "dispute.opened", { id: d[0].id, order_id: o.id, payment_id: o.payment_id, category }, tx);
    const tot = (await q<{ a: string }>("select amount_minor a from payments where id=$1", [o.payment_id], tx))[0].a;
    await notifyOrg(o.org_id, { category: "orders", template: "dispute_opened", data: { category, total: fmtMoney(tot, "fr") }, url: `/dashboard/orders/${o.id}`, dedupeKey: `dispute:${d[0].id}`, inApp: { title: "Nouveau litige", body: category } }, tx);
    await audit({ action: "dispute.opened", resource: "dispute", resourceId: d[0].id, meta: { category } }, tx);
    return d[0].id;
  });
}
export async function addDisputeMessage(disputeId: string, author: "customer" | "merchant" | "staff", body: string, actor?: Actor, guard?: { orgId?: string; token?: string }) {
  if (body.trim().length < 1 || body.length > 2000) throw new Error("Message invalide");
  return withTx(async (tx) => {
    const d = (await q<{ id: string; status: string; org_id: string; token: string }>("select d.id,d.status,o.org_id,o.access_token token from disputes d join orders o on o.id=d.order_id where d.id=$1 for update of d", [disputeId], tx))[0];
    if (!d) throw new Error("Litige introuvable");
    if (guard?.orgId && d.org_id !== guard.orgId) throw new Error("Accès refusé");
    if (guard?.token && d.token !== guard.token) throw new Error("Accès refusé");
    if (!["open", "under_review"].includes(d.status)) throw new Error("Litige clos");
    await q("insert into dispute_messages(dispute_id,author,body) values($1,$2,$3)", [disputeId, author, body.trim()], tx);
    if (author !== "customer" && d.status === "open") await q("update disputes set status='under_review' where id=$1", [disputeId], tx);
    if (actor) await audit({ actorId: actor.id, role: actor.role, action: "dispute.message", resource: "dispute", resourceId: disputeId }, tx);
  });
}
export async function resolveDispute(actor: Actor, disputeId: string, outcome: "full_refund" | "partial_refund" | "reject", partial?: number) {
  const d = (await q<{ status: string; payment_id: string; amount: string; refunded: string }>(
    "select d.status,o.payment_id,p.amount_minor amount,p.refunded_minor refunded from disputes d join orders o on o.id=d.order_id join payments p on p.id=o.payment_id where d.id=$1", [disputeId]))[0];
  if (!d) throw new Error("Litige introuvable");
  if (!["open", "under_review"].includes(d.status)) throw new Error("Litige déjà résolu");
  let refunded = 0;
  if (outcome !== "reject") {
    const left = num(d.amount) - num(d.refunded);
    refunded = outcome === "full_refund" ? left : (partial ?? 0);
    if (refunded <= 0 || refunded > left) throw new Error("Montant de remboursement invalide");
    await refundPayment(actor, d.payment_id, refunded, `dispute:${disputeId}`, `dispute:${disputeId}`); // idempotent by key
  }
  const status = outcome === "reject" ? "rejected" : outcome === "full_refund" ? "resolved_refund" : "resolved_partial";
  await q("update disputes set status=$2, refund_minor=$3, resolved_by=$4, resolved_at=now() where id=$1 and status in ('open','under_review')", [disputeId, status, refunded || null, actor.id]);
  const org = (await q<{ org_id: string }>("select o.org_id from disputes d join orders o on o.id=d.order_id where d.id=$1", [disputeId]))[0].org_id;
  await emitEvent(org, "dispute.resolved", { id: disputeId, status, refunded_amount: refunded }, undefined);
  await audit({ actorId: actor.id, role: actor.role, action: `dispute.${status}`, resource: "dispute", resourceId: disputeId, meta: { refunded } });
}

// ---------- settlement ----------
export type EligInput = { riskHold?: boolean; paymentStatus: string; orderStatus: string; protectionEndsAt: Date | null; activeDispute: boolean; orgStatus: string; settlement: string | null; net: number };
export function eligibility(i: EligInput, now = new Date()) {
  const reasons: string[] = [];
  if (!["succeeded", "partially_refunded"].includes(i.paymentStatus)) reasons.push("Paiement non capturé ou intégralement remboursé");
  if (i.orderStatus !== "delivered") reasons.push("Livraison non confirmée par le transporteur");
  else if (!i.protectionEndsAt || i.protectionEndsAt > now) reasons.push(`Protection acheteur en cours${i.protectionEndsAt ? ` jusqu’au ${i.protectionEndsAt.toLocaleDateString("fr-FR")}` : ""}`);
  if (i.activeDispute) reasons.push("Litige actif");
  if (i.riskHold) reasons.push("Vérifications complémentaires en cours"); // deliberately generic: no risk details leak to the merchant
  if (i.orgStatus !== "verified") reasons.push("Marchand non vérifié (KYB)");
  if (i.settlement) reasons.push(i.settlement === "confirmed" ? "Déjà réglé" : "Règlement déjà demandé");
  if (i.net <= 0) reasons.push("Aucun montant à régler");
  return { ok: reasons.length === 0, reasons };
}
export async function netForOrder(paymentId: string, tx?: Tx) {
  const r = (await q<{ net: string }>(
    `select (p.amount_minor - p.fee_minor) - (p.refunded_minor - coalesce((select sum(p.fee_minor*r.amount_minor/p.amount_minor) from refunds r where r.payment_id=p.id),0)) net from payments p where p.id=$1`, [paymentId], tx))[0];
  return num(r?.net);
}
async function eligFor(orderId: string, tx?: Tx) {
  const r = (await q<{ pstatus: string; status: string; ends: string | null; payment_id: string; org_id: string; ostatus: string; sstatus: string | null; dis: boolean }>(
    `select p.status pstatus,o.status,o.protection_ends_at ends,o.payment_id,o.org_id,g.status ostatus,(select status from settlements where order_id=o.id) sstatus,
      exists(select 1 from disputes where order_id=o.id and status in ('open','under_review')) dis
     from orders o join payments p on p.id=o.payment_id join organizations g on g.id=o.org_id where o.id=$1`, [orderId], tx))[0];
  if (!r) throw new Error("Commande introuvable");
  const net = await netForOrder(r.payment_id, tx);
  const riskHold = await settlementHeld(r.org_id, { paymentId: r.payment_id }, tx);
  return { ...eligibility({ riskHold, paymentStatus: r.pstatus, orderStatus: r.status, protectionEndsAt: r.ends ? new Date(r.ends) : null, activeDispute: r.dis, orgStatus: r.ostatus, settlement: r.sstatus, net }), net, orgId: r.org_id };
}
export const orderEligibility = (id: string) => eligFor(id);

export async function requestSettlement(a: Actor, orderId: string) {
  return withTx(async (tx) => {
    await q("select 1 from orders where id=$1 for update", [orderId], tx);
    const e = await eligFor(orderId, tx);
    if (a.org_id && e.orgId !== a.org_id) throw new Error("Commande introuvable");
    if (!e.ok) throw new Error(`Non éligible : ${e.reasons.join(" ; ")}`);
    const id = (await q<{ id: string }>("insert into settlements(order_id,org_id,amount_minor,requested_by) values($1,$2,$3,$4) returning id", [orderId, e.orgId, e.net, a.id], tx))[0].id;
    await evaluate({ type: "settlement", id, orgId: e.orgId, amount: e.net }, tx); // may open a review case that holds confirmation
    await audit({ actorId: a.id, role: a.role, action: "settlement.requested", resource: "settlement", resourceId: id, meta: { amount: e.net } }, tx);
    return id;
  });
}
/** Sandbox stand-in for the financial partner's confirmation. Maker-checker: requester cannot confirm. */
export async function confirmSettlement(a: Actor, settlementId: string) {
  return withTx(async (tx) => {
    const s = (await q<{ id: string; order_id: string; org_id: string; amount_minor: string; status: string; requested_by: string }>("select * from settlements where id=$1 for update", [settlementId], tx))[0];
    if (!s) throw new Error("Règlement introuvable");
    if (s.status !== "requested") throw new Error("Règlement déjà traité");
    if (s.requested_by === a.id) throw new Error("Séparation des tâches : le demandeur ne peut pas confirmer");
    if (await settlementHeld(s.org_id, { settlementId: s.id, paymentId: (await q<{ payment_id: string }>("select payment_id from orders where id=$1", [s.order_id], tx))[0].payment_id }, tx)) throw new Error("Règlement suspendu : vérifications complémentaires en cours");
    const dis = await q("select 1 from disputes where order_id=$1 and status in ('open','under_review')", [s.order_id], tx);
    if (dis.length) throw new Error("Litige actif : règlement bloqué");
    const clearing = await account(...ACCOUNTS.clearing, tx), mp = await merchantPayable(s.org_id, tx);
    await post(`settle:${s.id}`, "Settlement confirmed by partner (sandbox)", [{ account: mp, debit: num(s.amount_minor) }, { account: clearing, credit: num(s.amount_minor) }], tx);
    await q("update settlements set status='confirmed', confirmed_by=$2, confirmed_at=now() where id=$1", [s.id, a.id], tx);
    await emitEvent(s.org_id, "settlement.confirmed", { id: s.id, order_id: s.order_id, amount: num(s.amount_minor) }, tx);
    await notifyOrg(s.org_id, { category: "billing", template: "settlement_confirmed", data: { total: fmtMoney(s.amount_minor, "fr") }, url: `/dashboard/orders/${s.order_id}`, dedupeKey: `settle:${s.id}`, inApp: { title: "Règlement confirmé", body: fmtMoney(s.amount_minor, "fr") } }, tx);
    await audit({ actorId: a.id, role: a.role, action: "settlement.confirmed", resource: "settlement", resourceId: s.id }, tx);
  });
}
/** Sandbox only: fast-forward the protection window. */
export async function accelerateProtection(a: Actor, orderId: string) {
  const f = (await q<{ enabled: boolean }>("select enabled from feature_flags where key='sandbox_provider'"))[0];
  if (!f?.enabled) throw new Error("Sandbox désactivé");
  await q("update orders set protection_ends_at = now() - interval '1 minute' where id=$1 and status='delivered'", [orderId]);
  await audit({ actorId: a.id, role: a.role, action: "sandbox.protection_accelerated", resource: "order", resourceId: orderId });
}
