import Link from "next/link";
import { notFound } from "next/navigation";
import SiteLayout, { PageHead } from "@/components/SiteLayout";
import { getLang } from "@/lib/i18n";
import { productBySlug, PRODUCTS, pick, type L3 } from "@/lib/site";
export function generateStaticParams() { return PRODUCTS.map((p) => ({ slug: p.slug })); }
export default async function Product({ params }: { params: Promise<{ slug: string }> }) {
  const p = productBySlug((await params).slug); if (!p) notFound();
  const lang = await getLang(); const t = (v: L3) => pick(v, lang);
  return (<SiteLayout><PageHead title={t(p.name)} sub={t(p.tagline)} />
    <div className="mx-auto max-w-3xl space-y-5 px-4 pb-16">
      <ul className="card space-y-2 text-sm">{p.bullets.map((b, i) => <li key={i} className="flex gap-2"><span className="text-brand-600">•</span><span>{t(b)}</span></li>)}</ul>
      {p.needs && <p className="rounded bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200"><b>Sandbox · </b>{t(p.needs)}</p>}
      <div className="flex gap-3"><Link className="btn" href="/register">{pick({ fr: "Essayer en sandbox", en: "Try in sandbox", ar: "جرّب تجريبيًا" }, lang)}</Link>{p.cta && <Link className="btn-ghost" href={p.cta.href}>{t(p.cta.label)}</Link>}</div>
    </div></SiteLayout>);
}
