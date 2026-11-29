import Link from "next/link";
import SiteLayout, { PageHead } from "@/components/SiteLayout";
import { getLang } from "@/lib/i18n";
import { FAQ, pick, type L3 } from "@/lib/site";
export default async function Help() {
  const lang = await getLang(); const t = (v: L3) => pick(v, lang);
  const cats = [...new Set(FAQ.map((f) => t(f.cat)))];
  return (<SiteLayout><PageHead title={pick({ fr: "Centre d’aide", en: "Help center", ar: "مركز المساعدة" }, lang)} />
    <div className="mx-auto max-w-3xl space-y-6 px-4 pb-16">{cats.map((c) => <section key={c}><h2 className="mb-2 font-semibold">{c}</h2><ul className="card divide-y text-sm">{FAQ.filter((f) => t(f.cat) === c).map((f) => <li key={f.slug} className="py-2"><Link className="text-brand-600 hover:underline" href={`/help/${f.slug}`}>{t(f.q)}</Link></li>)}</ul></section>)}
      <p className="text-sm text-zinc-500"><Link className="text-brand-600" href="/support">{pick({ fr: "Vous ne trouvez pas ? Contactez le support.", en: "Can’t find it? Contact support.", ar: "لم تجد؟ تواصل مع الدعم." }, lang)}</Link></p></div></SiteLayout>);
}
