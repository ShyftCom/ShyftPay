import { randomBytes } from "node:crypto";
import { q, withTx } from "./db";
import { audit } from "./audit";
import { hashPassword } from "./auth-hash";
import { sendVerification } from "./authmail";
import { emailTo } from "./notify";
import { maskedLabel } from "./cardmeta";

export class CustomerError extends Error {}
const fail = (m: string): never => { throw new CustomerError(m); };
export const MAX_SAVED = 10;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const savedCardsEnabled = () => process.env.SAVED_CARDS !== "0";

/** Customer = a buyer with an account (kind 'customer', no organisation). Email verification gates anything that reveals history or reuses stored methods, so pre-registering someone else's email gains nothing. */
export async function createCustomer(i: { email: string; name: string; password: string; lang?: string }) {
  const email = i.email.trim().toLowerCase(), name = i.name.trim();
  if (!EMAIL.test(email) || email.length > 254) fail("Email invalide");
  if (name.length < 2 || name.length > 100) fail("Nom invalide");
  if (i.password.length < 10 || i.password.length > 200) fail("Mot de passe : 10 caractères minimum");
  if ((await q("select 1 from users where lower(email)=$1", [email])).length) fail("Un compte existe déjà avec cet email : connectez-vous");
  const h = await hashPassword(i.password);
  const uid = await withTx(async (tx) => {
    const u = (await q<{ id: string }>("insert into users(email,name,password_hash,kind,role,lang) values($1,$2,$3,'customer','customer',$4) returning id", [email, name, h, ["fr", "en", "ar"].includes(i.lang ?? "") ? i.lang : "fr"], tx))[0].id;
    await audit({ actorId: u, role: "customer", action: "customer.registered", resource: "user", resourceId: u }, tx); return u;
  });
  await sendVerification(uid); return uid;
}
export const emailExists = async (email: string) => (await q("select 1 from users where lower(email)=$1", [email.trim().toLowerCase()])).length > 0;
export const isVerified = async (userId: string) => !!(await q<{ v: string | null }>("select email_verified_at v from users where id=$1", [userId]))[0]?.v;

/** Saves the card used by a SUCCEEDED payment as a vault token (sandbox token here; with a real provider this is the provider's token). Only brand/last4/expiry/fingerprint exist on our side. */
export async function saveCardFromPayment(userId: string, paymentId: string, consent: boolean) {
  if (!savedCardsEnabled()) fail("Enregistrement de cartes indisponible");
  if (!consent) fail("Consentement requis pour enregistrer la carte");
  const p = (await q<{ status: string; card_brand: string; card_last4: string; card_exp_month: number; card_exp_year: number; card_fingerprint: string; customer_user_id: string | null }>("select status,card_brand,card_last4,card_exp_month,card_exp_year,card_fingerprint,customer_user_id from payments where id=$1", [paymentId]))[0];
  if (!p || p.customer_user_id !== userId || p.status !== "succeeded" || !p.card_last4 || !p.card_exp_month || !p.card_exp_year || !p.card_fingerprint) fail("Carte non enregistrable");
  const now = new Date(); if (p.card_exp_year < now.getUTCFullYear() || (p.card_exp_year === now.getUTCFullYear() && p.card_exp_month < now.getUTCMonth() + 1)) fail("Carte expirée");
  const r = await withTx(async (tx) => {
    if (Number((await q<{ n: string }>("select count(*) n from payment_methods where user_id=$1 and deleted_at is null", [userId], tx))[0].n) >= MAX_SAVED) fail(`Maximum ${MAX_SAVED} cartes enregistrées`);
    const ins = await q<{ id: string }>("insert into payment_methods(user_id,provider_token,brand,last4,exp_month,exp_year,fingerprint,sandbox_outcome,consent_at) values($1,$2,$3,$4,$5,$6,$7,'succeeded',now()) on conflict (user_id,fingerprint) where deleted_at is null do nothing returning id", [userId, `pm_sbx_${randomBytes(24).toString("hex")}`, p.card_brand, p.card_last4, p.card_exp_month, p.card_exp_year, p.card_fingerprint], tx);
    if (ins[0]) await audit({ actorId: userId, role: "customer", action: "payment_method.saved", resource: "payment_method", resourceId: ins[0].id, meta: { brand: p.card_brand, last4: p.card_last4 } }, tx);
    return ins[0]?.id ?? null;
  });
  if (r) { const u = (await q<{ email: string; name: string; lang: string }>("select email,name,lang from users where id=$1", [userId]))[0]; await emailTo({ to: u.email, template: "payment_method_saved", lang: u.lang, data: { name: u.name, method: maskedLabel(p.card_brand, p.card_last4) }, url: "/account", dedupeKey: `pmsaved:${r}` }); }
  return r;
}
export type SavedMethod = { id: string; brand: string; last4: string; exp_month: number; exp_year: number; created_at: string };
export const listMethods = (userId: string) => q<SavedMethod>("select id,brand,last4,exp_month,exp_year,created_at from payment_methods where user_id=$1 and deleted_at is null order by created_at desc", [userId]);
/** Soft delete: the token is unusable immediately and the row is kept for the audit trail. */
export async function removeMethod(userId: string, id: string) {
  const r = await q("update payment_methods set deleted_at=now() where id=$1 and user_id=$2 and deleted_at is null returning id", [id, userId]); if (!r.length) fail("Carte introuvable");
  await audit({ actorId: userId, role: "customer", action: "payment_method.removed", resource: "payment_method", resourceId: id });
}
/** Orders/payments of this customer: linked to the account, or (only once the email is verified) made earlier as a guest with the same address. */
export async function customerPayments(userId: string, email: string, verified: boolean) {
  return q<{ id: string; amount_minor: string; currency: string; status: string; description: string | null; org: string; created_at: string; card_brand: string | null; card_last4: string | null; token: string | null }>(
    "select p.id,p.amount_minor,p.currency,p.status,p.description,o.name org,p.created_at,p.card_brand,p.card_last4,(select access_token from orders where payment_id=p.id) token from payments p join organizations o on o.id=p.org_id where p.status not in ('requires_payment_method') and (p.customer_user_id=$1 or ($3::boolean and lower(p.customer_email)=lower($2))) order by p.created_at desc limit 100", [userId, email, verified]);
}
