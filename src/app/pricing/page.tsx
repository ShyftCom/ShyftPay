import SiteLayout, { PageHead } from "@/components/SiteLayout";
import { getLang } from "@/lib/i18n";
import { q } from "@/lib/db";
import { FEE_BPS } from "@/lib/payments";
import { estimateFee } from "@/lib/transfers";
import { DEFAULT_SLA } from "@/lib/support";
import { money } from "@/lib/format";
import { pick, type L3 } from "@/lib/site";
const l = (fr: string, en: string, ar: string): L3 => ({ fr, en, ar });
export const dynamic = "force-dynamic";
export default async function Pricing() {
  const lang = await getLang(); const t = (v: L3) => pick(v, lang);
  const pol = await q<{ category: string; days: number }>("select distinct on (category) category, days from protection_policies order by category, version desc");
  return (<SiteLayout><PageHead title={t(l("Tarifs", "Pricing", "الأسعار"))} sub={t(l("Valeurs par défaut du sandbox : ce n’est pas une offre commerciale. Les frais d’une transaction sont figés au moment du paiement.", "Sandbox defaults: not a commercial offer. Fees for a transaction are frozen at payment time.", "قيم تجريبية افتراضية: ليست عرضًا تجاريًا. رسوم المعاملة تُثبّت وقت الدفع."))} />
    <div className="mx-auto max-w-3xl space-y-4 px-4 pb-16 text-sm">
      <div className="card"><h3 className="font-semibold">{t(l("Paiements", "Payments", "المدفوعات"))}</h3><p className="mt-1"><span className="font-mono tabular-nums">{(FEE_BPS / 100).toFixed(2)} %</span> {t(l("par paiement réussi", "per successful payment", "لكل دفعة ناجحة"))}</p><p className="text-xs text-zinc-500">{t(l("Exemple : 2 500,00 DZD → frais", "Example: DZD 2,500.00 → fee", "مثال: 2,500.00 د.ج ← الرسوم"))} <span className="font-mono">{money(Math.floor(250000 * FEE_BPS / 10000), "DZD", lang)}</span></p></div>
      <div className="card"><h3 className="font-semibold">{t(l("Virements", "Transfers", "التحويلات"))}</h3><p className="mt-1"><span className="font-mono tabular-nums">0,40 %</span> {t(l("(minimum", "(minimum", "(الحد الأدنى"))} <span className="font-mono">{money(estimateFee(0), "DZD", lang)}</span>)</p></div>
      <div className="card"><h3 className="font-semibold">{t(l("Protection acheteur — durées", "Buyer protection — periods", "حماية المشتري — المدد"))}</h3><ul className="mt-1 grid grid-cols-2 gap-1">{pol.map((r) => <li key={r.category} className="flex justify-between"><span>{r.category}</span><span className="font-mono">{r.days} {t(l("j", "d", "يوم"))}</span></li>)}</ul></div>
      <div className="card"><h3 className="font-semibold">{t(l("Support — délais cibles", "Support — target times", "الدعم — المدد المستهدفة"))}</h3><ul className="mt-1">{Object.entries(DEFAULT_SLA).map(([k, [a, b]]) => <li key={k} className="flex justify-between"><span>{k}</span><span className="font-mono">{a} min / {Math.round(b / 60)} h</span></li>)}</ul></div>
      <p className="text-xs text-zinc-500">{t(l("Les cartes, comptes et services bancaires dépendent de contrats avec des partenaires agréés : aucun tarif n’est publié tant qu’ils ne sont pas actifs.", "Cards, accounts and banking services depend on contracts with authorized partners: no price is published until they are active.", "البطاقات والحسابات والخدمات البنكية تعتمد على عقود مع شركاء معتمدين: لا تُنشر أسعار حتى تُفعّل."))}</p>
    </div></SiteLayout>);
}
