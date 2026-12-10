import Link from "next/link";
import Logo from "@/components/Logo";
import type { ReactNode } from "react";
import { Sandbox, LangSwitch } from "@/components/ui";
import ThemeToggle from "@/components/ThemeToggle";
import { getLang } from "@/lib/i18n";
import { pick, PRODUCTS, type L3 } from "@/lib/site";
const l = (fr: string, en: string, ar: string): L3 => ({ fr, en, ar });
const NAV: [string, L3][] = [["/products/payments", l("Produits", "Products", "المنتجات")], ["/pricing", l("Tarifs", "Pricing", "الأسعار")], ["/developers", l("Développeurs", "Developers", "المطورون")], ["/trust", l("Sécurité", "Security", "الأمان")], ["/help", l("Aide", "Help", "المساعدة")]];
/** Shared shell for public marketing/docs pages. Always shows the sandbox label: nothing here claims live banking services. */
export default async function SiteLayout({ children }: { children: ReactNode }) {
  const lang = await getLang(); const t = (v: L3) => pick(v, lang);
  const cols: [string, [string, L3][]][] = [
    [t(l("Produits", "Products", "المنتجات")), PRODUCTS.map((p) => [`/products/${p.slug}`, p.name] as [string, L3])],
    [t(l("Ressources", "Resources", "الموارد")), [["/developers", l("Documentation API", "API docs", "وثائق الواجهة")], ["/help", l("Centre d’aide", "Help center", "مركز المساعدة")], ["/status", l("État du système", "System status", "حالة النظام")], ["/integrations", l("Intégrations", "Integrations", "التكاملات")]]],
    [t(l("Société", "Company", "الشركة")), [["/about", l("À propos", "About", "من نحن")], ["/trust", l("Sécurité", "Security", "الأمان")], ["/contact", l("Contact", "Contact", "اتصل بنا")], ["/pricing", l("Tarifs", "Pricing", "الأسعار")]]],
    [t(l("Légal (projet)", "Legal (draft)", "قانوني (مسودة)")), [["/legal/terms", l("Conditions", "Terms", "الشروط")], ["/legal/privacy", l("Confidentialité", "Privacy", "الخصوصية")], ["/legal/buyer-protection", l("Protection acheteur", "Buyer protection", "حماية المشتري")], ["/legal/acceptable-use", l("Utilisation acceptable", "Acceptable use", "الاستخدام المقبول")]]],
  ];
  return (
    <div className="flex min-h-screen flex-col">
      <header className="relative top-0 z-20 px-3 pt-3 sm:px-6 sm:pt-4 md:sticky">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-5 gap-y-3 rounded-[18px] bg-surface-container-low px-4 py-2.5 shadow-[inset_0_0_0_1px_var(--k-outline-variant),var(--sp-sh)] backdrop-blur">
          <Link href="/" aria-label="ShyftPay" className="flex items-center"><Logo className="h-8 w-auto" /></Link>
          <nav aria-label="Main" className="flex flex-1 flex-wrap items-center justify-center gap-1 text-sm font-semibold">{NAV.map(([h, n]) => <Link key={h} href={h} className="rounded-[10px] px-3 py-2 text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-on-surface">{t(n)}</Link>)}</nav>
          <div className="flex flex-wrap items-center gap-2"><LangSwitch /><ThemeToggle /><Sandbox /><Link className="btn-ghost" href="/login">{t(l("Connexion", "Sign in", "دخول"))}</Link><Link className="btn" href="/register">{t(l("Devenir marchand", "Become a merchant", "كن تاجرًا"))}</Link></div>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="mt-10 border-t border-outline-variant bg-surface-container-low">
        <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-10 px-6 pt-12 pb-8 text-sm">
          <div className="flex max-w-xs flex-col gap-3"><Logo className="h-9 w-auto self-start" /><p className="leading-relaxed text-on-surface-variant">{t(l("Paiements en ligne avec protection acheteur et vendeur, pensés pour l’Algérie. Une société ShyftCom.", "Online payments with buyer and seller protection, built for Algeria. A ShyftCom company.", "مدفوعات إلكترونية مع حماية المشتري والبائع، مصممة للجزائر. شركة من ShyftCom."))}</p></div>
          <div className="flex flex-wrap gap-10">{cols.map(([h, links]) => <div key={h} className="min-w-[140px]"><div className="sp-eb mb-3">{h}</div><ul className="space-y-2">{links.map(([href, n]) => <li key={href}><Link className="text-on-surface-variant hover:text-primary" href={href}>{t(n)}</Link></li>)}</ul></div>)}</div>
        </div>
        <p className="mx-auto max-w-6xl border-t border-outline-variant px-6 py-5 text-xs leading-relaxed text-on-surface-variant">{t(l("ShyftPay est une plateforme non dépositaire en phase sandbox : aucun fonds réel, aucun service bancaire en production, aucune certification ou autorisation réglementaire n’est revendiquée.", "ShyftPay is a non-custodial platform in sandbox phase: no real funds, no live banking services, and no certification or regulatory authorization is claimed.", "شيفت باي منصة غير حافظة للأموال في مرحلة تجريبية: لا أموال حقيقية ولا خدمات بنكية فعلية ولا يُدّعى أي اعتماد أو ترخيص تنظيمي.")) } <span className="mono">© {new Date().getFullYear()} ShyftPay · Oran</span></p>
      </footer>
    </div>);
}
export const PageHead = ({ title, sub }: { title: string; sub?: string }) => <section className="site-hero sp-rise mx-auto max-w-4xl px-4 pb-6 pt-14 text-center"><h1 className="text-4xl font-bold tracking-tight text-brand-900 dark:text-white">{title}</h1>{sub && <p className="mt-4 text-lg text-zinc-600 dark:text-zinc-400">{sub}</p>}</section>;
