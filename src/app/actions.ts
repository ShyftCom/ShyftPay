"use server";
import { clientIp, netContext } from "@/lib/netsignals";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { headers } from "next/headers";
import { z } from "zod";
import { q, withTx } from "@/lib/db";
import { createSession, destroySession, hashPassword, requireUser, requireStepUp, throttle, verifyPassword, getPending, getUser, currentSid } from "@/lib/auth";
import { verifyTotp, hashCode, newSecret, otpauth, newRecoveryCodes } from "@/lib/totp";
import { encrypt, decrypt } from "@/lib/crypto";
import { LANGS } from "@/lib/i18n";
import { safeNext } from "@/lib/redirect";
import { notifyUser } from "@/lib/notify";
import { sendVerification } from "@/lib/authmail";
import { audit } from "@/lib/audit";
import { can } from "@/lib/rbac";
import { completeAuth, confirmPayment, confirmSaved, createPayment, refundPayment } from "@/lib/payments";

const clean = (s: string) => encodeURIComponent(s);

export async function login(fd: FormData) {
  const p = z.object({ email: z.string().email(), password: z.string().min(1) }).safeParse(Object.fromEntries(fd));
  if (!p.success) redirect("/login?e=Identifiants invalides");
  const ip = (await headers()).get("x-forwarded-for") ?? "local";
  if (!(await throttle(`${ip}:${p.data.email.toLowerCase()}`))) redirect("/login?e=Trop de tentatives, réessayez plus tard");
  const u = (await q<{ id: string; password_hash: string; kind: string; role: string }>("select id,password_hash,kind,role from users where email=$1 and disabled_at is null", [p.data.email.toLowerCase()]))[0];
  const ok = u ? await verifyPassword(u.password_hash, p.data.password) : (await verifyPassword("$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21l$ZHVtbXlkdW1teWR1bW15ZHVtbXlkdW1teQ", "x"), false);
  if (!u || !ok) { await audit({ action: "auth.login_failed", meta: { email: p.data.email } }); redirect("/login?e=Identifiants invalides"); }
  const mfa = (await q<{ totp_enabled: boolean }>("select totp_enabled from users where id=$1", [u.id]))[0].totp_enabled;
  await createSession(u.id, !mfa);
  await audit({ actorId: u.id, role: u.role, action: mfa ? "auth.password_ok_mfa_pending" : "auth.login" });
  if (!mfa) await notifyUser(u.id, { category: "security", template: "new_login", data: { when: new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC" }, url: "/security", inApp: { title: "Nouvelle connexion" } });
  redirect(mfa ? "/login/mfa" : u.kind === "staff" ? "/admin" : u.kind === "customer" ? "/account" : "/dashboard");
}
export async function logout() { await destroySession(); redirect("/"); }

export async function register(fd: FormData) {
  const p = z.object({ name: z.string().min(2).max(100), business: z.string().min(2).max(120), email: z.string().email(), password: z.string().min(10, "Mot de passe: 10 caractères minimum") }).safeParse(Object.fromEntries(fd));
  if (!p.success) redirect(`/register?e=${clean(p.error.issues[0].message)}`);
  const exists = await q("select 1 from users where email=$1", [p.data.email.toLowerCase()]);
  if (exists.length) redirect("/register?e=Un compte existe déjà avec cet email");
  const h = await hashPassword(p.data.password);
  const uid = await withTx(async (tx) => {
    const org = (await q<{ id: string }>("insert into organizations(name,status) values($1,'draft') returning id", [p.data.business], tx))[0].id;
    const u = (await q<{ id: string }>("insert into users(email,name,password_hash,kind,role,org_id) values($1,$2,$3,'merchant','owner',$4) returning id", [p.data.email.toLowerCase(), p.data.name, h, org], tx))[0].id;
    await audit({ actorId: u, role: "owner", action: "merchant.registered", resource: "organization", resourceId: org }, tx);
    return u;
  });
  await createSession(uid);
  await sendVerification(uid);
  redirect("/dashboard");
}

export async function newPayment(fd: FormData) {
  const u = await requireUser("merchant", "payments:create");
  const amount = Math.round(parseFloat(String(fd.get("amount")).replace(",", ".")) * 100);
  const id = await createPayment(u.org_id!, { amount, description: String(fd.get("description") ?? "").slice(0, 200), email: String(fd.get("email") ?? "") || undefined, category: String(fd.get("category") ?? "physical") });
  await audit({ actorId: u.id, role: u.role, action: "payment.created", resource: "payment", resourceId: id });
  redirect(`/dashboard/payments?link=${id}`);
}

/** Card checkout. The PAN/CVC/name only live in this request's memory: they are never logged, never put in a URL, never persisted (only brand, last 4, expiry and a keyed fingerprint are). Errors are generic and never echo input.
 *  "Save my card" (customer accounts): after a SUCCEEDED payment the card is stored as a vault token; guests create a customer account in the same step. Saved cards are only usable by their verified-email owner. */
export async function pay(id: string, fd: FormData) {
  let to = fd.get("embed") === "1" ? `/embed/pay/${id}` : `/pay/${id}`; // embed=1: hosted card fields inside a merchant iframe (see /embed/pay/[id])
  try {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error("Paiement introuvable");
    const hd = await headers(); const ip = clientIp(hd); const net = netContext(hd);
    if (!(await throttle(`card:${id}`, 6, 15 * 60_000)) || !(await throttle(`cardip:${ip}`, 30, 3_600_000))) throw new Error("Trop de tentatives, réessayez plus tard");
    const me = await getUser(); const cust = me?.kind === "customer" ? me : null; const pm = String(fd.get("pm") ?? "");
    const { CardError, SCHEMES } = await import("@/lib/cardmeta"); const C = await import("@/lib/customer");
    let status: string; let saved: "1" | "0" | null = null;
    if (pm) {
      if (!cust) throw new C.CustomerError("Connectez-vous pour utiliser une carte enregistrée");
      if (!(await C.isVerified(cust.id))) throw new C.CustomerError("Vérifiez votre email pour utiliser vos cartes enregistrées");
      status = await confirmSaved(id, cust.id, pm, net);
    } else {
      const exp = String(fd.get("exp") ?? "").split("/").map((x) => x.trim()); const scheme = String(fd.get("scheme") ?? "");
      if (!(SCHEMES as string[]).includes(scheme)) throw new CardError("Type de carte invalide");
      const email = String(fd.get("email") ?? "").trim(), name = String(fd.get("name") ?? ""), wantSave = fd.get("save") === "on" && C.savedCardsEnabled() && (!me || !!cust), password = String(fd.get("password") ?? "");
      if (wantSave) {
        if (fd.get("consent") !== "on") throw new C.CustomerError("Consentement requis pour enregistrer la carte");
        if (!cust) { if (password.length < 10) throw new C.CustomerError("Mot de passe : 10 caractères minimum"); if (await C.emailExists(email)) throw new C.CustomerError("Un compte existe déjà avec cet email : connectez-vous pour enregistrer votre carte"); }
      }
      status = await confirmPayment(id, { pan: String(fd.get("pan") ?? ""), expMonth: Number(exp[0]), expYear: Number(exp[1]), cvc: String(fd.get("cvc") ?? ""), scheme: scheme as "cib", name, email, country: String(fd.get("country") ?? ""), postal: String(fd.get("postal") ?? "") }, { userId: cust?.id, net });
      if (wantSave) {
        saved = "0";
        if (status === "succeeded") { try {
          let uid = cust?.id; if (!uid) { uid = await C.createCustomer({ email, name, password, lang: await getLangSafe() }); await q("update payments set customer_user_id=$2 where id=$1 and customer_user_id is null", [id, uid]); await createSession(uid); }
          await C.saveCardFromPayment(uid, id, true); saved = "1";
        } catch { saved = "0"; } }
      }
    }
    to += `?s=${status}${saved ? `&saved=${saved}` : ""}`;
  } catch (e) { const known = e instanceof Error && (e.constructor.name === "CustomerError" || /^(Sandbox|Trop|Ce |Cette |Paiement introuvable|Numéro|Carte|Date|Code|Type de carte|Moyen)/.test(e.message)); to += `?err=${clean(known ? e.message : "Paiement impossible")}`; }
  redirect(to);
}
const getLangSafe = async () => { try { const { getLang } = await import("@/lib/i18n"); return await getLang(); } catch { return "fr"; } };
export async function authDecision(id: string, approve: boolean) {
  let s = "failed"; try { s = await completeAuth(id, approve); } catch { /* already resolved */ }
  redirect(`/pay/${id}?s=${s}`);
}

export async function refund(id: string, fd: FormData) {
  const u = await requireUser("merchant", "payments:refund"); await requireStepUp(u);
  const amount = Math.round(parseFloat(String(fd.get("amount")).replace(",", ".")) * 100);
  let msg = "Remboursement effectué";
  try { await refundPayment(u, id, amount, String(fd.get("reason") ?? "").slice(0, 200), String(fd.get("idem"))); }
  catch (e) { msg = (e as Error).message; }
  redirect(`/dashboard/payments?m=${clean(msg)}`);
}

export async function toggleFlag(key: string) {
  const u = await requireUser("staff", "flags:manage"); await requireStepUp(u);
  const f = (await q<{ locked: boolean }>("select locked from feature_flags where key=$1", [key]))[0];
  if (!f || f.locked) { await audit({ actorId: u.id, role: u.role, action: "flag.toggle_denied", resource: "flag", resourceId: key }); redirect("/admin/flags"); }
  await q("update feature_flags set enabled = not enabled where key=$1", [key]);
  await audit({ actorId: u.id, role: u.role, action: "flag.toggled", resource: "flag", resourceId: key });
  redirect("/admin/flags");
}

// ---------- buyer protection ----------
import { addShipment, recordShipmentEvent, openDispute, addDisputeMessage, resolveDispute, requestSettlement, confirmSettlement, accelerateProtection, SHIP_STATUSES, type ShipStatus } from "@/lib/protection";
import { randomUUID } from "node:crypto";

async function run(back: string, fn: () => Promise<unknown>, ok: string) {
  let m = ok; try { await fn(); } catch (e) { m = (e as Error).message; }
  redirect(`${back}${back.includes("?") ? "&" : "?"}m=${clean(m)}`);
}
export async function shipOrder(orderId: string, fd: FormData) {
  const u = await requireUser("merchant", "orders:manage");
  await run(`/dashboard/orders/${orderId}`, () => addShipment(u, orderId, String(fd.get("carrier")), String(fd.get("tracking")).trim()), "Expédition enregistrée");
}
export async function simulateCarrier(shipmentId: string, orderId: string, status: string) {
  const u = await requireUser("staff", "sandbox:tools");
  await run("/admin/orders", async () => {
    if (!SHIP_STATUSES.includes(status as ShipStatus)) throw new Error("Statut invalide");
    await recordShipmentEvent(shipmentId, randomUUID(), status as ShipStatus, "sandbox-carrier");
    await audit({ actorId: u.id, role: u.role, action: "sandbox.carrier_event", resource: "order", resourceId: orderId, meta: { status } });
  }, "Événement transporteur (sandbox) enregistré");
}
export async function accelerate(orderId: string) {
  const u = await requireUser("staff", "sandbox:tools");
  await run("/admin/orders", () => accelerateProtection(u, orderId), "Période de protection écoulée (sandbox)");
}
export async function customerDispute(token: string, fd: FormData) {
  await run(`/track/${token}`, () => openDispute(token, String(fd.get("category")), String(fd.get("description") ?? "")), "Litige ouvert");
}
export async function customerMessage(token: string, disputeId: string, fd: FormData) {
  await run(`/track/${token}`, () => addDisputeMessage(disputeId, "customer", String(fd.get("body") ?? ""), undefined, { token }), "Message envoyé");
}
export async function merchantMessage(orderId: string, disputeId: string, fd: FormData) {
  const u = await requireUser("merchant", "disputes:respond");
  await run(`/dashboard/orders/${orderId}`, () => addDisputeMessage(disputeId, "merchant", String(fd.get("body") ?? ""), u, { orgId: u.org_id! }), "Réponse envoyée");
}
export async function settleRequest(orderId: string) {
  const u = await requireUser("merchant", "settlements:request");
  await run(`/dashboard/orders/${orderId}`, () => requestSettlement(u, orderId), "Règlement demandé — en attente de confirmation du partenaire");
}
export async function settleConfirm(id: string) {
  const u = await requireUser("staff", "settlements:confirm"); await requireStepUp(u);
  await run("/admin/settlements", () => confirmSettlement(u, id), "Règlement confirmé (sandbox)");
}
export async function staffDispute(id: string, fd: FormData) {
  const u = await requireUser("staff", "disputes:resolve");
  const outcome = String(fd.get("outcome")); const body = String(fd.get("body") ?? "").trim();
  if (outcome !== "message") await requireStepUp(u);
  await run("/admin/disputes", async () => {
    if (body) await addDisputeMessage(id, "staff", body, u);
    if (outcome === "message") return;
    if (!["full_refund", "partial_refund", "reject"].includes(outcome)) throw new Error("Décision invalide");
    const amt = Math.round(parseFloat(String(fd.get("amount") ?? "0").replace(",", ".")) * 100);
    await resolveDispute(u, id, outcome as "full_refund" | "partial_refund" | "reject", amt);
  }, "Décision enregistrée");
}

// ---------- i18n ----------
export async function setLang(lang: string) {
  if (!(LANGS as readonly string[]).includes(lang)) return;
  (await cookies()).set("lang", lang, { path: "/", maxAge: 365 * 86400, sameSite: "lax" });
  const cu = await getUser(); if (cu) await q("update users set lang=$2 where id=$1", [cu.id, lang]);
  const { headers } = await import("next/headers");
  let to = "/"; try { const p = new URL((await headers()).get("referer") ?? "", "http://x"); if (p.pathname.startsWith("/") && !p.pathname.startsWith("//")) to = p.pathname; } catch { /* ignore */ }
  redirect(to);
}

// ---------- MFA ----------
export type MfaState = { error?: string; codes?: string[] } | null;

async function checkSecondFactor(userId: string, code: string): Promise<boolean> {
  const row = (await q<{ totp_secret: string; totp_last_step: string }>("select totp_secret,totp_last_step from users where id=$1 and totp_enabled", [userId]))[0];
  if (!row) return false;
  const c = code.replace(/\s/g, "");
  if (/^\d{6}$/.test(c)) {
    const st = verifyTotp(decrypt(row.totp_secret), c);
    if (st === null || st <= Number(row.totp_last_step)) return false; // wrong or replayed
    const r = await q("update users set totp_last_step=$2 where id=$1 and totp_last_step < $2 returning id", [userId, st]);
    return r.length > 0;
  }
  const r = await q("update recovery_codes set used_at=now() where user_id=$1 and code_hash=$2 and used_at is null returning id", [userId, hashCode(c)]);
  if (r.length) { await audit({ actorId: userId, action: "auth.recovery_code_used" }); return true; }
  return false;
}
export async function verifyLoginMfa(fd: FormData) {
  const u = await getPending(); if (!u) redirect("/login");
  if (!(await throttle(`mfa:${u.sid}`, 5, 10 * 60_000))) { await destroySession(); await audit({ actorId: u.id, action: "auth.mfa_lockout" }); redirect("/login?e=" + clean("Trop de tentatives, réessayez plus tard")); }
  if (!(await checkSecondFactor(u.id, String(fd.get("code") ?? "")))) { await audit({ actorId: u.id, action: "auth.mfa_failed" }); redirect("/login/mfa?e=1"); }
  await q("update sessions set mfa_ok=true, mfa_at=now() where id=$1", [u.sid]);
  await audit({ actorId: u.id, role: u.role, action: "auth.login" });
  await notifyUser(u.id, { category: "security", template: "new_login", data: { when: new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC" }, url: "/security", inApp: { title: "Nouvelle connexion" } });
  redirect(u.kind === "staff" ? "/admin" : u.kind === "customer" ? "/account" : "/dashboard");
}
export async function startEnroll() {
  const u = await requireUser(undefined, undefined, { setup: true });
  if (u.totp_enabled) redirect("/security");
  const has = (await q<{ totp_secret: string | null }>("select totp_secret from users where id=$1", [u.id]))[0].totp_secret;
  if (!has) await q("update users set totp_secret=$2 where id=$1", [u.id, encrypt(newSecret())]);
  redirect("/security/setup");
}
export async function confirmEnroll(_prev: MfaState, fd: FormData): Promise<MfaState> {
  const u = await requireUser(undefined, undefined, { setup: true });
  const row = (await q<{ totp_secret: string | null; totp_enabled: boolean }>("select totp_secret,totp_enabled from users where id=$1", [u.id]))[0];
  if (row.totp_enabled || !row.totp_secret) return { error: "Déjà activé ou non initialisé" };
  const st = verifyTotp(decrypt(row.totp_secret), String(fd.get("code") ?? "").replace(/\s/g, ""));
  if (st === null) return { error: "Code invalide" };
  const codes = newRecoveryCodes();
  await q("update users set totp_enabled=true, totp_last_step=$2 where id=$1", [u.id, st]);
  await q("delete from recovery_codes where user_id=$1", [u.id]);
  for (const c of codes) await q("insert into recovery_codes(user_id,code_hash) values($1,$2)", [u.id, hashCode(c)]);
  await q("update sessions set mfa_at=now() where id=$1", [u.sid]);
  await audit({ actorId: u.id, role: u.role, action: "security.mfa_enabled" });
  await notifyUser(u.id, { category: "security", template: "mfa_enabled", data: {}, inApp: { title: "Authentification à deux facteurs activée" } });
  return { codes };
}
export async function disableMfa(fd: FormData) {
  const u = await requireUser(undefined, undefined, { setup: true });
  redirect("/security?m=" + clean("Obligatoire pour tous les comptes"));
  const pw = (await q<{ password_hash: string }>("select password_hash from users where id=$1", [u.id]))[0].password_hash;
  if (!(await verifyPassword(pw, String(fd.get("password") ?? ""))) || !(await checkSecondFactor(u.id, String(fd.get("code") ?? "")))) redirect("/security?m=" + clean("Mot de passe ou code invalide"));
  await q("update users set totp_enabled=false, totp_secret=null where id=$1", [u.id]);
  await q("delete from recovery_codes where user_id=$1", [u.id]);
  await audit({ actorId: u.id, role: u.role, action: "security.mfa_disabled" });
  redirect("/security?m=" + clean("Authentification à deux facteurs désactivée"));
}
export async function stepUp(fd: FormData) {
  const u = await getUser(); if (!u) redirect("/login");
  const next = safeNext(fd.get("next"));
  if (!(await throttle(`stepup:${u.sid}`, 5, 10 * 60_000))) redirect(`/security/stepup?next=${encodeURIComponent(next)}&e=1`);
  if (!(await checkSecondFactor(u.id, String(fd.get("code") ?? "")))) { await audit({ actorId: u.id, action: "auth.stepup_failed" }); redirect(`/security/stepup?next=${encodeURIComponent(next)}&e=1`); }
  await q("update sessions set mfa_at=now() where id=$1", [u.sid]);
  await audit({ actorId: u.id, role: u.role, action: "auth.stepup_ok" });
  redirect(next);
}
export async function revokeSession(sid: string) {
  const u = await requireUser(undefined, undefined, { setup: true });
  await q("delete from sessions where id=$1 and user_id=$2", [sid, u.id]);
  await audit({ actorId: u.id, role: u.role, action: "security.session_revoked" });
  redirect("/security");
}
export async function revokeOtherSessions() {
  const u = await requireUser(undefined, undefined, { setup: true }); const cur = await currentSid();
  await q("delete from sessions where user_id=$1 and id <> $2", [u.id, cur]);
  await audit({ actorId: u.id, role: u.role, action: "security.sessions_revoked_all" });
  redirect("/security");
}

export async function removePasskeyAction(id: string) {
  const u = await requireUser(undefined, undefined, { setup: true }); await requireStepUp(u);
  const { removePasskey } = await import("@/lib/webauthn"); try { await removePasskey(u.id, id); } catch { /* already gone */ }
  redirect("/security");
}

export async function changePasswordAction(fd: FormData) {
  const u = await requireUser(undefined, undefined, { setup: true }); await requireStepUp(u);
  const { changePassword, PasswordError } = await import("@/lib/authmail"); const next = String(fd.get("next") ?? "");
  let m = "Mot de passe modifié : vos autres appareils ont été déconnectés";
  if (next !== String(fd.get("confirm") ?? "")) m = "Les deux nouveaux mots de passe ne correspondent pas";
  else { try { await changePassword(u.id, String(fd.get("current") ?? ""), next, await currentSid()); } catch (e) { if (!(e instanceof PasswordError)) throw e; m = e.message; } }
  redirect(`/security?m=${encodeURIComponent(m)}`);
}
