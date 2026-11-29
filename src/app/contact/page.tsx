import Link from "next/link";
import SiteLayout, { PageHead } from "@/components/SiteLayout";
import { getLang } from "@/lib/i18n";
import { pick, type L3 } from "@/lib/site";
const l = (fr: string, en: string, ar: string): L3 => ({ fr, en, ar });
export default async function Contact() {
  const lang = await getLang(); const t = (v: L3) => pick(v, lang);
  return (<SiteLayout><PageHead title={t(l("Contact", "Contact", "اتصل بنا"))} sub={t(l("Tout passe par notre formulaire : vous recevez un lien de suivi personnel par email.", "Everything goes through our form: you get a personal tracking link by email.", "كل شيء عبر النموذج: تتلقى رابط متابعة شخصيًا بالبريد."))} />
    <div className="mx-auto max-w-xl space-y-3 px-4 pb-16 text-center"><Link className="btn" href="/support">{t(l("Ouvrir une demande", "Open a request", "فتح طلب"))}</Link><p className="text-sm text-zinc-500">{t(l("Sécurité, vulnérabilités, presse ou partenariats : choisissez la catégorie correspondante. Aucune adresse ou téléphone n’est publié tant que l’entité légale n’est pas constituée.", "Security, vulnerabilities, press or partnerships: pick the matching category. No address or phone is published until the legal entity is set up.", "الأمان أو الثغرات أو الصحافة أو الشراكات: اختر الفئة المناسبة. لا يُنشر عنوان أو هاتف حتى تأسيس الكيان القانوني."))}</p></div></SiteLayout>);
}
