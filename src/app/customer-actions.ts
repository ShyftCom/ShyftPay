"use server";
import { redirect } from "next/navigation";
import { createSession, requireUser, throttle } from "@/lib/auth";
import { headers } from "next/headers";
import { getLang } from "@/lib/i18n";
import { createCustomer, removeMethod, CustomerError } from "@/lib/customer";
import { sendVerification } from "@/lib/authmail";
const msg = (e: unknown) => encodeURIComponent(e instanceof CustomerError ? e.message : "Erreur inattendue");
export async function customerSignup(fd: FormData) {
  const ip = ((await headers()).get("x-forwarded-for") ?? "local").split(",")[0].trim();
  if (!(await throttle(`custsignup:${ip}`, 5, 3_600_000))) redirect("/account/signup?e=" + encodeURIComponent("Trop de tentatives, réessayez plus tard"));
  let uid: string;
  try { uid = await createCustomer({ email: String(fd.get("email") ?? ""), name: String(fd.get("name") ?? ""), password: String(fd.get("password") ?? ""), lang: await getLang() }); }
  catch (e) { if (!(e instanceof CustomerError)) throw e; redirect(`/account/signup?e=${msg(e)}`); }
  await createSession(uid); redirect("/account?m=" + encodeURIComponent("Compte créé : vérifiez votre email pour activer vos cartes enregistrées"));
}
export async function removeMethodAction(fd: FormData) {
  const u = await requireUser("customer");
  try { await removeMethod(u.id, String(fd.get("id"))); } catch (e) { if (!(e instanceof CustomerError)) throw e; redirect(`/account?e=${msg(e)}`); }
  redirect("/account?m=" + encodeURIComponent("Carte supprimée"));
}
export async function resendVerificationAction() {
  const u = await requireUser("customer"); const ok = await sendVerification(u.id);
  redirect("/account?m=" + encodeURIComponent(ok ? "Email de vérification envoyé" : "Déjà vérifié ou trop de demandes"));
}
