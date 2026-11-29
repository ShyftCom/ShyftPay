import { notFound } from "next/navigation";
import SiteLayout, { PageHead } from "@/components/SiteLayout";
import { getLang } from "@/lib/i18n";
import { q } from "@/lib/db";
import { legalBySlug, LEGAL, DRAFT_NOTICE, pick, type L3 } from "@/lib/site";
export const dynamic = "force-dynamic";
export function generateStaticParams() { return LEGAL.map((d) => ({ doc: d.slug })); }
export default async function LegalDoc({ params }: { params: Promise<{ doc: string }> }) {
  const d = legalBySlug((await params).doc); if (!d) notFound();
  const lang = await getLang(); const t = (v: L3) => pick(v, lang);
  const pol = d.slug === "buyer-protection" ? await q<{ category: string; days: number }>("select distinct on (category) category, days from protection_policies order by category, version desc") : [];
  return (<SiteLayout><PageHead title={t(d.title)} sub={t(d.summary)} />
    <div className="mx-auto max-w-2xl space-y-5 px-4 pb-16 leading-relaxed">
      <p role="note" className="rounded border border-rose-300 bg-rose-50 p-3 text-sm font-semibold text-rose-800 dark:bg-rose-950 dark:text-rose-200">{t(DRAFT_NOTICE)}</p>
      {d.sections.map((s, i) => <section key={i}><h2 className="font-semibold">{t(s.h)}</h2><p className="mt-1 text-sm text-zinc-700 dark:text-zinc-300">{t(s.p)}</p></section>)}
      {pol.length > 0 && <ul className="card text-sm">{pol.map((r) => <li key={r.category} className="flex justify-between"><span>{r.category}</span><span className="font-mono">{r.days} d</span></li>)}</ul>}
    </div></SiteLayout>);
}
