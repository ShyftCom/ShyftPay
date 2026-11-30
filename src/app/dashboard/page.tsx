import Link from "next/link";
import { q, num } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { money } from "@/lib/format";
import { Shell } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { getT } from "@/lib/i18n";
import Dismissible from "@/components/Dismissible";
import TodayChart from "@/components/TodayChart";

const OK = "('succeeded','partially_refunded','refunded')";
const L = {
  fr: { today: "Aujourd’hui", payout: "Régler les fonds", gross: "Volume brut", yesterday: "Hier", balance: "Solde net (sandbox)", payouts: "Règlements", view: "Voir", none: "—", overview: "Votre aperçu", reco: "Recommandations", close: "Fermer", apiKeys: "Clés API", apiHint: "Intégrez ShyftPay avec des clés secrètes.", secret: "Clé secrète", noKey: "Aucune clé active", goKeys: "Aller aux clés API",
    r1t: "Terminez la vérification de votre entreprise pour activer les règlements.", r1a: "Continuer l’inscription", r2t: "Encaissez sans code avec un lien de paiement.", r2a: "Créer un lien de paiement", r3t: "Ajoutez un collègue avec le bon niveau d’accès.", r3a: "Inviter l’équipe", r4t: "Facturez vos clients avec des factures numérotées.", r4a: "Créer une facture",
    pays7: "Paiements (7 j)", success: "taux de succès", cust30: "Clients (30 j)", disputes: "Litiges ouverts", settle: "Règlements demandés", sandbox: "Sandbox : aucun fonds réel. Solde = écritures comptables internes.", day0: "00:00", dayN: "24:00" },
  en: { today: "Today", payout: "Pay out funds", gross: "Gross volume", yesterday: "Yesterday", balance: "Net balance (sandbox)", payouts: "Payouts", view: "View", none: "—", overview: "Your overview", reco: "Recommendations", close: "Close", apiKeys: "API keys", apiHint: "Set up integrations with secret keys.", secret: "Secret key", noKey: "No active key", goKeys: "Go to API keys",
    r1t: "Finish verifying your business to enable settlements.", r1a: "Continue onboarding", r2t: "Get paid with no code using a payment link.", r2a: "Create a payment link", r3t: "Add a teammate with the right level of access.", r3a: "Invite your team", r4t: "Bill customers with numbered invoices.", r4a: "Create an invoice",
    pays7: "Payments (7d)", success: "success rate", cust30: "Customers (30d)", disputes: "Open disputes", settle: "Settlements requested", sandbox: "Sandbox: no real funds. Balance = internal ledger entries.", day0: "12:00 AM", dayN: "12:00 AM" },
  ar: { today: "اليوم", payout: "تسوية الأموال", gross: "الحجم الإجمالي", yesterday: "أمس", balance: "الرصيد الصافي (تجريبي)", payouts: "التسويات", view: "عرض", none: "—", overview: "نظرة عامة", reco: "توصيات", close: "إغلاق", apiKeys: "مفاتيح API", apiHint: "أعدّ التكاملات باستخدام المفاتيح السرية.", secret: "المفتاح السري", noKey: "لا مفتاح نشط", goKeys: "الانتقال إلى مفاتيح API",
    r1t: "أكمل التحقق من نشاطك لتفعيل التسويات.", r1a: "متابعة التسجيل", r2t: "حصّل بلا برمجة عبر رابط دفع.", r2a: "إنشاء رابط دفع", r3t: "أضف زميلًا بمستوى الوصول المناسب.", r3a: "دعوة الفريق", r4t: "فوتر عملاءك بفواتير مرقّمة.", r4a: "إنشاء فاتورة",
    pays7: "المدفوعات (7 أيام)", success: "نسبة النجاح", cust30: "العملاء (30 يومًا)", disputes: "نزاعات مفتوحة", settle: "تسويات مطلوبة", sandbox: "تجريبي: لا أموال حقيقية. الرصيد = قيود دفتر داخلية.", day0: "00:00", dayN: "24:00" },
} as const;

export default async function Today() {
  const u = await requireUser("merchant", "payments:read"); const { lang } = await getT(); const x = L[lang as keyof typeof L] ?? L.fr; const org = u.org_id;
  const nowHour = num((await q<{ h: number }>("select extract(hour from now())::int h"))[0].h); // same clock/timezone as the hourly buckets below
  const rows = await q<{ h: number; t: boolean; amt: string }>(
    `select extract(hour from created_at)::int h, (created_at >= date_trunc('day', now())) t, amount_minor amt from payments
     where org_id=$1 and status in ${OK} and created_at >= date_trunc('day', now()) - interval '1 day'`, [org]);
  const bucket = (t: boolean) => { const a = Array<number>(24).fill(0); for (const r of rows) if (r.t === t) a[r.h] += num(r.amt); let c = 0; return a.map((v) => (c += v)); };
  const today = bucket(true), yest = bucket(false); const todayTotal = today[nowHour] ?? 0, yestSoFar = yest[nowHour] ?? 0;
  const bal = (await q<Record<string, string>>(`select coalesce(sum(amount_minor-fee_minor-refunded_minor) filter (where status in ${OK}),0) net from payments where org_id=$1`, [org]))[0];
  const sets = await q<{ status: string; amt: string }>("select status, coalesce(sum(amount_minor),0) amt from settlements where org_id=$1 group by status", [org]);
  const sAmt = (k: string) => num(sets.find((r) => r.status === k)?.amt ?? 0);
  const netBalance = num(bal.net) - sAmt("confirmed") - sAmt("requested");
  const lastPayout = (await q<{ amt: string }>("select amount_minor amt from settlements where org_id=$1 and status='confirmed' order by confirmed_at desc nulls last limit 1", [org]))[0];
  const ov = (await q<Record<string, string>>(
    `select (select count(*) from payments where org_id=$1 and created_at > now() - interval '7 days') p7,
            (select count(*) from payments where org_id=$1 and status in ${OK} and created_at > now() - interval '7 days') ok7,
            (select count(distinct customer_email) from payments where org_id=$1 and customer_email is not null and created_at > now() - interval '30 days') c30,
            (select count(*) from disputes d join orders o on o.id=d.order_id where o.org_id=$1 and d.status in ('open','under_review')) dis,
            (select count(*) from settlements where org_id=$1 and status='requested') req,
            (select status from organizations where id=$1) org_status`, [org]))[0];
  const key = (await q<{ prefix: string }>("select prefix from api_keys where org_id=$1 and revoked_at is null and (expires_at is null or expires_at > now()) order by created_at desc limit 1", [org]))[0];
  const recs: [string, string, string][] = [];
  if (ov.org_status === "draft") recs.push([x.r1t, x.r1a, "/dashboard/onboarding"]);
  recs.push([x.r2t, x.r2a, "/dashboard/links"], [x.r4t, x.r4a, "/dashboard/invoices"]);
  if (can(u.role, "team:manage")) recs.push([x.r3t, x.r3a, "/dashboard/team"]);
  const rate = num(ov.p7) ? Math.round((num(ov.ok7) / num(ov.p7)) * 100) : null;
  const tile = (label: string, value: string, hint: string | null, href: string) => <Link key={label} href={href} className="card block p-4 hover:shadow-md"><div className="text-sm text-on-surface-variant">{label}</div><div className="mt-1 text-[20px] leading-7 text-on-surface">{value}</div>{hint && <div className="mt-0.5 text-xs text-on-surface-variant">{hint}</div>}</Link>;
  return (
    <Shell title={x.today} nav={merchantNav} user={u} actions={can(u.role, "transfers:create") ? <Link className="btn-ghost" href="/dashboard/transfers">{x.payout}</Link> : undefined}>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-10">
          <section>
            <div className="mb-3 flex flex-wrap gap-x-12 gap-y-3">
              <div><div className="text-sm text-on-surface">{x.gross}</div><div className="text-[20px] leading-7 text-on-surface">{money(todayTotal, "DZD", lang)}</div></div>
              <div><div className="text-sm text-on-surface-variant">{x.yesterday}</div><div className="text-[20px] leading-7 text-on-surface-variant">{money(yestSoFar, "DZD", lang)}</div></div>
            </div>
            <TodayChart today={today} yesterday={yest} nowHour={nowHour} startLabel={x.day0} endLabel={x.dayN} />
          </section>
          <section className="grid gap-8 sm:grid-cols-2">
            <div><div className="flex items-baseline justify-between"><span className="text-sm font-medium text-on-surface">{x.balance}</span><Link className="auth-link text-sm" href="/dashboard/balances">{x.view}</Link></div><div className="mt-1 text-[20px] leading-7 text-on-surface">{money(netBalance, "DZD", lang)}</div></div>
            <div><div className="flex items-baseline justify-between"><span className="text-sm font-medium text-on-surface">{x.payouts}</span><Link className="auth-link text-sm" href="/dashboard/payouts">{x.view}</Link></div><div className="mt-1 text-[20px] leading-7 text-on-surface">{lastPayout ? money(lastPayout.amt, "DZD", lang) : x.none}</div></div>
          </section>
          <section>
            <h2 className="mb-4 text-[28px] font-bold leading-9 text-on-surface">{x.overview}</h2>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {tile(x.pays7, ov.p7, rate == null ? null : `${rate}% ${x.success}`, "/dashboard/transactions")}
              {tile(x.cust30, ov.c30, null, "/dashboard/customers")}
              {tile(x.disputes, ov.dis, null, "/dashboard/transactions?status=disputed")}
              {tile(x.settle, ov.req, null, "/dashboard/payouts?tab=pending")}
            </div>
            <p className="mt-4 text-xs text-on-surface-variant">{x.sandbox}</p>
          </section>
        </div>
        <aside className="min-w-0 space-y-4">
          <Dismissible id="reco" label={x.close}>
            <div className="rounded-lg bg-surface-container-low p-4">
              <h2 className="mb-3 pe-6 text-base font-bold text-on-surface">{x.reco}</h2>
              <div className="space-y-4">{recs.slice(0, 3).map(([t, a, h]) => <div key={h}><p className="text-sm text-on-surface">{t}</p><Link className="auth-link mt-1 inline-block text-sm" href={h}>{a}</Link></div>)}</div>
              <h3 className="mb-1 mt-6 text-base font-bold text-on-surface">{x.apiKeys}</h3>
              <p className="text-sm text-on-surface-variant">{x.apiHint}</p>
              <div className="mt-3 flex items-center justify-between border-t border-outline-variant pt-3 text-sm"><span className="text-on-surface">{x.secret}</span><span className="font-mono text-xs text-on-surface-variant">{key ? `${key.prefix}••••••••` : x.noKey}</span></div>
              <Link className="auth-link mt-3 inline-block text-sm" href="/dashboard/developers">{x.goKeys}</Link>
            </div>
          </Dismissible>
        </aside>
      </div>
    </Shell>);
}
