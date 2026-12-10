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
import Logo from "@/components/Logo";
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
      <aside className="px-6 py-8 md:flex md:justify-end md:px-12 md:py-16"><div className="w-full max-w-md space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><Logo className="h-7 w-auto" /><span className="flex items-center gap-2"><PayTheme initial={p.theme} /><LangSwitch /><Sandbox /></span></div>
        <section className="sp-panel flex flex-col gap-3.5 bg-surface-container-low p-[22px]">
          <div className="flex items-center gap-2.5"><span className="flex size-9 items-center justify-center rounded-full bg-primary-fixed text-[13px] font-bold text-primary">{p.org.slice(0, 2).toUpperCase()}</span><span className="flex flex-col"><span className="sp-eb">{x(l("Payer", "Pay", "ادفع إلى"))}</span><strong className="text-[15px]">{p.org}</strong></span></div>
          <div className="flex justify-between gap-4 text-sm"><span>{p.description ?? x(l("Paiement", "Payment", "دفعة"))}</span><span className="mono">{amount}</span></div>
          <div className="flex items-baseline justify-between border-t border-dashed border-outline-variant pt-3"><strong>{x(l("Total dû", "Total due", "الإجمالي"))}</strong><span className="mono text-[28px] font-semibold tracking-[-0.04em]">{amount}</span></div>
        </section>
        <section className="sp-panel sp-tk flex flex-col gap-3 bg-surface-container-low p-5">
          <div className="flex items-center gap-2.5"><span className="flex size-9 items-center justify-center rounded-[10px] bg-tertiary/15 text-tertiary"><ShieldCheck size={19} /></span><strong className="text-[15px]">{x(l("Protection acheteur ShyftPay", "ShyftPay buyer protection", "حماية المشتري من شيفت باي"))}</strong></div>
          <ol className="flex flex-col gap-2.5 text-[13px] text-on-surface-variant">{[l("Vous payez maintenant par carte.", "You pay now by card.", "تدفع الآن بالبطاقة."), l("Le vendeur expédie votre commande.", "The seller ships your order.", "يشحن البائع طلبك."), l("Un problème ? Signalez-le depuis votre lien de suivi.", "Something wrong? Report it from your tracking link.", "هل توجد مشكلة؟ أبلغ عنها من رابط التتبع."), l("Le vendeur n’est réglé qu’après la période de protection.", "The seller is only settled after the protection period.", "لا تتم تسوية البائع إلا بعد فترة الحماية.")].map((v, i) => <li key={i} className="flex gap-2.5"><span className="mono flex size-[22px] shrink-0 items-center justify-center rounded-full bg-primary-fixed text-[11px] font-semibold text-primary">{i + 1}</span><span className="pt-0.5">{x(v)}</span></li>)}</ol>
          <p className="flex items-center gap-2 text-xs text-on-surface-variant"><Lock size={12} /> {x(l("Protection acheteur ShyftPay incluse sur les commandes éligibles", "ShyftPay buyer protection included on eligible orders", "حماية المشتري من شيفت باي مشمولة في الطلبات المؤهلة"))}</p>
        </section>
      </div></aside>
      <main className="px-6 py-8 md:px-12 md:py-16"><div className="sp-panel w-full max-w-md space-y-4 bg-surface-container-low p-7 shadow-[inset_0_0_0_1px_var(--k-outline-variant),var(--sp-sh2)]">
        {open && <><h1 className="text-[26px] font-bold tracking-[-0.03em]">{x(l("Payer par carte", "Pay by card", "الدفع بالبطاقة"))}</h1>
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
