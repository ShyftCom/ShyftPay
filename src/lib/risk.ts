import { q, withTx, num, type Tx } from "./db";
import { audit } from "./audit";
import { ATTEMPT_RETENTION_DAYS, type NetContext } from "./netsignals";

type Actor = { id: string; role: string };
export type Subject = { type: "payment" | "settlement" | "kyb" | "transfer"; id: string; orgId: string; amount?: number; email?: string | null; now?: Date; net?: NetContext; billingCountry?: string | null };
export type Signal = { rule: string; version: number; category: string; points: number; detail: string };
export type Rule = { id: string; key: string; version: number; category: "fraud" | "aml" | "kyb"; name: string; description: string | null; kind: string; params: Record<string, number>; points: number; enabled: boolean; active: boolean };
export const LEVELS = { medium: 30, high: 60 };

/** Which subject types each rule kind applies to. */
const APPLIES: Record<string, Subject["type"][]> = { velocity_email: ["payment"], failures_email: ["payment"], failures_org: ["payment"], amount_outlier: ["payment"], new_merchant_large: ["payment"], refund_rate: ["payment", "settlement"], dispute_rate: ["payment", "settlement"], declared_volume: ["payment", "settlement"], structuring: ["payment"], settlement_size: ["settlement"], duplicate_identity: ["kyb"], transfer_large: ["transfer"], new_beneficiary_transfer: ["transfer"], velocity_ip: ["payment"], failures_ip: ["payment"], cards_ip: ["payment"], cards_device: ["payment"], emails_ip: ["payment"], ip_country_mismatch: ["payment"] };

export const DEFAULT_RULES: Omit<Rule, "id" | "version" | "active">[] = [
  { key: "velocity_email", category: "fraud", name: "Vélocité par email", description: "Trop de paiements créés par le même email sur une courte période.", kind: "velocity_email", params: { window_min: 10, max: 4 }, points: 25, enabled: true },
  { key: "failures_email", category: "fraud", name: "Échecs répétés (email)", description: "Plusieurs paiements échoués pour le même email.", kind: "failures_email", params: { window_min: 60, max: 3 }, points: 30, enabled: true },
  { key: "failures_org", category: "fraud", name: "Échecs répétés (marchand)", description: "Taux d’échec anormal chez un marchand.", kind: "failures_org", params: { window_min: 60, max: 10 }, points: 20, enabled: true },
  { key: "amount_outlier", category: "fraud", name: "Montant inhabituel", description: "Montant très supérieur à la moyenne du marchand.", kind: "amount_outlier", params: { multiplier: 5, min_sample: 5 }, points: 25, enabled: true },
  { key: "new_merchant_large", category: "fraud", name: "Nouveau marchand, gros montant", description: "Marchand récent traitant un montant élevé.", kind: "new_merchant_large", params: { max_age_days: 14, amount_minor: 50000000 }, points: 20, enabled: true },
  { key: "refund_rate", category: "fraud", name: "Taux de remboursement élevé", description: "Part de paiements remboursés anormale (30 j).", kind: "refund_rate", params: { days: 30, min_tx: 10, pct: 20 }, points: 25, enabled: true },
  { key: "dispute_rate", category: "fraud", name: "Taux de litiges élevé", description: "Part de commandes en litige anormale (30 j).", kind: "dispute_rate", params: { days: 30, min_orders: 10, pct: 5 }, points: 25, enabled: true },
  { key: "declared_volume", category: "aml", name: "Volume supérieur au volume déclaré", description: "Volume 30 j supérieur au chiffre d’affaires mensuel déclaré au KYB.", kind: "declared_volume", params: { factor: 1.5 }, points: 35, enabled: true },
  { key: "structuring", category: "aml", name: "Fractionnement (structuring)", description: "Multiples paiements juste sous un seuil sur 24 h. Seuil illustratif, à calibrer avec la conformité.", kind: "structuring", params: { window_h: 24, count: 4, band_pct: 10, threshold_minor: 10000000 }, points: 40, enabled: true },
  { key: "settlement_size", category: "aml", name: "Règlement de montant élevé", description: "Demande de règlement supérieure au seuil.", kind: "settlement_size", params: { amount_minor: 50000000 }, points: 30, enabled: true },
  { key: "transfer_large", category: "aml", name: "Virement de montant élevé", description: "Virement sortant supérieur au seuil (illustratif, à calibrer).", kind: "transfer_large", params: { amount_minor: 20000000 }, points: 35, enabled: true },
  { key: "new_beneficiary_transfer", category: "aml", name: "Virement vers un bénéficiaire récent", description: "Montant significatif vers un bénéficiaire créé il y a moins de 24 h.", kind: "new_beneficiary_transfer", params: { max_age_hours: 24, amount_minor: 5000000 }, points: 30, enabled: true },
  { key: "duplicate_identity", category: "kyb", name: "Identité marchand dupliquée", description: "NIF / RC / RIB déjà utilisé par un autre marchand (index aveugle).", kind: "duplicate_identity", params: {}, points: 70, enabled: true },
  // Network/device signals. Mobile carriers share IP addresses between many users: thresholds are deliberately loose and must be calibrated.
  { key: "velocity_ip", category: "fraud", name: "Vélocité par adresse IP", description: "Trop de tentatives de paiement depuis la même adresse (empreinte pseudonyme).", kind: "velocity_ip", params: { window_min: 10, max: 12 }, points: 20, enabled: true },
  { key: "failures_ip", category: "fraud", name: "Échecs répétés (adresse IP)", description: "Plusieurs tentatives échouées depuis la même adresse.", kind: "failures_ip", params: { window_min: 60, max: 4 }, points: 30, enabled: true },
  { key: "cards_ip", category: "fraud", name: "Plusieurs cartes (adresse IP)", description: "Nombre anormal de cartes différentes depuis la même adresse (test de cartes).", kind: "cards_ip", params: { window_min: 60, max: 5 }, points: 35, enabled: true },
  { key: "cards_device", category: "fraud", name: "Plusieurs cartes (appareil)", description: "Plusieurs cartes différentes depuis le même navigateur sur le même réseau.", kind: "cards_device", params: { window_min: 60, max: 4 }, points: 35, enabled: true },
  { key: "emails_ip", category: "fraud", name: "Plusieurs emails (adresse IP)", description: "Nombre anormal d’emails acheteurs depuis la même adresse.", kind: "emails_ip", params: { window_min: 60, max: 8 }, points: 20, enabled: true },
  { key: "ip_country_mismatch", category: "fraud", name: "Pays IP ≠ pays de facturation", description: "Le pays de connexion diffère du pays de facturation déclaré (si la plateforme le fournit).", kind: "ip_country_mismatch", params: {}, points: 15, enabled: true },
];
export async function ensureDefaultRules(tx?: Tx) {
  for (const r of DEFAULT_RULES) await q("insert into risk_rules(key,version,category,name,description,kind,params,points,enabled) values($1,1,$2,$3,$4,$5,$6,$7,$8) on conflict (key,version) do nothing", [r.key, r.category, r.name, r.description, r.kind, JSON.stringify(r.params), r.points, r.enabled], tx);
}
export const activeRules = () => q<Rule>("select * from risk_rules where active order by category,key");

/** Counts over recent checkout attempts. `expr`, `where` are constants from this file, never user input. */
async function attempts(expr: string, where: string, keys: string[], s: Subject, windowMin: number, tx?: Tx) {
  const n = keys.length;
  return num((await q<{ n: string }>(`select count(${expr}) n from checkout_attempts a join payments p on p.id=a.payment_id where ${where} and a.created_at > $${n + 1}::timestamptz - make_interval(mins=>$${n + 2})`, [...keys, iso(s), windowMin], tx))[0].n);
}
type Ev = (p: Record<string, number>, s: Subject, tx?: Tx) => Promise<string | null>;
const iso = (s: Subject) => (s.now ?? new Date()).toISOString();
const EVAL: Record<string, Ev> = {
  async velocity_email(p, s, tx) { if (!s.email) return null; const n = num((await q<{ n: string }>("select count(*) n from payments where customer_email=$1 and created_at > $2::timestamptz - make_interval(mins=>$3)", [s.email, iso(s), p.window_min], tx))[0].n); return n >= p.max ? `${n} paiements en ${p.window_min} min pour le même email` : null; },
  async failures_email(p, s, tx) { if (!s.email) return null; const n = num((await q<{ n: string }>("select count(*) n from payments where customer_email=$1 and status='failed' and updated_at > $2::timestamptz - make_interval(mins=>$3)", [s.email, iso(s), p.window_min], tx))[0].n); return n >= p.max ? `${n} échecs en ${p.window_min} min pour le même email` : null; },
  async failures_org(p, s, tx) { const n = num((await q<{ n: string }>("select count(*) n from payments where org_id=$1 and status='failed' and updated_at > $2::timestamptz - make_interval(mins=>$3)", [s.orgId, iso(s), p.window_min], tx))[0].n); return n >= p.max ? `${n} échecs en ${p.window_min} min chez ce marchand` : null; },
  async amount_outlier(p, s, tx) { if (!s.amount) return null; const r = (await q<{ n: string; a: string }>("select count(*) n, coalesce(avg(amount_minor),0) a from payments where org_id=$1 and id<>$2 and status in ('succeeded','partially_refunded','refunded') and created_at > $3::timestamptz - interval '90 days'", [s.orgId, s.id, iso(s)], tx))[0]; return num(r.n) >= p.min_sample && s.amount > p.multiplier * num(r.a) ? `Montant ${(s.amount / 100).toFixed(2)} DZD > ${p.multiplier}× la moyenne (${(num(r.a) / 100).toFixed(2)} DZD, ${r.n} paiements)` : null; },
  async new_merchant_large(p, s, tx) { if (!s.amount) return null; const r = (await q<{ d: string }>("select extract(epoch from ($2::timestamptz - created_at))/86400 d from organizations where id=$1", [s.orgId, iso(s)], tx))[0]; return r && num(r.d) < p.max_age_days && s.amount >= p.amount_minor ? `Marchand de ${Math.floor(num(r.d))} j avec un montant de ${(s.amount / 100).toFixed(2)} DZD` : null; },
  async refund_rate(p, s, tx) { const r = (await q<{ t: string; f: string }>("select count(*) t, count(*) filter (where refunded_minor>0) f from payments where org_id=$1 and status in ('succeeded','partially_refunded','refunded') and created_at > $2::timestamptz - make_interval(days=>$3)", [s.orgId, iso(s), p.days], tx))[0]; const t = num(r.t); return t >= p.min_tx && (num(r.f) / t) * 100 >= p.pct ? `${r.f}/${t} paiements remboursés (≥ ${p.pct} %)` : null; },
  async dispute_rate(p, s, tx) { const r = (await q<{ t: string; d: string }>("select count(*) t, count(*) filter (where exists (select 1 from disputes d where d.order_id=o.id)) d from orders o where o.org_id=$1 and o.created_at > $2::timestamptz - make_interval(days=>$3)", [s.orgId, iso(s), p.days], tx))[0]; const t = num(r.t); return t >= p.min_orders && (num(r.d) / t) * 100 >= p.pct ? `${r.d}/${t} commandes en litige (≥ ${p.pct} %)` : null; },
  async declared_volume(p, s, tx) {
    const k = (await q<{ est: string | null }>("select answers->>'est_monthly_revenue' est from kyb_cases where org_id=$1", [s.orgId], tx))[0]; const est = Number(k?.est ?? 0) * 100; if (!est) return null;
    const vol = num((await q<{ v: string }>("select coalesce(sum(amount_minor),0) v from payments where org_id=$1 and id<>$2 and status in ('succeeded','partially_refunded','refunded') and created_at > $3::timestamptz - interval '30 days'", [s.orgId, s.id, iso(s)], tx))[0].v) + (s.type === "payment" ? s.amount ?? 0 : 0);
    return vol > p.factor * est ? `Volume 30 j ${(vol / 100).toFixed(0)} DZD > ${p.factor}× le volume déclaré (${(est / 100).toFixed(0)} DZD)` : null; },
  async structuring(p, s, tx) { if (!s.amount) return null; const lo = Math.floor(p.threshold_minor * (1 - p.band_pct / 100)); if (s.amount < lo || s.amount > p.threshold_minor) return null;
    const n = num((await q<{ n: string }>("select count(*) n from payments where org_id=$1 and id<>$2 and amount_minor between $3 and $4 and created_at > $5::timestamptz - make_interval(hours=>$6)", [s.orgId, s.id, lo, p.threshold_minor, iso(s), p.window_h], tx))[0].n) + 1; return n >= p.count ? `${n} paiements entre ${(lo / 100).toFixed(0)} et ${(p.threshold_minor / 100).toFixed(0)} DZD en ${p.window_h} h` : null; },
  async settlement_size(p, s) { return s.amount && s.amount >= p.amount_minor ? `Règlement de ${(s.amount / 100).toFixed(2)} DZD ≥ seuil ${(p.amount_minor / 100).toFixed(0)} DZD` : null; },
  async transfer_large(p, s) { return s.amount && s.amount >= p.amount_minor ? `Virement de ${(s.amount / 100).toFixed(2)} DZD ≥ seuil ${(p.amount_minor / 100).toFixed(0)} DZD` : null; },
  async new_beneficiary_transfer(p, s, tx) { if (!s.amount || s.amount < p.amount_minor) return null; const r = (await q<{ h: string }>("select extract(epoch from ($2::timestamptz - b.created_at))/3600 h from transfers t join beneficiaries b on b.id=t.beneficiary_id where t.id=$1", [s.id, iso(s)], tx))[0]; return r && num(r.h) < p.max_age_hours ? `Bénéficiaire créé il y a ${Math.floor(num(r.h))} h, montant ${(s.amount / 100).toFixed(2)} DZD` : null; },
  async velocity_ip(p, s, tx) { if (!s.net?.ipHash) return null; const n = await attempts("*", "a.ip_hash=$1", [s.net.ipHash], s, p.window_min, tx); return n >= p.max ? `${n} tentatives en ${p.window_min} min depuis la même adresse` : null; },
  async failures_ip(p, s, tx) { if (!s.net?.ipHash) return null; const n = await attempts("*", "a.ip_hash=$1 and a.outcome='failed'", [s.net.ipHash], s, p.window_min, tx); return n >= p.max ? `${n} échecs en ${p.window_min} min depuis la même adresse` : null; },
  async cards_ip(p, s, tx) { if (!s.net?.ipHash) return null; const n = await attempts("distinct a.card_fp", "a.ip_hash=$1", [s.net.ipHash], s, p.window_min, tx); return n >= p.max ? `${n} cartes différentes en ${p.window_min} min depuis la même adresse` : null; },
  async cards_device(p, s, tx) { if (!s.net?.deviceHash || !s.net.netHash) return null; const n = await attempts("distinct a.card_fp", "a.device_hash=$1 and a.ipnet_hash=$2", [s.net.deviceHash, s.net.netHash], s, p.window_min, tx); return n >= p.max ? `${n} cartes différentes en ${p.window_min} min depuis le même appareil et réseau` : null; },
  async emails_ip(p, s, tx) { if (!s.net?.ipHash) return null; const n = await attempts("distinct p.customer_email", "a.ip_hash=$1", [s.net.ipHash], s, p.window_min, tx); return n >= p.max ? `${n} emails différents en ${p.window_min} min depuis la même adresse` : null; },
  async ip_country_mismatch(_p, s) { const ip = s.net?.ipCountry, bill = s.billingCountry; return ip && bill && ip !== bill ? `Connexion depuis ${ip}, facturation ${bill}` : null; },
  async duplicate_identity(_p, s, tx) { const r = await q<{ field_key: string; n: string }>("select a.field_key, count(distinct b.org_id) n from kyb_identifiers a join kyb_identifiers b on b.field_key=a.field_key and b.hash=a.hash and b.org_id<>a.org_id where a.org_id=$1 group by a.field_key", [s.orgId], tx); return r.length ? `Identifiant(s) déjà utilisé(s) par d’autres marchands : ${r.map((x) => `${x.field_key} (${x.n})`).join(", ")}` : null; },
};

const norm = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();
async function listHit(kind: "email" | "org", value: string, list: "allow" | "block", tx?: Tx) {
  return (await q<{ reason: string | null }>("select reason from risk_lists where kind=$1 and value=$2 and list=$3 and (expires_at is null or expires_at>now())", [kind, value, list], tx))[0] ?? null;
}
export async function activeRestriction(orgId: string, kind: "settlement_hold" | "payment_pause", tx?: Tx) {
  return (await q<{ id: string; reason: string }>("select id,reason from risk_restrictions where org_id=$1 and kind=$2 and lifted_at is null and (expires_at is null or expires_at>now()) limit 1", [orgId, kind], tx))[0] ?? null;
}
export type Decision = { score: number; level: "low" | "medium" | "high"; decision: "allow" | "flag" | "review" | "block"; signals: Signal[]; eventId?: string; caseId?: string };

/**
 * Scores a subject. Only explicit human-curated controls (block list, payment pause) produce an adverse decision;
 * statistical signals at most open a manual review and hold settlement. Every non-trivial evaluation is stored with its explanation.
 */
export async function evaluate(s: Subject, tx?: Tx): Promise<Decision> {
  const signals: Signal[] = []; let decision: Decision["decision"] = "allow"; let forced = false;
  const email = norm(s.email);
  const block = (email && (await listHit("email", email, "block", tx))) || (await listHit("org", s.orgId, "block", tx));
  if (block) { signals.push({ rule: "blocklist", version: 0, category: "fraud", points: 100, detail: `Liste de blocage${block.reason ? ` : ${block.reason}` : ""}` }); decision = "block"; forced = true; }
  if (!forced && s.type === "payment") { const pause = await activeRestriction(s.orgId, "payment_pause", tx); if (pause) { signals.push({ rule: "payment_pause", version: 0, category: "fraud", points: 100, detail: `Restriction temporaire : ${pause.reason}` }); decision = "block"; forced = true; } }
  const allowed = !forced && ((email && (await listHit("email", email, "allow", tx))) || (await listHit("org", s.orgId, "allow", tx)));
  if (!forced && !allowed) {
    for (const r of await q<Rule>("select * from risk_rules where active and enabled", [], tx)) {
      if (!APPLIES[r.kind]?.includes(s.type)) continue;
      const detail = await EVAL[r.kind](r.params, s, tx);
      if (detail) signals.push({ rule: r.key, version: r.version, category: r.category, points: r.points, detail });
    }
  }
  const score = Math.min(100, signals.reduce((a, x) => a + x.points, 0));
  const level: Decision["level"] = score >= LEVELS.high ? "high" : score >= LEVELS.medium ? "medium" : "low";
  if (!forced) decision = allowed ? "allow" : level === "high" ? "review" : level === "medium" ? "flag" : "allow";
  const out: Decision = { score, level, decision, signals };
  if (signals.length || allowed) {
    const sig = allowed ? [{ rule: "allowlist", version: 0, category: "fraud", points: 0, detail: "Liste d’autorisation : évaluation ignorée" }] : signals;
    out.eventId = (await q<{ id: string }>("insert into risk_events(subject_type,subject_id,org_id,score,level,decision,signals) values($1,$2,$3,$4,$5,$6,$7) returning id", [s.type, s.id, s.orgId, score, level, decision, JSON.stringify(sig)], tx))[0].id;
    if (decision === "review") {
      const cat = signals.some((x) => x.category === "aml") ? "aml" : signals.some((x) => x.category === "kyb") ? "kyb" : "fraud";
      const c = await q<{ id: string }>("insert into risk_cases(event_id,org_id,category,subject_type,subject_id) values($1,$2,$3,$4,$5) on conflict do nothing returning id", [out.eventId, s.orgId, cat, s.type, s.id], tx);
      out.caseId = c[0]?.id;
    }
  }
  return out;
}

export async function purgeCheckoutAttempts() { await q("delete from checkout_attempts where created_at < now() - make_interval(days=>$1)", [ATTEMPT_RETENTION_DAYS]); }

// ---------- holds ----------
/** True when settlement must wait: open case on the payment/settlement, or an active org-level hold. */
export async function settlementHeld(orgId: string, ids: { paymentId?: string; settlementId?: string; transferId?: string }, tx?: Tx) {
  if (await activeRestriction(orgId, "settlement_hold", tx)) return true;
  const subj = [ids.paymentId && ["payment", ids.paymentId], ids.settlementId && ["settlement", ids.settlementId], ids.transferId && ["transfer", ids.transferId]].filter(Boolean) as string[][];
  for (const [t, id] of subj) if ((await q("select 1 from risk_cases where subject_type=$1 and subject_id=$2 and status in ('open','in_review','escalated')", [t, id], tx)).length) return true;
  return false;
}

// ---------- case workflow ----------
export type CaseStatus = "open" | "in_review" | "false_positive" | "confirmed" | "escalated";
export async function takeCase(actor: Actor, id: string) {
  const r = await q("update risk_cases set status='in_review', assigned_to=$2 where id=$1 and status='open' returning id", [id, actor.id]);
  if (!r.length) throw new Error("Dossier non disponible"); await audit({ actorId: actor.id, role: actor.role, action: "risk.case_taken", resource: "risk_case", resourceId: id });
}
export async function resolveCase(actor: Actor, id: string, outcome: "false_positive" | "confirmed" | "escalated", note: string, strRef?: string) {
  if (note.trim().length < 5) throw new Error("Une justification d’au moins 5 caractères est requise");
  await withTx(async (tx) => {
    const c = (await q<{ status: string; event_id: string | null }>("select status,event_id from risk_cases where id=$1 for update", [id], tx))[0];
    if (!c) throw new Error("Dossier introuvable");
    if (!["open", "in_review", "escalated"].includes(c.status)) throw new Error("Dossier déjà clos");
    if (c.status === "escalated" && outcome === "escalated") throw new Error("Déjà escaladé");
    await q("update risk_cases set status=$2, note=$3, str_reference=coalesce($4,str_reference), resolved_by=$5, resolved_at = case when $2='escalated' then null else now() end where id=$1", [id, outcome, note.trim(), strRef?.trim() || null, actor.id], tx);
    if (outcome !== "escalated" && c.event_id) {
      const sig = (await q<{ signals: Signal[] }>("select signals from risk_events where id=$1", [c.event_id], tx))[0]?.signals ?? [];
      for (const x of sig) if (x.version > 0) await q("insert into risk_feedback(case_id,rule_key,rule_version,outcome) values($1,$2,$3,$4)", [id, x.rule, x.version, outcome === "confirmed" ? "confirmed" : "false_positive"], tx);
    }
    await audit({ actorId: actor.id, role: actor.role, action: `risk.case_${outcome}`, resource: "risk_case", resourceId: id, meta: { strRef: strRef ? "set" : undefined } }, tx);
  });
}

// ---------- rules & lists ----------
/** Rule edits are copy-on-write: events keep the exact version that scored them. */
export async function updateRule(actor: Actor, key: string, ch: { points?: number; params?: Record<string, number>; enabled?: boolean }) {
  return withTx(async (tx) => {
    const cur = (await q<Rule>("select * from risk_rules where key=$1 and active for update", [key], tx))[0]; if (!cur) throw new Error("Règle introuvable");
    const points = ch.points ?? cur.points; if (!Number.isInteger(points) || points < 0 || points > 100) throw new Error("Points invalides (0-100)");
    const params = { ...cur.params }; for (const [k, v] of Object.entries(ch.params ?? {})) { if (!(k in cur.params)) throw new Error(`Paramètre inconnu : ${k}`); if (!Number.isFinite(v) || v < 0) throw new Error(`Valeur invalide : ${k}`); params[k] = v; }
    const v = cur.version + 1;
    await q("update risk_rules set active=false where id=$1", [cur.id], tx);
    await q("insert into risk_rules(key,version,category,name,description,kind,params,points,enabled,created_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", [key, v, cur.category, cur.name, cur.description, cur.kind, JSON.stringify(params), points, ch.enabled ?? cur.enabled, actor.id], tx);
    await audit({ actorId: actor.id, role: actor.role, action: "risk.rule_updated", resource: "risk_rule", resourceId: `${key}@${v}`, meta: { points, enabled: ch.enabled ?? cur.enabled } }, tx);
    return v;
  });
}
export async function addListEntry(actor: Actor, kind: "email" | "org", value: string, list: "allow" | "block", reason: string, days?: number) {
  const v = kind === "email" ? norm(value) : value.trim(); if (!v || v.length > 200) throw new Error("Valeur invalide");
  if (kind === "org" && !/^[0-9a-f-]{36}$/.test(v)) throw new Error("Identifiant marchand invalide");
  if (reason.trim().length < 3) throw new Error("Motif requis");
  const r = await q("insert into risk_lists(kind,value,list,reason,created_by,expires_at) values($1,$2,$3,$4,$5, case when $6::int is null then null else now()+make_interval(days=>$6::int) end) on conflict (kind,value,list) do nothing returning id", [kind, v, list, reason.trim(), actor.id, days ?? null]);
  if (!r.length) throw new Error("Entrée déjà présente");
  await audit({ actorId: actor.id, role: actor.role, action: `risk.list_${list}_added`, resource: "risk_list", resourceId: `${kind}:${kind === "email" ? "***" : v}` });
}
export async function removeListEntry(actor: Actor, id: string) {
  const r = await q("delete from risk_lists where id=$1 returning id", [id]); if (!r.length) throw new Error("Entrée introuvable");
  await audit({ actorId: actor.id, role: actor.role, action: "risk.list_removed", resource: "risk_list", resourceId: id });
}
export async function addRestriction(actor: Actor, orgId: string, kind: "settlement_hold" | "payment_pause", reason: string, days?: number) {
  if (reason.trim().length < 5) throw new Error("Motif requis (5 caractères min.)");
  if (!(await q("select 1 from organizations where id=$1", [orgId])).length) throw new Error("Marchand introuvable");
  if (await activeRestriction(orgId, kind)) throw new Error("Restriction déjà active");
  const id = (await q<{ id: string }>("insert into risk_restrictions(org_id,kind,reason,expires_at,created_by) values($1,$2,$3, case when $4::int is null then null else now()+make_interval(days=>$4::int) end,$5) returning id", [orgId, kind, reason.trim(), days ?? null, actor.id]))[0].id;
  await audit({ actorId: actor.id, role: actor.role, action: "risk.restriction_added", resource: "organization", resourceId: orgId, meta: { kind, days } }); return id;
}
export async function liftRestriction(actor: Actor, id: string) {
  const r = await q("update risk_restrictions set lifted_at=now(), lifted_by=$2 where id=$1 and lifted_at is null returning id", [id, actor.id]); if (!r.length) throw new Error("Restriction introuvable");
  await audit({ actorId: actor.id, role: actor.role, action: "risk.restriction_lifted", resource: "risk_restriction", resourceId: id });
}
export const ruleStats = () => q<{ rule_key: string; rule_version: number; confirmed: string; fp: string }>("select rule_key,rule_version, count(*) filter (where outcome='confirmed') confirmed, count(*) filter (where outcome='false_positive') fp from risk_feedback group by 1,2");
