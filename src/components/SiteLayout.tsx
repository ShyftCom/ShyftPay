import Link from "next/link";
import type { ReactNode } from "react";
import { ShieldCheck } from "lucide-react";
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
      <header className="sticky top-0 z-20 border-b bg-white/90 backdrop-blur dark:bg-zinc-900/90">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Link href="/" className="flex items-center gap-2 text-lg font-semibold text-brand-700"><ShieldCheck /> ShyftPay</Link>
          <nav className="flex flex-wrap items-center gap-4 text-sm">{NAV.map(([h, n]) => <Link key={h} href={h} className="hover:text-brand-600">{t(n)}</Link>)}</nav>
          <div className="flex flex-wrap items-center gap-2"><LangSwitch /><ThemeToggle /><Sandbox /><Link className="btn-ghost" href="/login">{t(l("Connexion", "Sign in", "دخول"))}</Link><Link className="btn" href="/register">{t(l("Devenir marchand", "Become a merchant", "كن تاجرًا"))}</Link></div>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t bg-zinc-50 dark:bg-zinc-900/50">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-8 text-sm sm:grid-cols-2 md:grid-cols-4">{cols.map(([h, links]) => <div key={h}><div className="mb-2 font-semibold">{h}</div><ul className="space-y-1">{links.map(([href, n]) => <li key={href}><Link className="text-zinc-600 hover:text-brand-600 dark:text-zinc-400" href={href}>{t(n)}</Link></li>)}</ul></div>)}</div>
        <p className="mx-auto max-w-6xl px-4 pb-6 text-xs text-zinc-500">{t(l("ShyftPay est une plateforme non dépositaire en phase sandbox : aucun fonds réel, aucun service bancaire en production, aucune certification ou autorisation réglementaire n’est revendiquée.", "ShyftPay is a non-custodial platform in sandbox phase: no real funds, no live banking services, and no certification or regulatory authorization is claimed.", "شيفت باي منصة غير حافظة للأموال في مرحلة تجريبية: لا أموال حقيقية ولا خدمات بنكية فعلية ولا يُدّعى أي اعتماد أو ترخيص تنظيمي.")) } © ShyftPay</p>
      </footer>
    </div>);
}
export const PageHead = ({ title, sub }: { title: string; sub?: string }) => <section className="mx-auto max-w-4xl px-4 pb-6 pt-14 text-center"><h1 className="text-4xl font-bold tracking-tight text-brand-900 dark:text-white">{title}</h1>{sub && <p className="mt-4 text-lg text-zinc-600 dark:text-zinc-400">{sub}</p>}</section>;
