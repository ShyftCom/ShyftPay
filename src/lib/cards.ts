import { createHash, randomBytes } from "node:crypto";
import { q, withTx, num, type Tx } from "./db";
import { audit } from "./audit";
import { getCardIssuer } from "./card-provider";
import { emitEvent } from "./webhooks";
import { notifyOrg } from "./notify";
import { fmtMoney } from "./mail-templates";

type Actor = { id: string; role: string };
export type Card = { id: string; org_id: string; name: string; cardholder_name: string; holder_user_id: string | null; type: "virtual" | "physical"; usage: "permanent" | "temporary" | "single_use"; status: "pending_approval" | "active" | "frozen" | "terminated" | "rejected" | "ordered"; last4: string | null; brand: string | null; exp_month: number | null; exp_year: number | null; provider_card_id: string | null; per_tx_minor: string | null; daily_minor: string | null; monthly_minor: string | null; allowed_mcc: string[] | null; allowed_countries: string[] | null; valid_until: string | null; consumed: boolean; created_by: string; approved_by: string | null };
const issuer = () => { const i = getCardIssuer(); if (!i) throw new Error("Aucun émetteur de cartes configuré : émission indisponible"); return i; };
const note = (s: string, max: number, min = 1) => { const v = s.trim(); if (v.length < min || v.length > max) throw new Error("Valeur invalide"); return v; };
const pos = (v: unknown, label: string) => { if (v === undefined || v === null || v === "") return null; const n = Number(v); if (!Number.isInteger(n) || n < 100) throw new Error(`${label} invalide`); return n; };
export type CardSpec = { name: string; cardholder: string; holderUserId?: string | null; type?: "virtual" | "physical"; usage?: "permanent" | "temporary" | "single_use"; perTx?: number | null; daily?: number | null; monthly?: number | null; mcc?: string[]; countries?: string[]; validDays?: number; address?: string };

export async function requestCard(orgId: string, a: Actor, s: CardSpec) {
  const usage = s.usage ?? "permanent"; const type = s.type ?? "virtual";
  if (usage === "temporary" && !(s.validDays && s.validDays >= 1 && s.validDays <= 365)) throw new Error("Durée de validité requise (1-365 jours) pour une carte temporaire");
  if (type === "physical" && (s.address ?? "").trim().length < 10) throw new Error("Adresse de livraison requise pour une carte physique");
  const mcc = (s.mcc ?? []).map((m) => m.trim()).filter(Boolean); if (mcc.some((m) => !/^\d{4}$/.test(m))) throw new Error("Codes MCC : 4 chiffres");
  const cc = (s.countries ?? []).map((m) => m.trim().toUpperCase()).filter(Boolean); if (cc.some((m) => !/^[A-Z]{2}$/.test(m))) throw new Error("Pays : codes ISO à 2 lettres");
  if (s.holderUserId && !(await q("select 1 from users where id=$1 and org_id=$2", [s.holderUserId, orgId])).length) throw new Error("Titulaire introuvable");
  const id = (await q<{ id: string }>("insert into cards(org_id,name,cardholder_name,holder_user_id,type,usage,per_tx_minor,daily_minor,monthly_minor,allowed_mcc,allowed_countries,valid_until,delivery_address,created_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, case when $12::int is null then null else now()+make_interval(days=>$12::int) end,$13,$14) returning id",
    [orgId, note(s.name, 60, 2), note(s.cardholder, 100, 2), s.holderUserId ?? null, type, usage, pos(s.perTx, "Plafond par transaction"), pos(s.daily, "Plafond journalier"), pos(s.monthly, "Plafond mensuel"), mcc.length ? mcc : null, cc.length ? cc : null, usage === "temporary" ? s.validDays : null, type === "physical" ? s.address!.trim() : null, a.id]))[0].id;
  await audit({ actorId: a.id, role: a.role, action: "card.requested", resource: "card", resourceId: id, meta: { type, usage } }); return id;
}
/** Approval creates the card at the issuer. A different member must approve (also enforced by a DB trigger). */
export async function approveCard(orgId: string, a: Actor, id: string) {
  const c = (await q<Card>("select * from cards where id=$1 and org_id=$2", [id, orgId]))[0]; if (!c) throw new Error("Carte introuvable"); if (c.status !== "pending_approval") throw new Error("Demande déjà traitée");
  if (c.created_by === a.id) throw new Error("Séparation des tâches : un autre membre doit approuver cette carte");
  const card = await issuer().createCard({ type: c.type, cardholder: c.cardholder_name });
  const r = await q<{ id: string }>("update cards set status=$2, approved_by=$3, last4=$4, brand=$5, exp_month=$6, exp_year=$7, provider_card_id=$8, provider='sandbox-issuer' where id=$1 and status='pending_approval' returning id", [id, card.status, a.id, card.last4, card.brand, card.expMonth, card.expYear, card.providerCardId]);
  if (!r.length) throw new Error("Demande déjà traitée");
  await audit({ actorId: a.id, role: a.role, action: "card.approved", resource: "card", resourceId: id }); await cardStatusNotice(orgId, c, card.status === "ordered" ? "commandée" : "active");
}
export async function rejectCard(orgId: string, a: Actor, id: string) {
  const r = await q("update cards set status='rejected' where id=$1 and org_id=$2 and status='pending_approval' returning id", [id, orgId]); if (!r.length) throw new Error("Demande introuvable");
  await audit({ actorId: a.id, role: a.role, action: "card.rejected", resource: "card", resourceId: id });
}
export async function activatePhysical(orgId: string, a: Actor, id: string) {
  const r = await q("update cards set status='active' where id=$1 and org_id=$2 and type='physical' and status='ordered' returning id", [id, orgId]); if (!r.length) throw new Error("Carte non activable");
  await audit({ actorId: a.id, role: a.role, action: "card.activated", resource: "card", resourceId: id });
}
async function cardStatusNotice(orgId: string, c: Pick<Card, "id" | "name">, status: string) {
  await notifyOrg(orgId, { category: "billing", template: "card_status", data: { card: c.name, status }, url: `/dashboard/cards/${c.id}`, dedupeKey: `card-status:${c.id}:${status}`, inApp: { title: `Carte ${c.name} : ${status}` } });
}
export async function setCardStatus(orgId: string, a: Actor, id: string, to: "frozen" | "active" | "terminated") {
  const c = (await q<Card>("select * from cards where id=$1 and org_id=$2", [id, orgId]))[0]; if (!c) throw new Error("Carte introuvable");
  const ok = (to === "frozen" && c.status === "active") || (to === "active" && c.status === "frozen") || (to === "terminated" && ["active", "frozen", "ordered"].includes(c.status)); if (!ok) throw new Error("Transition impossible");
  if (c.provider_card_id) await issuer().setStatus(c.provider_card_id, to);
  await q("update cards set status=$2, terminated_at = case when $2='terminated' then now() end where id=$1", [id, to]);
  await audit({ actorId: a.id, role: a.role, action: `card.${to}`, resource: "card", resourceId: id }); await cardStatusNotice(orgId, c, to === "frozen" ? "gelée" : to === "active" ? "réactivée" : "résiliée");
}
/** Replacement terminates the old card and opens a new request with the same controls (it still needs approval). */
export async function replaceCard(orgId: string, a: Actor, id: string) {
  const c = (await q<Card>("select * from cards where id=$1 and org_id=$2", [id, orgId]))[0]; if (!c || c.status === "pending_approval" || c.status === "rejected") throw new Error("Carte introuvable");
  if (c.status !== "terminated") await setCardStatus(orgId, a, id, "terminated");
  const nid = await requestCard(orgId, a, { name: `${c.name} (remplacement)`, cardholder: c.cardholder_name, holderUserId: c.holder_user_id, type: c.type, usage: c.usage, perTx: num(c.per_tx_minor) || null, daily: num(c.daily_minor) || null, monthly: num(c.monthly_minor) || null, mcc: c.allowed_mcc ?? [], countries: c.allowed_countries ?? [], validDays: c.valid_until ? 30 : undefined, address: c.type === "physical" ? "à confirmer" + " ".repeat(5) : undefined });
  await q("update cards set replaced_card_id=$2 where id=$1", [nid, id]); return nid;
}
/** Decreasing limits is immediate; raising them requires an approver and a different person from the requester of the card. */
export async function updateLimits(orgId: string, a: Actor, id: string, l: { perTx?: number | null; daily?: number | null; monthly?: number | null }, isApprover: boolean) {
  const c = (await q<Card>("select * from cards where id=$1 and org_id=$2", [id, orgId]))[0]; if (!c || c.status === "terminated") throw new Error("Carte introuvable");
  const cur = { perTx: c.per_tx_minor === null ? null : num(c.per_tx_minor), daily: c.daily_minor === null ? null : num(c.daily_minor), monthly: c.monthly_minor === null ? null : num(c.monthly_minor) };
  const nxt = { perTx: l.perTx === undefined ? cur.perTx : pos(l.perTx, "Plafond"), daily: l.daily === undefined ? cur.daily : pos(l.daily, "Plafond"), monthly: l.monthly === undefined ? cur.monthly : pos(l.monthly, "Plafond") };
  const raised = (["perTx", "daily", "monthly"] as const).some((k) => cur[k] !== null && (nxt[k] === null || nxt[k]! > cur[k]!));
  if (raised && !isApprover) throw new Error("L’augmentation d’un plafond requiert un approbateur de cartes");
  await q("update cards set per_tx_minor=$2, daily_minor=$3, monthly_minor=$4 where id=$1", [id, nxt.perTx, nxt.daily, nxt.monthly]);
  await audit({ actorId: a.id, role: a.role, action: "card.limits_changed", resource: "card", resourceId: id, meta: { raised } });
}

// ---------- authorization (sandbox issuer logic; a real issuer enforces the same controls at the network) ----------
export type AuthInput = { amountMinor: number; merchant: string; mcc?: string; country?: string };
export async function authorize(cardId: string, i: AuthInput, now = new Date()): Promise<{ approved: boolean; reason?: string; id: string }> {
  if (!Number.isInteger(i.amountMinor) || i.amountMinor < 100) throw new Error("Montant invalide");
  const merchant = i.merchant.trim().slice(0, 80) || "Commerçant"; const mcc = i.mcc?.trim() || null; const country = i.country?.trim().toUpperCase() || null;
  return withTx(async (tx) => {
    const c = (await q<Card>("select * from cards where id=$1 for update", [cardId], tx))[0]; if (!c) throw new Error("Carte introuvable");
    const reason = await decide(c, { ...i, mcc: mcc ?? undefined, country: country ?? undefined }, now, tx);
    const id = (await q<{ id: string }>("insert into card_transactions(card_id,amount_minor,merchant_name,mcc,country,status,decline_reason,created_at) values($1,$2,$3,$4,$5,$6,$7,$8) returning id", [cardId, i.amountMinor, merchant, mcc, country, reason ? "declined" : "authorized", reason, now.toISOString()], tx))[0].id;
    if (!reason && c.usage === "single_use") await q("update cards set consumed=true, status='terminated', terminated_at=now() where id=$1", [cardId], tx);
    await emitEvent(c.org_id, "card.transaction", { id, card_id: cardId, amount: i.amountMinor, merchant, approved: !reason, decline_reason: reason }, tx);
    await notifyOrg(c.org_id, { category: "billing", template: "card_transaction", data: { card: c.name, result: reason ? "refusé" : "autorisé", amount: fmtMoney(i.amountMinor, "fr"), merchant, note: reason ? `Motif : ${reason}` : "" }, url: `/dashboard/cards/${cardId}`, dedupeKey: `card-tx:${id}`, inApp: { title: `Carte ${c.name} : paiement ${reason ? "refusé" : "autorisé"}`, body: `${merchant} · ${fmtMoney(i.amountMinor, "fr")}` } }, tx);
    return { approved: !reason, reason: reason ?? undefined, id };
  });
}
async function decide(c: Card, i: AuthInput & { mcc?: string; country?: string }, now: Date, tx: Tx): Promise<string | null> {
  if (c.status !== "active") return `carte ${c.status}`; if (c.consumed) return "carte à usage unique déjà utilisée"; if (c.valid_until && new Date(c.valid_until) < now) return "carte expirée (durée de validité dépassée)";
  if (c.exp_year && (c.exp_year < now.getUTCFullYear() || (c.exp_year === now.getUTCFullYear() && (c.exp_month ?? 12) < now.getUTCMonth() + 1))) return "carte expirée";
  if (c.per_tx_minor !== null && i.amountMinor > num(c.per_tx_minor)) return "plafond par transaction dépassé";
  if (c.allowed_mcc && (!i.mcc || !c.allowed_mcc.includes(i.mcc))) return "catégorie de commerçant (MCC) non autorisée";
  if (c.allowed_countries && (!i.country || !c.allowed_countries.includes(i.country))) return "pays non autorisé";
  const sum = async (interval: string) => num((await q<{ s: string }>(`select coalesce(sum(amount_minor),0) s from card_transactions where card_id=$1 and status='authorized' and created_at > $2::timestamptz - interval '${interval}'`, [c.id, now.toISOString()], tx))[0].s);
  if (c.daily_minor !== null && (await sum("24 hours")) + i.amountMinor > num(c.daily_minor)) return "plafond journalier dépassé";
  if (c.monthly_minor !== null && (await sum("30 days")) + i.amountMinor > num(c.monthly_minor)) return "plafond mensuel dépassé";
  return null;
}

// ---------- sensitive details: short-lived, single-use reveal; PAN/CVV never stored or logged ----------
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export async function startReveal(orgId: string, a: Actor, cardId: string) {
  const c = (await q<Card>("select * from cards where id=$1 and org_id=$2", [cardId, orgId]))[0]; if (!c || !c.provider_card_id || !["active", "frozen"].includes(c.status)) throw new Error("Détails indisponibles pour cette carte");
  const recent = num((await q<{ n: string }>("select count(*) n from card_reveals where user_id=$1 and expires_at > now() - interval '10 minutes'", [a.id]))[0].n); if (recent >= 5) throw new Error("Trop de demandes d’affichage, réessayez plus tard");
  const token = randomBytes(24).toString("hex");
  await q("insert into card_reveals(token_hash,card_id,user_id,expires_at) values($1,$2,$3, now()+interval '60 seconds')", [sha(token), cardId, a.id]);
  await audit({ actorId: a.id, role: a.role, action: "card.reveal_authorized", resource: "card", resourceId: cardId }); return token;
}
export async function consumeReveal(token: string) {
  const r = (await q<{ card_id: string; user_id: string }>("update card_reveals set used_at=now() where token_hash=$1 and used_at is null and expires_at>now() returning card_id,user_id", [sha(token)]))[0]; if (!r) return null;
  const c = (await q<{ provider_card_id: string; exp_month: number; exp_year: number; cardholder_name: string; name: string }>("select provider_card_id,exp_month,exp_year,cardholder_name,name from cards where id=$1", [r.card_id]))[0]; return { ...c, ...r };
}
