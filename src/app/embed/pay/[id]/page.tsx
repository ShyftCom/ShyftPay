import { notFound } from "next/navigation";
import { q } from "@/lib/db";
import { money } from "@/lib/format";
import { getT } from "@/lib/i18n";
import CardForm, { type CardFormLabels } from "@/components/CardForm";
import EmbedBridge from "@/components/EmbedBridge";
import { pick, type L3 } from "@/lib/site";
import { payEmbed } from "../../actions";
export const dynamic = "force-dynamic";
const l = (fr: string, en: string, ar: string): L3 => ({ fr, en, ar });
const COUNTRIES: [string, string][] = [["DZ", "Algérie"], ["FR", "France"], ["TN", "Tunisie"], ["MA", "Maroc"], ["LY", "Libye"], ["EG", "Égypte"], ["ES", "Espagne"], ["DE", "Allemagne"], ["GB", "Royaume-Uni"], ["US", "États-Unis"], ["CA", "Canada"]];
/** Hosted card fields for merchant iframes. Card data is typed on this ShyftPay origin only; the parent page receives status messages (see /sdk/shyftpay.js). */
export default async function EmbeddedCheckout({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ s?: string; err?: string }> }) {
  const { id } = await params; const { s, err } = await searchParams; const { t, lang } = await getT(); const x = (v: L3) => pick(v, lang);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const p = (await q<{ id: string; amount_minor: string; currency: string; status: string; customer_email: string | null }>("select id,amount_minor,currency,status,customer_email from payments where id=$1", [id]))[0];
  if (!p) notFound();
  const open = ["requires_payment_method", "failed"].includes(p.status), amount = money(p.amount_minor, p.currency, lang);
  const labels: CardFormLabels = { saveCard: x(l("Enregistrer cette carte pour mes prochains paiements", "Save this card for my future payments", "حفظ هذه البطاقة لمدفوعاتي القادمة")), saveConsent: x(l("J’autorise ShyftPay à enregistrer cette carte (marque, 4 derniers chiffres, expiration) sous forme de jeton. Le numéro complet et le CVC ne sont jamais conservés ; je peux la supprimer à tout moment.", "I allow ShyftPay to save this card (brand, last 4 digits, expiry) as a token. The full number and CVC are never kept; I can remove it at any time.", "أسمح لشيفت باي بحفظ هذه البطاقة (النوع وآخر 4 أرقام والانتهاء) كرمز. لا يُحتفظ بالرقم الكامل ولا CVC أبدًا، ويمكنني حذفها في أي وقت.")), savePassword: x(l("Créez un mot de passe pour votre compte client (10 caractères min.)", "Create a password for your customer account (10 characters min.)", "أنشئ كلمة مرور لحساب العميل (10 أحرف على الأقل)")), savedTitle: x(l("Cartes enregistrées", "Saved cards", "البطاقات المحفوظة")), newCard: x(l("Utiliser une nouvelle carte", "Use a new card", "استخدام بطاقة جديدة")), signedAs: "", signin: x(l("Vous avez déjà un compte ? Connectez-vous", "Already have an account? Sign in", "لديك حساب؟ سجّل الدخول")), email: "Email", email_ph: "email@exemple.dz", method: x(l("Mode de paiement", "Payment method", "طريقة الدفع")), cardInfo: x(l("Informations de la carte", "Card information", "معلومات البطاقة")), number: x(l("Numéro de carte", "Card number", "رقم البطاقة")), expiry: x(l("MM / AA", "MM / YY", "شهر / سنة")), cvc: "CVC", name: x(l("Nom sur la carte", "Name on card", "الاسم على البطاقة")), country: x(l("Pays", "Country", "البلد")), postal: x(l("Code postal", "Postal code", "الرمز البريدي")), pay: x(l("Payer", "Pay", "ادفع")), invalid: x(l("Numéro de carte invalide", "Invalid card number", "رقم البطاقة غير صالح")),
    secure: x(l("Paiement sécurisé. Votre numéro de carte et votre code CVC ne sont jamais enregistrés : seuls la marque et les 4 derniers chiffres sont conservés.", "Secure payment. Your card number and CVC are never stored: only the brand and last 4 digits are kept.", "دفع آمن. لا يُحفظ رقم بطاقتك ولا رمز CVC أبدًا: يُحتفظ فقط بنوع البطاقة وآخر 4 أرقام.")),
    sandbox: x(l("Environnement de test : aucune vraie carte n’est acceptée et aucun argent ne bouge. N’entrez jamais votre vraie carte.", "Test environment: real cards are not accepted and no money moves. Never enter your real card.", "بيئة اختبار: لا تُقبل البطاقات الحقيقية ولا تُحرَّك أموال. لا تُدخل بطاقتك الحقيقية أبدًا.")), testCards: x(l("Carte de test", "Test card", "بطاقة اختبار")) };
  return (
    <div className="mx-auto w-full max-w-md space-y-3 p-3">
      <EmbedBridge paymentId={id} status={p.status} attempted={!!s || !!err} failed={p.status === "failed" || !!err} />
      {open && <>{p.status === "failed" && <p role="alert" className="rounded bg-rose-50 p-2 text-sm text-rose-700">{t("ck.declined")}</p>}
        <CardForm action={payEmbed.bind(null, id)} l={labels} amount={amount} error={err} email={p.customer_email ?? undefined} countries={COUNTRIES} saved={[]} mode="other" /></>}
      {p.status === "expired" && <p className="rounded bg-amber-50 p-3 text-sm text-amber-900">{x(l("Ce paiement a expiré.", "This payment has expired.", "انتهت صلاحية هذه الدفعة."))}</p>}
      {p.status === "requires_authentication" && <p className="rounded bg-sky-50 p-3 text-sm">{t("ck.3ds")}</p>}
      {["succeeded", "partially_refunded", "refunded"].includes(p.status) && <p className="rounded bg-emerald-50 p-3 text-sm font-medium text-emerald-700">{t("ck.ok")}</p>}
    </div>);
}
