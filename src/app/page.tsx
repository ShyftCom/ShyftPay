import Link from "next/link";
import SiteLayout, { PageHead } from "@/components/SiteLayout";
import { getLang } from "@/lib/i18n";
import { PRODUCTS, pick, type L3 } from "@/lib/site";
const l = (fr: string, en: string, ar: string): L3 => ({ fr, en, ar });
export default async function Home() {
  const lang = await getLang(); const t = (v: L3) => pick(v, lang);
  const steps = [l("Le client paie via ShyftPay (sandbox)", "The customer pays through ShyftPay (sandbox)", "العميل يدفع عبر شيفت باي (تجريبي)"), l("La commande est suivie jusqu’à la livraison confirmée", "The order is tracked until confirmed delivery", "يُتتبع الطلب حتى التسليم المؤكد"), l("La période de protection s’écoule sans litige", "The protection period elapses without dispute", "تنقضي فترة الحماية دون نزاع"), l("Le règlement du marchand peut être demandé", "Merchant settlement can be requested", "يمكن طلب تسوية التاجر")];
  return (
    <SiteLayout>
      <PageHead title={t(l("Encaissez avec confiance. Protégez vos acheteurs.", "Get paid with confidence. Protect your buyers.", "حصّل بثقة. احمِ مشتريك."))} sub={t(l("Plateforme de paiement et de protection acheteur non dépositaire pour l’Algérie : checkout, liens de paiement, facturation et API — en environnement de test.", "A non-custodial payments and buyer-protection platform for Algeria: checkout, payment links, invoicing and API — in a test environment.", "منصة دفع وحماية مشترٍ غير حافظة للأموال للجزائر: صفحة دفع وروابط وفوترة وواجهة برمجية — في بيئة تجريبية."))} />
      <div className="mx-auto mb-10 flex max-w-4xl flex-wrap justify-center gap-3 px-4"><Link className="btn" href="/register">{t(l("Créer un compte marchand", "Create a merchant account", "إنشاء حساب تاجر"))}</Link><Link className="btn-ghost" href="/developers">{t(l("Lire la documentation", "Read the docs", "قراءة الوثائق"))}</Link><Link className="btn-ghost" href="/customer-login">{t(l("Espace acheteur", "Buyer area", "فضاء المشتري"))}</Link></div>
      <p className="mx-auto mb-12 max-w-3xl rounded bg-amber-50 p-3 text-center text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200">{t(l("Phase sandbox : aucun fonds réel n’est traité. ShyftPay ne détient jamais d’argent.", "Sandbox phase: no real funds are processed. ShyftPay never holds money.", "مرحلة تجريبية: لا تُعالج أموال حقيقية. شيفت باي لا يحتفظ بأي أموال."))}</p>
      <section className="mx-auto grid max-w-6xl gap-4 px-4 pb-14 sm:grid-cols-2 lg:grid-cols-4">{PRODUCTS.map((p) => <Link key={p.slug} href={`/products/${p.slug}`} className="card hover:shadow-md"><h3 className="font-semibold">{t(p.name)}</h3><p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{t(p.tagline)}</p></Link>)}</section>
      <section className="mx-auto max-w-4xl px-4 pb-16"><h2 className="mb-4 text-center text-2xl font-semibold">{t(l("Comment fonctionne la protection acheteur", "How buyer protection works", "كيف تعمل حماية المشتري"))}</h2><ol className="grid gap-3 sm:grid-cols-2">{steps.map((s, i) => <li key={i} className="card flex gap-3"><span className="font-mono text-brand-600">{i + 1}</span><span className="text-sm">{t(s)}</span></li>)}</ol></section>
    </SiteLayout>);
}
