import { notFound } from "next/navigation";
import { q } from "@/lib/db";
import { money } from "@/lib/format";
import { Sandbox, LangSwitch } from "@/components/ui";
import { pay, authDecision } from "../../actions";
import { ShieldCheck, Lock } from "lucide-react";
import { getT } from "@/lib/i18n";
import CardForm, { type CardFormLabels, type SavedCard } from "@/components/CardForm";
import { getUser } from "@/lib/auth";
import { listMethods, isVerified, savedCardsEnabled } from "@/lib/customer";
import { CardLabel } from "@/components/CardBrand";
import PayTheme from "@/components/PayTheme";
import { pick, type L3 } from "@/lib/site";
export const dynamic = "force-dynamic";
const l = (fr: string, en: string, ar: string): L3 => ({ fr, en, ar });
const COUNTRIES: [string, string][] = [["DZ", "Algérie"], ["FR", "France"], ["TN", "Tunisie"], ["MA", "Maroc"], ["LY", "Libye"], ["EG", "Égypte"], ["ES", "Espagne"], ["DE", "Allemagne"], ["GB", "Royaume-Uni"], ["US", "États-Unis"], ["CA", "Canada"]];
type P = { id: string; amount_minor: string; currency: string; status: string; description: string | null; org: string; customer_email: string | null; card_brand: string | null; card_last4: string | null; card_exp_month: number | null; card_exp_year: number | null; theme: string | null };
export default async function Checkout({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ s?: string; err?: string; saved?: string }> }) {
  const { id } = await params; const { err, saved: savedFlag } = await searchParams; const { t, lang } = await getT(); const x = (v: L3) => pick(v, lang);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const p = (await q<P>("select p.id,p.amount_minor,p.currency,p.status,p.description,p.customer_email,p.card_brand,p.card_last4,p.card_exp_month,p.card_exp_year,o.name org,pl.theme from payments p join organizations o on o.id=p.org_id left join payment_links pl on pl.id=p.link_id where p.id=$1", [id]))[0];
  if (!p) notFound();
  const open = ["requires_payment_method", "failed"].includes(p.status), amount = money(p.amount_minor, p.currency, lang);
  const tok = (await q<{ access_token: string }>("select access_token from orders where payment_id=$1", [id]))[0]?.access_token;
  const me = await getUser(); const cust = me?.kind === "customer" ? me : null; const verified = cust ? await isVerified(cust.id) : false;
  const mode: "guest" | "customer" | "other" = !savedCardsEnabled() ? "other" : cust ? "customer" : me ? "other" : "guest";
  const saved: SavedCard[] = cust && verified ? (await listMethods(cust.id)).map((c) => ({ id: c.id, brand: c.brand, last4: c.last4, exp: `${String(c.exp_month).padStart(2, "0")}/${String(c.exp_year).slice(-2)}` })) : [];
  const labels: CardFormLabels = { saveCard: x(l("Enregistrer cette carte pour mes prochains paiements", "Save this card for my future payments", "حفظ هذه البطاقة لمدفوعاتي القادمة")), saveConsent: x(l("J’autorise ShyftPay à enregistrer cette carte (marque, 4 derniers chiffres, expiration) sous forme de jeton. Le numéro complet et le CVC ne sont jamais conservés ; je peux la supprimer à tout moment.", "I allow ShyftPay to save this card (brand, last 4 digits, expiry) as a token. The full number and CVC are never kept; I can remove it at any time.", "أسمح لشيفت باي بحفظ هذه البطاقة (النوع وآخر 4 أرقام والانتهاء) كرمز. لا يُحتفظ بالرقم الكامل ولا CVC أبدًا، ويمكنني حذفها في أي وقت.")), savePassword: x(l("Créez un mot de passe pour votre compte client (10 caractères min.)", "Create a password for your customer account (10 characters min.)", "أنشئ كلمة مرور لحساب العميل (10 أحرف على الأقل)")), savedTitle: x(l("Cartes enregistrées", "Saved cards", "البطاقات المحفوظة")), newCard: x(l("Utiliser une nouvelle carte", "Use a new card", "استخدام بطاقة جديدة")), signedAs: "", signin: x(l("Vous avez déjà un compte ? Connectez-vous", "Already have an account? Sign in", "لديك حساب؟ سجّل الدخول")), email: "Email", email_ph: "email@exemple.dz", method: x(l("Mode de paiement", "Payment method", "طريقة الدفع")), cardInfo: x(l("Informations de la carte", "Card information", "معلومات البطاقة")), number: x(l("Numéro de carte", "Card number", "رقم البطاقة")), expiry: x(l("MM / AA", "MM / YY", "شهر / سنة")), cvc: "CVC", name: x(l("Nom sur la carte", "Name on card", "الاسم على البطاقة")), country: x(l("Pays", "Country", "البلد")), postal: x(l("Code postal", "Postal code", "الرمز البريدي")), pay: x(l("Payer", "Pay", "ادفع")), invalid: x(l("Numéro de carte invalide", "Invalid card number", "رقم البطاقة غير صالح")),
    secure: x(l("Paiement sécurisé. Votre numéro de carte et votre code CVC ne sont jamais enregistrés : seuls la marque et les 4 derniers chiffres sont conservés.", "Secure payment. Your card number and CVC are never stored: only the brand and last 4 digits are kept.", "دفع آمن. لا يُحفظ رقم بطاقتك ولا رمز CVC أبدًا: يُحتفظ فقط بنوع البطاقة وآخر 4 أرقام.")),
    sandbox: x(l("Environnement de test : aucune vraie carte n’est acceptée et aucun argent ne bouge. N’entrez jamais votre vraie carte.", "Test environment: real cards are not accepted and no money moves. Never enter your real card.", "بيئة اختبار: لا تُقبل البطاقات الحقيقية ولا تُحرَّك أموال. لا تُدخل بطاقتك الحقيقية أبدًا.")), testCards: x(l("Carte de test", "Test card", "بطاقة اختبار")) };
  return (
    <div className="min-h-screen md:grid md:grid-cols-2">
      <aside className="bg-zinc-50 px-6 py-8 dark:bg-zinc-900 md:flex md:justify-end md:px-12 md:py-16"><div className="w-full max-w-md space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3"><span className="flex items-center gap-2 font-semibold text-brand-700"><ShieldCheck size={18} /> ShyftPay</span><span className="flex items-center gap-2"><PayTheme initial={p.theme} /><LangSwitch /><Sandbox /></span></div>
        <div><div className="text-sm text-zinc-500">{x(l("Payer", "Pay", "ادفع إلى"))} {p.org}</div><div className="mt-1 text-4xl font-semibold tabular-nums">{amount}</div></div>
        <div className="space-y-2 border-t pt-4 text-sm"><div className="flex justify-between gap-4"><span>{p.description ?? x(l("Paiement", "Payment", "دفعة"))}</span><span className="tabular-nums">{amount}</span></div><div className="flex justify-between border-t pt-2 font-medium"><span>{x(l("Total dû", "Total due", "الإجمالي"))}</span><span className="tabular-nums">{amount}</span></div></div>
        <p className="flex items-center gap-2 text-xs text-zinc-500"><Lock size={12} /> {x(l("Protection acheteur ShyftPay incluse sur les commandes éligibles", "ShyftPay buyer protection included on eligible orders", "حماية المشتري من شيفت باي مشمولة في الطلبات المؤهلة"))}</p>
      </div></aside>
      <main className="px-6 py-8 md:px-12 md:py-16"><div className="w-full max-w-md space-y-4">
        {open && <><h1 className="text-lg font-semibold">{x(l("Payer par carte", "Pay by card", "الدفع بالبطاقة"))}</h1>
          {p.status === "failed" && <p className="rounded bg-rose-50 p-2 text-sm text-rose-700">{t("ck.declined")}</p>}
          <CardForm action={pay.bind(null, id)} l={labels} amount={amount} error={err} email={cust?.email ?? p.customer_email ?? undefined} countries={COUNTRIES} saved={saved} mode={mode} /></>}
        {p.status === "expired" && <p className="rounded bg-amber-50 p-3 text-sm text-amber-900 dark:text-amber-200">{x(l("Ce paiement a expiré. Demandez un nouveau lien au marchand.", "This payment has expired. Ask the merchant for a new link.", "انتهت صلاحية هذه الدفعة. اطلب رابطًا جديدًا من التاجر."))}</p>}
        {p.status === "requires_authentication" && (
          <div className="card space-y-3"><p className="text-sm">{t("ck.3ds")}</p>
            <div className="flex gap-2"><form action={authDecision.bind(null, id, true)}><button className="btn">{t("ck.approve")}</button></form><form action={authDecision.bind(null, id, false)}><button className="btn-ghost">{t("ck.deny")}</button></form></div></div>)}
        {["succeeded", "partially_refunded", "refunded"].includes(p.status) && <div className="card space-y-2 text-emerald-700"><p className="font-medium">{t("ck.ok")}</p>{p.card_last4 && <p className="text-sm text-zinc-700"><CardLabel brand={p.card_brand} last4={p.card_last4} exp={[p.card_exp_month, p.card_exp_year]} /></p>}{savedFlag === "1" && <p className="text-sm text-zinc-700">{x(l("Carte enregistrée sur votre compte. Vérifiez votre email pour l’utiliser lors de vos prochains achats.", "Card saved to your account. Verify your email to use it on future purchases.", "تم حفظ البطاقة في حسابك. تحقق من بريدك لاستخدامها في مشترياتك القادمة."))} <a className="underline" href="/account">/account</a></p>}{savedFlag === "0" && <p className="text-sm text-amber-700">{x(l("La carte n’a pas pu être enregistrée.", "The card could not be saved.", "تعذّر حفظ البطاقة."))}</p>}{tok && <a className="underline" href={`/track/${tok}`}>{t("ck.track")}</a>}</div>}
      </div></main>
    </div>);
}
