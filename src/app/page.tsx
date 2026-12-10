import Link from "next/link";
import SiteLayout from "@/components/SiteLayout";
import { getLang } from "@/lib/i18n";
import { FEE_BPS } from "@/lib/payments";
import { PRODUCTS, pick, type L3 } from "@/lib/site";
const l = (fr: string, en: string, ar: string): L3 => ({ fr, en, ar });
const Icon = ({ n, className = "" }: { n: string; className?: string }) => <span aria-hidden="true" className={`material-symbols-outlined ${className}`}>{n}</span>;

/** Landing page — ShyftPay 2027 design (canvas "ShyftPay 2027 Platform Design", Website artboard). Sandbox / non-custodial wording kept. */
export default async function Home() {
  const lang = await getLang(); const t = (v: L3) => pick(v, lang);
  const rate = (FEE_BPS / 100).toFixed(FEE_BPS % 100 ? (FEE_BPS % 10 ? 2 : 1) : 0);
  const steps: [string, L3, L3][] = [
    ["credit_card", l("L’acheteur paie", "The buyer pays", "المشتري يدفع"), l("Au checkout ou via un lien de paiement, par carte avec 3-D Secure.", "At your checkout or through a payment link, by card with 3-D Secure.", "عبر صفحة الدفع أو رابط دفع، بالبطاقة مع 3-D Secure.")],
    ["lock", l("Le paiement est protégé", "The payment is protected", "الدفعة محمية"), l("Vous voyez le paiement confirmé et pouvez expédier tout de suite.", "You see the confirmed payment and can ship right away.", "ترى الدفعة مؤكدة ويمكنك الشحن فورًا.")],
    ["local_shipping", l("La commande est livrée", "The order is delivered", "يتم تسليم الطلب"), l("Le statut arrive du transporteur ; l’acheteur peut signaler un problème.", "Delivery status arrives from the carrier; the buyer can report a problem.", "تصل حالة التسليم من شركة الشحن؛ ويمكن للمشتري الإبلاغ عن مشكلة.")],
    ["account_balance", l("Vous êtes réglé", "You get settled", "تتم تسويتك"), l("Après la période de protection sans litige, le règlement peut être demandé.", "After the protection period with no dispute, settlement can be requested.", "بعد انتهاء فترة الحماية دون نزاع، يمكن طلب التسوية.")],
  ];
  const cod: [L3, L3][] = [
    [l("Colis refusés", "Refused parcels", "طرود مرفوضة"), l("L’acheteur commande en paiement à la livraison et refuse à la porte. Vous payez le transport aller et retour.", "Buyers order cash-on-delivery and say no at the door. You pay delivery both ways.", "يطلب المشتري بالدفع عند الاستلام ثم يرفض عند الباب. وتدفع أنت الشحن ذهابًا وإيابًا.")],
    [l("De l’argent à récupérer", "Cash you have to chase", "أموال يجب ملاحقتها"), l("Les transporteurs encaissent et reversent des jours plus tard, avec des écarts à rapprocher.", "Carriers collect cash and pay it back days later, with gaps to reconcile.", "تحصّل شركات الشحن النقود وتعيدها بعد أيام، مع فروقات يجب مطابقتها.")],
    [l("Une confiance à sens unique", "Trust runs one way", "ثقة في اتجاه واحد"), l("L’acheteur craint de payer d’avance ; le vendeur craint d’expédier sans être payé.", "Buyers fear paying first; sellers fear shipping to someone who won’t pay.", "يخشى المشتري الدفع مسبقًا، ويخشى البائع الشحن دون أن يُدفع له.")],
  ];
  const sp: [L3, L3][] = [
    [l("Payé dès la commande", "Paid at checkout", "مدفوع عند الطلب"), l("L’acheteur paie au checkout ; la commande reste suivie jusqu’à la livraison confirmée.", "The buyer pays at checkout; the order is tracked until confirmed delivery.", "يدفع المشتري عند الطلب، ويُتتبّع الطلب حتى التسليم المؤكد.")],
    [l("Rapprochement automatique", "Automatic reconciliation", "مطابقة تلقائية"), l("Chaque paiement, frais et règlement est relié à une commande.", "Every payment, fee and settlement is tied to an order.", "كل دفعة ورسوم وتسوية مرتبطة بطلب.")],
    [l("Un tiers neutre", "A neutral party", "طرف محايد"), l("En cas de problème, chaque partie ouvre un dossier et ShyftPay tranche sur pièces.", "If something goes wrong, either side opens a case and ShyftPay decides from the evidence.", "عند حدوث مشكلة، يفتح أي طرف ملفًا ويقرر ShyftPay بناءً على الأدلة.")],
  ];
  const events = ["payment.succeeded", "order.delivered", "dispute.opened", "dispute.resolved", "settlement.confirmed", "refund.created"];
  return (
    <SiteLayout>
      {/* hero */}
      <section className="mx-auto max-w-6xl px-4 pb-14 pt-10 sm:px-6">
        <div className="flex flex-wrap items-center gap-12">
          <div className="sp-rise flex min-w-0 flex-[1_1_480px] flex-col gap-6">
            <span className="inline-flex w-fit items-center gap-2 rounded-full bg-surface-container-low py-1.5 pe-3 ps-1.5 text-[13px] font-semibold shadow-[inset_0_0_0_1px_var(--k-outline-variant),var(--sp-sh)]"><span className="chip bg-primary-fixed text-primary">Sandbox</span>{t(l("Paiements en ligne pour l’e-commerce algérien", "Online payments for Algerian e-commerce", "مدفوعات إلكترونية للتجارة الإلكترونية الجزائرية"))}</span>
            <h1 className="text-[clamp(40px,6vw,62px)] font-bold leading-[1.0] tracking-[-0.045em]">{t(l("Encaissez avant d’expédier.", "Get paid before you ship.", "حصّل قبل أن تشحن."))}<br /><span className="sp-grad-text">{t(l("Votre acheteur reste protégé", "Your buyer stays protected", "ويبقى مشتريك محميًا"))}</span> {t(l("jusqu’à la livraison.", "until it arrives.", "حتى التسليم."))}</h1>
            <p className="max-w-xl text-lg leading-relaxed text-on-surface-variant">{t(l("ShyftPay protège chaque paiement entre l’acheteur et le vendeur : l’acheteur paie par carte, vous expédiez en sachant que la commande est payée, et le règlement suit la livraison. Moins de colis refusés, plus d’argent à courir.", "ShyftPay protects each payment between buyer and seller: the buyer pays by card, you ship knowing the order is paid, and settlement follows delivery. Fewer refused parcels, no cash to chase.", "يحمي ShyftPay كل دفعة بين المشتري والبائع: يدفع المشتري بالبطاقة، وتشحن وأنت تعلم أن الطلب مدفوع، وتأتي التسوية بعد التسليم. طرود مرفوضة أقل، ولا أموال للملاحقة."))}</p>
            <div className="flex flex-wrap gap-2.5"><Link className="btn" href="/register">{t(l("Ouvrir un compte marchand", "Open a merchant account", "افتح حساب تاجر"))} <Icon n="arrow_forward" className="ms-1 text-[18px] rtl:rotate-180" /></Link><Link className="btn-ghost" href="/products/buyer-protection">{t(l("Voir la protection", "See how protection works", "كيف تعمل الحماية"))}</Link><Link className="btn-ghost" href="/customer-login">{t(l("Espace acheteur", "Buyer area", "فضاء المشتري"))}</Link></div>
            <ul className="flex flex-wrap gap-x-5 gap-y-2 text-[13.5px] text-on-surface-variant">{[l(`${rate} % par paiement (sandbox)`, `${rate}% per payment (sandbox)`, `${rate}٪ لكل دفعة (تجريبي)`), l("Règlements vers votre RIB", "Settlements to your RIB", "تسويات إلى حسابك البنكي"), l("ShyftCom, Shopify, WooCommerce", "ShyftCom, Shopify, WooCommerce", "ShyftCom وShopify وWooCommerce")].map((x, i) => <li key={i} className="flex items-center gap-1.5"><Icon n="check" className="text-[18px] text-tertiary" />{t(x)}</li>)}</ul>
          </div>
          <div className="flex min-w-0 flex-[1_1_380px] justify-center">
            <div className="card sp-tk sp-float flex w-full max-w-[440px] flex-col gap-4 !p-[22px] !shadow-[inset_0_0_0_1px_var(--k-outline-variant),var(--sp-sh2)]">
              <div className="flex items-center justify-between"><span className="flex items-center gap-2.5"><span className="flex size-9 items-center justify-center rounded-full bg-primary-fixed text-[13px] font-bold text-primary">SW</span><span className="flex flex-col"><strong className="text-sm">SWERVEE</strong><span className="text-xs text-on-surface-variant">{t(l("Marchand vérifié", "Verified merchant", "تاجر موثّق"))}</span></span></span><span className="chip bg-tertiary/10 text-tertiary">{t(l("Protégé", "Protected", "محمي"))}</span></div>
              <div className="flex items-end justify-between rounded-[14px] bg-surface-container-high p-3.5"><span className="text-[13px] text-on-surface-variant">Oud Royal 100 ml · ×1</span><span className="money text-[26px] font-semibold tracking-[-0.04em]">12 450<span className="ms-1 text-xs text-on-surface-variant">DA</span></span></div>
              <div className="flex gap-2">{["CIB", "Edahabia"].map((m, i) => <span key={m} className={`flex h-11 flex-1 items-center justify-center gap-2 rounded-xl text-[13px] font-semibold ${i ? "shadow-[inset_0_0_0_1px_var(--k-outline-variant)]" : "shadow-[inset_0_0_0_2px_var(--k-primary)]"}`}><Icon n="credit_card" className="text-[18px]" />{m}</span>)}</div>
              <div className="money flex h-11 items-center justify-between rounded-xl px-3.5 text-sm shadow-[inset_0_0_0_1px_var(--k-outline-variant)]"><span className="tracking-[.08em]">6280 •••• •••• 4417</span><span className="text-on-surface-variant">08/29</span></div>
              <span className="btn w-full"><Icon n="lock" className="me-1.5 text-[18px]" />{t(l("Payer 12 450 DA", "Pay 12 450 DA", "ادفع 12 450 د.ج"))}</span>
              <div className="flex flex-col gap-2.5 border-t border-dashed border-outline-variant pt-3.5"><span className="sp-eb !text-[10px]">{t(l("Où en est votre paiement", "Where your payment is", "أين وصلت دفعتك"))}</span>
                <div className="flex gap-1.5">{[l("Payé", "Paid", "مدفوع"), l("Protégé", "Protected", "محمي"), l("Livré", "Delivered", "مُسلَّم"), l("Réglé", "Settled", "مُسوّى")].map((x, i) => <span key={i} className="flex flex-1 flex-col gap-1.5"><span className={`h-1.5 rounded-full ${i < 2 ? "bg-[image:var(--sp-grad)]" : "bg-surface-container-high"}`} /><span className="text-[11.5px] text-on-surface-variant">{t(x)}</span></span>)}</div></div>
            </div>
          </div>
        </div>
      </section>

      {/* accept strip */}
      <section className="border-y border-outline-variant bg-surface-container-low"><div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-8 gap-y-3 px-6 py-4"><span className="sp-eb">{t(l("Accepter et connecter", "Accept and connect", "اقبل واربط"))}</span>{([["credit_card", "CIB"], ["credit_card", "Edahabia"], ["storefront", "ShyftCom"], ["shopping_cart", "Shopify"], ["shopping_cart", "WooCommerce"], ["link", t(l("Liens de paiement", "Payment links", "روابط الدفع"))], ["code", "REST API"]] as const).map(([i, n]) => <span key={n} className="flex items-center gap-2 text-[15px] font-semibold text-on-surface-variant"><Icon n={i} className="text-[19px]" />{n}</span>)}</div></section>

      {/* COD vs ShyftPay */}
      <section className="mx-auto flex max-w-6xl flex-col gap-7 px-4 py-14 sm:px-6">
        <Head eb={t(l("01 — Pourquoi ShyftPay", "01 — Why ShyftPay", "01 — لماذا ShyftPay"))} h={t(l("Le paiement à la livraison fait porter tout le risque au vendeur.", "Cash-on-delivery puts all the risk on the seller.", "الدفع عند الاستلام يُحمّل البائع كل المخاطر."))} />
        <div className="flex flex-wrap gap-4">
          <div className="card flex flex-[1_1_420px] flex-col"><span className="sp-eb">{t(l("Avec le paiement à la livraison", "With cash on delivery", "مع الدفع عند الاستلام"))}</span>{cod.map(([a, b], i) => <Row key={i} ok={false} title={t(a)} body={t(b)} />)}</div>
          <div className="card sp-tk flex flex-[1_1_420px] flex-col"><span className="sp-eb !text-primary">{t(l("Avec ShyftPay", "With ShyftPay", "مع ShyftPay"))}</span>{sp.map(([a, b], i) => <Row key={i} ok title={t(a)} body={t(b)} />)}</div>
        </div>
      </section>

      {/* how it works */}
      <section className="mx-auto flex max-w-6xl flex-col gap-7 px-4 py-10 sm:px-6">
        <Head eb={t(l("02 — Comment ça marche", "02 — How it works", "02 — كيف يعمل"))} h={t(l("Quatre étapes, du checkout au règlement.", "Four steps from checkout to settlement.", "أربع خطوات من الدفع إلى التسوية."))} />
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{steps.map(([i, a, b], k) => <li key={k} className="card flex flex-col gap-3.5 transition-transform hover:-translate-y-0.5"><div className="flex items-center justify-between"><span className="flex size-[42px] items-center justify-center rounded-xl bg-primary-fixed text-primary"><Icon n={i} /></span><span className="mono text-[13px] text-on-surface-variant">0{k + 1}</span></div><strong className="text-lg">{t(a)}</strong><span className="text-sm leading-relaxed text-on-surface-variant">{t(b)}</span></li>)}</ol>
      </section>

      {/* products */}
      <section className="mx-auto flex max-w-6xl flex-col gap-7 px-4 py-10 sm:px-6">
        <Head eb={t(l("03 — Produits", "03 — Products", "03 — المنتجات"))} h={t(l("Un compte. Partout où vous vendez.", "One account. Every place you sell.", "حساب واحد. أينما تبيع."))} />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{PRODUCTS.map((p) => <Link key={p.slug} href={`/products/${p.slug}`} className="card flex gap-3.5"><span className="flex size-[42px] shrink-0 items-center justify-center rounded-xl bg-surface-container-high text-primary"><Icon n={p.icon} /></span><span className="flex flex-col gap-1"><strong className="text-[15px]">{t(p.name)}</strong><span className="text-[13.5px] leading-relaxed text-on-surface-variant">{t(p.tagline)}</span></span></Link>)}</div>
      </section>

      {/* developers */}
      <section className="mx-auto max-w-6xl px-4 py-10 sm:px-6"><div className="flex flex-wrap items-center gap-10">
        <div className="flex flex-[1_1_400px] flex-col gap-5"><Head eb={t(l("04 — Développeurs", "04 — Developers", "04 — المطورون"))} h={t(l("Une API propre, pensée pour les boutiques COD.", "A clean API, made for COD-first stores.", "واجهة برمجية نظيفة لمتاجر الدفع عند الاستلام."))} p={t(l("Mode test dès le premier jour, webhooks signés, requêtes idempotentes et un événement pour chaque étape de la protection.", "Test mode from day one, signed webhooks, idempotent requests and an event for every step of protection.", "وضع اختبار من اليوم الأول، وwebhooks موقعة، وطلبات متكررة آمنة، وحدث لكل مرحلة من الحماية."))} />
          <div className="flex flex-wrap gap-2">{events.map((e) => <span key={e} className="mono rounded-lg bg-surface-container-low px-2.5 py-1.5 text-xs shadow-[inset_0_0_0_1px_var(--k-outline-variant)]">{e}</span>)}</div>
          <div className="flex flex-wrap gap-2.5"><Link className="btn" href="/developers">{t(l("Lire la documentation", "Read the docs", "قراءة الوثائق"))}</Link><Link className="btn-ghost" href="/register">{t(l("Clés sandbox", "Get sandbox keys", "مفاتيح تجريبية"))}</Link></div></div>
        <div className="min-w-0 flex-[1_1_480px]"><pre className="overflow-x-auto p-4 text-[12.5px] leading-[1.7]"><code>{`// ${t(l("Créer un paiement protégé", "Create a protected payment", "إنشاء دفعة محمية"))}
const payment = await shyftpay.payments.create({
  amount: 1245000,          // DZD minor units
  description: "Oud Royal 100 ml",
  category: "physical",
});
// → ${t(l("redirigez l’acheteur vers", "send the buyer to", "وجّه المشتري إلى"))} payment.checkout_url`}</code></pre></div>
      </div></section>

      {/* pricing teaser */}
      <section className="mx-auto max-w-6xl px-4 py-10 sm:px-6"><div className="card sp-tk flex flex-wrap items-center justify-between gap-8 !p-10">
        <div className="flex max-w-xl flex-col gap-3"><span className="sp-eb !text-primary">{t(l("05 — Tarifs", "05 — Pricing", "05 — الأسعار"))}</span><h2 className="!text-[38px] !leading-[1.08] !tracking-[-0.035em]">{t(l("Un seul taux. Seulement quand vous êtes payé.", "One rate. Only when you get paid.", "سعر واحد. فقط عندما تتقاضى."))}</h2><p className="text-on-surface-variant">{t(l("Par paiement réussi, figé au moment du paiement. Valeur par défaut du sandbox.", "Per successful payment, frozen at payment time. Sandbox default.", "لكل دفعة ناجحة، يُثبّت وقت الدفع. قيمة تجريبية افتراضية."))}</p><div className="flex gap-2.5"><Link className="btn" href="/pricing">{t(l("Voir les tarifs", "See pricing", "عرض الأسعار"))}</Link><Link className="btn-ghost" href="/contact">{t(l("Parler aux ventes", "Talk to sales", "تحدث مع المبيعات"))}</Link></div></div>
        <div className="flex items-baseline gap-1.5"><span className="money sp-grad-text text-[110px] font-semibold leading-none tracking-[-0.06em]">{rate}</span><span className="money text-4xl font-semibold text-primary">%</span></div>
      </div></section>

      {/* CTA */}
      <section className="mx-auto max-w-6xl px-4 pb-6 pt-10 sm:px-6"><div className="flex flex-col items-center gap-4 rounded-[28px] bg-[image:var(--sp-grad)] px-8 py-14 text-center text-white shadow-[0_30px_60px_rgba(99,88,238,.35)]">
        <h2 className="max-w-3xl font-bold !text-[clamp(30px,4vw,44px)] !leading-[1.05] !tracking-[-0.035em] !text-white">{t(l("N’expédiez plus sur la confiance. Expédiez avec ShyftPay.", "Stop shipping on trust. Start shipping on ShyftPay.", "توقف عن الشحن على الثقة. اشحن مع ShyftPay."))}</h2>
        <p className="max-w-xl text-white/90">{t(l("Phase sandbox : aucun fonds réel n’est traité. ShyftPay ne détient jamais d’argent.", "Sandbox phase: no real funds are processed. ShyftPay never holds money.", "مرحلة تجريبية: لا تُعالج أموال حقيقية. شيفت باي لا يحتفظ بأي أموال."))}</p>
        <div className="flex flex-wrap justify-center gap-2.5"><Link href="/register" className="rounded-xl bg-white px-5 py-3 text-[15px] font-bold text-[#4A2BAF]">{t(l("Ouvrir un compte marchand", "Open a merchant account", "افتح حساب تاجر"))}</Link><Link href="/contact" className="rounded-xl px-5 py-3 text-[15px] font-semibold text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,.5)]">{t(l("Parler aux ventes", "Talk to sales", "تحدث مع المبيعات"))}</Link></div>
      </div></section>
    </SiteLayout>);
}
const Head = ({ eb, h, p }: { eb: string; h: string; p?: string }) => (
  <div className="flex flex-col gap-3"><span className="sp-eb !text-primary">{eb}</span><h2 className="max-w-3xl text-[clamp(28px,3.4vw,40px)] font-bold leading-[1.08] tracking-[-0.035em]">{h}</h2>{p && <p className="max-w-xl text-[17px] leading-relaxed text-on-surface-variant">{p}</p>}</div>);
const Row = ({ ok, title, body }: { ok: boolean; title: string; body: string }) => (
  <div className="flex gap-3 border-b border-dashed border-outline-variant py-4 last:border-0"><span className={`flex size-[30px] shrink-0 items-center justify-center rounded-[9px] ${ok ? "bg-tertiary/15 text-tertiary" : "bg-error-container text-error"}`}><span aria-hidden="true" className="material-symbols-outlined text-[17px]">{ok ? "check" : "close"}</span></span><div className="flex flex-col gap-1"><strong className="text-[15px]">{title}</strong><span className="text-sm leading-relaxed text-on-surface-variant">{body}</span></div></div>);
