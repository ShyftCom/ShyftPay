import Link from "next/link";
import { notFound } from "next/navigation";
import SiteLayout, { PageHead } from "@/components/SiteLayout";
import { getLang } from "@/lib/i18n";
import { faqBySlug, FAQ, pick, type L3 } from "@/lib/site";
export function generateStaticParams() { return FAQ.map((f) => ({ slug: f.slug })); }
export default async function Article({ params }: { params: Promise<{ slug: string }> }) {
  const f = faqBySlug((await params).slug); if (!f) notFound();
  const lang = await getLang(); const t = (v: L3) => pick(v, lang);
  return (<SiteLayout><PageHead title={t(f.q)} /><div className="mx-auto max-w-2xl space-y-4 px-4 pb-16 leading-relaxed"><p>{t(f.a)}</p><Link className="text-brand-600" href="/help">← {pick({ fr: "Centre d’aide", en: "Help center", ar: "مركز المساعدة" }, lang)}</Link></div></SiteLayout>);
}
