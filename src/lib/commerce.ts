import { randomBytes } from "node:crypto";
import { q, withTx, num, type Tx } from "./db";
import { audit } from "./audit";
import { createPayment } from "./payments";

type Actor = { id: string; role: string };
export const CATEGORIES = ["physical", "electronics", "digital", "service"] as const;
const MIN = 100; // 1.00 DZD in minor units
const cat = (c?: string) => ((CATEGORIES as readonly string[]).includes(c ?? "") ? (c as string) : "physical");
const text = (s: unknown, max: number, min = 1) => { const v = String(s ?? "").trim(); if (v.length < min || v.length > max) throw new Error(`Texte invalide (${min}-${max} caractères)`); return v; };
export const toMinor = (v: unknown) => { const n = Math.round(parseFloat(String(v).replace(",", ".")) * 100); if (!Number.isFinite(n) || n < MIN || n > 1_000_000_000) throw new Error("Montant invalide (minimum 1,00 DZD)"); return n; };

// ---------- products & prices ----------
export async function createProduct(orgId: string, a: Actor, i: { name: string; description?: string; category?: string }) {
  const id = (await q<{ id: string }>("insert into products(org_id,name,description,category) values($1,$2,$3,$4) returning id", [orgId, text(i.name, 120, 2), i.description ? text(i.description, 500) : null, cat(i.category)]))[0].id;
  await audit({ actorId: a.id, role: a.role, action: "product.created", resource: "product", resourceId: id });
  return id;
}
/** Prices are immutable: change a price by creating a new one and archiving the old (existing links/subscriptions keep theirs). */
export async function createPrice(orgId: string, a: Actor, i: { productId: string; amountMinor: number; type: "one_time" | "recurring"; interval?: string; intervalCount?: number; trialDays?: number; nickname?: string }) {
  const p = await q("select 1 from products where id=$1 and org_id=$2 and active", [i.productId, orgId]); if (!p.length) throw new Error("Produit introuvable");
  if (!Number.isInteger(i.amountMinor) || i.amountMinor < MIN) throw new Error("Montant invalide");
  if (i.type === "recurring" && !["week", "month", "year"].includes(i.interval ?? "")) throw new Error("Intervalle invalide");
  const id = (await q<{ id: string }>("insert into prices(org_id,product_id,nickname,amount_minor,type,interval,interval_count,trial_days) values($1,$2,$3,$4,$5,$6,$7,$8) returning id",
    [orgId, i.productId, i.nickname ? text(i.nickname, 60) : null, i.amountMinor, i.type, i.type === "recurring" ? i.interval : null, i.type === "recurring" ? Math.min(12, Math.max(1, i.intervalCount ?? 1)) : 1, i.type === "recurring" ? Math.min(365, Math.max(0, i.trialDays ?? 0)) : 0]))[0].id;
  await audit({ actorId: a.id, role: a.role, action: "price.created", resource: "price", resourceId: id });
  return id;
}
export async function archive(orgId: string, a: Actor, table: "products" | "prices" | "payment_links" | "coupons", id: string) {
  const r = await q(`update ${table} set active=false where id=$1 and org_id=$2 returning id`, [id, orgId]); // table is a closed union, never user input
  if (!r.length) throw new Error("Introuvable");
  await audit({ actorId: a.id, role: a.role, action: `${table}.archived`, resource: table, resourceId: id });
}

// ---------- coupons ----------
export async function createCoupon(orgId: string, a: Actor, i: { code: string; percent?: number; amountMinor?: number; max?: number; days?: number }) {
  const code = text(i.code, 30, 3).toUpperCase(); if (!/^[A-Z0-9_-]+$/.test(code)) throw new Error("Code invalide (A-Z, 0-9, - _)");
  if ((i.percent ? 1 : 0) + (i.amountMinor ? 1 : 0) !== 1) throw new Error("Choisissez un pourcentage OU un montant");
  if (i.percent && (i.percent < 1 || i.percent > 100)) throw new Error("Pourcentage invalide");
  const r = await q<{ id: string }>("insert into coupons(org_id,code,percent_off,amount_off_minor,max_redemptions,expires_at) values($1,$2,$3,$4,$5, case when $6::int is null then null else now()+make_interval(days=>$6::int) end) on conflict (org_id,code) do nothing returning id",
    [orgId, code, i.percent ?? null, i.amountMinor ?? null, i.max ?? null, i.days ?? null]);
  if (!r[0]) throw new Error("Ce code existe déjà");
  await audit({ actorId: a.id, role: a.role, action: "coupon.created", resource: "coupon", resourceId: r[0].id });
  return r[0].id;
}
/** Atomic: reserves one redemption (limit enforced in SQL). Abandoned checkouts keep their reservation (conservative). */
export async function redeemCoupon(orgId: string, code: string, subtotal: number, tx: Tx): Promise<{ id: string; discount: number }> {
  const r = (await q<{ id: string; percent_off: number | null; amount_off_minor: string | null }>(
    `update coupons set redeemed=redeemed+1 where org_id=$1 and code=$2 and active and (expires_at is null or expires_at>now()) and (max_redemptions is null or redeemed<max_redemptions) returning id,percent_off,amount_off_minor`, [orgId, code.trim().toUpperCase()], tx))[0];
  if (!r) throw new Error("Code promo invalide, expiré ou épuisé");
  const d = r.percent_off ? Math.floor((subtotal * r.percent_off) / 100) : Math.min(num(r.amount_off_minor), subtotal);
  return { id: r.id, discount: d };
}

// ---------- payment links ----------
const slug = () => randomBytes(9).toString("base64url");
export type LinkInput = { type: "fixed" | "product"; amountMinor?: number; priceId?: string; quantity?: number; description?: string; category?: string; reusable?: boolean; maxUses?: number; expiresInDays?: number; requireEmail?: boolean };
export async function createLink(orgId: string, a: Actor, i: LinkInput) {
  let price: { id: string; type: string } | undefined;
  if (i.type === "product") { price = (await q<{ id: string; type: string }>("select id,type from prices where id=$1 and org_id=$2 and active", [i.priceId, orgId]))[0]; if (!price) throw new Error("Prix introuvable"); if (price.type !== "one_time") throw new Error("Les liens n’acceptent que les prix ponctuels (utilisez un abonnement)"); }
  else if (!Number.isInteger(i.amountMinor) || (i.amountMinor ?? 0) < MIN) throw new Error("Montant invalide");
  const maxUses = i.reusable === false ? 1 : i.maxUses || null;
  const r = await q<{ id: string; slug: string }>(
    `insert into payment_links(org_id,slug,type,amount_minor,price_id,quantity,description,category,reusable,max_uses,expires_at,require_email,created_by)
     values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, case when $11::int is null then null else now()+make_interval(days=>$11::int) end,$12,$13) returning id,slug`,
    [orgId, slug(), i.type, i.type === "fixed" ? i.amountMinor : null, price?.id ?? null, Math.min(1000, Math.max(1, i.quantity ?? 1)), i.description ? text(i.description, 200) : null, cat(i.category), i.reusable !== false, maxUses, i.expiresInDays || null, i.requireEmail !== false, a.id]);
  await audit({ actorId: a.id, role: a.role, action: "payment_link.created", resource: "payment_link", resourceId: r[0].id });
  return r[0];
}
export type LinkView = { id: string; org_id: string; slug: string; type: string; amount_minor: string | null; price_id: string | null; quantity: number; description: string | null; category: string; reusable: boolean; max_uses: number | null; uses: number; expires_at: string | null; require_email: boolean; active: boolean; org: string; unit: string | null; product: string | null };
export async function getLink(slugV: string): Promise<LinkView | null> {
  if (!/^[\w-]{6,20}$/.test(slugV)) return null;
  return (await q<LinkView>("select l.*,o.name org,p.amount_minor unit,pr.name product from payment_links l join organizations o on o.id=l.org_id left join prices p on p.id=l.price_id left join products pr on pr.id=p.product_id where l.slug=$1", [slugV]))[0] ?? null;
}
export const linkState = (l: Pick<LinkView, "active" | "uses" | "max_uses" | "expires_at">, now = new Date()) =>
  !l.active ? "inactive" : l.expires_at && new Date(l.expires_at) < now ? "expired" : l.max_uses !== null && l.uses >= l.max_uses ? "exhausted" : "ok";
export const linkAmount = (l: Pick<LinkView, "type" | "amount_minor" | "unit" | "quantity">) => (l.type === "fixed" ? num(l.amount_minor) : num(l.unit) * l.quantity);
export const countView = (id: string) => q("update payment_links set views=views+1 where id=$1", [id]);

const hits = new Map<string, { n: number; t: number }>();
/** Creates the payment for a link visit. The amount is always derived server-side from the link/price, never from the browser. */
export async function startLinkCheckout(slugV: string, i: { email?: string; name?: string; coupon?: string }) {
  const k = `l:${slugV}`, now = Date.now(), h = hits.get(k);
  if (!h || now - h.t > 60_000) hits.set(k, { n: 1, t: now }); else if (++h.n > 30) throw new Error("Trop de tentatives, réessayez dans une minute");
  const l = await getLink(slugV); if (!l) throw new Error("Lien introuvable");
  const st = linkState(l); if (st !== "ok") throw new Error(st === "exhausted" ? "Ce lien a déjà été utilisé" : st === "expired" ? "Ce lien a expiré" : "Ce lien n’est plus actif");
  const email = (i.email ?? "").trim().toLowerCase();
  if (l.require_email && !/^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/.test(email)) throw new Error("Email requis");
  const subtotal = linkAmount(l);
  return withTx(async (tx) => {
    let total = subtotal, couponId: string | undefined;
    if (i.coupon?.trim()) { const c = await redeemCoupon(l.org_id, i.coupon, subtotal, tx); total = subtotal - c.discount; couponId = c.id; }
    if (total < MIN) throw new Error("Montant après réduction trop faible");
    const desc = [l.product ?? l.description, l.quantity > 1 ? `× ${l.quantity}` : null].filter(Boolean).join(" ") || "Paiement";
    return createPayment(l.org_id, { amount: total, description: desc.slice(0, 200), email: email || undefined, category: l.category, linkId: l.id, couponId }, tx);
  });
}
export const linkStats = (orgId: string) => q<{ id: string; revenue: string; paid: string; created: string }>(
  "select l.id, coalesce(sum(p.amount_minor) filter (where p.status in ('succeeded','partially_refunded','refunded')),0) revenue, count(p.id) filter (where p.status in ('succeeded','partially_refunded','refunded')) paid, count(p.id) created from payment_links l left join payments p on p.link_id=l.id where l.org_id=$1 group by l.id", [orgId]);
