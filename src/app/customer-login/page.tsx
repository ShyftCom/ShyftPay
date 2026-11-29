import Link from "next/link";
import SiteLayout, { PageHead } from "@/components/SiteLayout";
import { getLang } from "@/lib/i18n";
import { requestOrderLinks } from "@/lib/site-actions";
import { pick, type L3 } from "@/lib/site";
const l = (fr: string, en: string, ar: string): L3 => ({ fr, en, ar });
export default async function CustomerLogin({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const { sent } = await searchParams; const lang = await getLang(); const t = (v: L3) => pick(v, lang);
  return (<SiteLayout><PageHead title={t(l("Espace acheteur", "Buyer area", "فضاء المشتري"))} sub={t(l("Pas de compte : saisissez l’email utilisé pour payer et nous vous renvoyons vos liens de suivi.", "No account needed: enter the email used to pay and we resend your tracking links.", "لا حساب: أدخل البريد المستخدم للدفع وسنعيد إرسال روابط المتابعة."))} />
    <div className="mx-auto max-w-sm space-y-3 px-4 pb-16">
      {sent && <p role="status" className="rounded bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">{t(l("Si des commandes existent pour cet email, les liens viennent d’être envoyés.", "If orders exist for this email, the links have just been sent.", "إن وُجدت طلبات لهذا البريد فقد أُرسلت الروابط الآن."))}</p>}
      <form action={requestOrderLinks} className="card space-y-3"><input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden /><div><label className="label" htmlFor="email">Email</label><input id="email" className="input" name="email" type="email" required autoComplete="email" /></div><button className="btn w-full">{t(l("Envoyer mes liens", "Send my links", "أرسل روابطي"))}</button></form>
      <p className="text-center text-sm text-zinc-500">{t(l("Vous êtes marchand ?", "Are you a merchant?", "هل أنت تاجر؟"))} <Link className="text-brand-600" href="/login">{t(l("Connexion", "Sign in", "دخول"))}</Link></p></div></SiteLayout>);
}
