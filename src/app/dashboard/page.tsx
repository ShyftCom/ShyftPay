import Link from "next/link";
import { q, num } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { money } from "@/lib/format";
import { Shell, Badge } from "@/components/ui";
import { KpiStrip, Panel, Cell, TD, TDM, TR } from "@/components/ref";
import { dt } from "@/lib/format";
import { merchantNav } from "@/lib/nav";
import { getT } from "@/lib/i18n";
import Dismissible from "@/components/Dismissible";
import TodayChart from "@/components/TodayChart";

const OK = "('succeeded','partially_refunded','refunded')";
const L = {
  fr: { today: "Aujourd’hui", payout: "Régler les fonds", gross: "Volume brut", yesterday: "Hier", balance: "Solde net (sandbox)", payouts: "Règlements", view: "Voir", none: "—", overview: "Votre aperçu", reco: "Recommandations", close: "Fermer", apiKeys: "Clés API", apiHint: "Intégrez ShyftPay avec des clés secrètes.", secret: "Clé secrète", noKey: "Aucune clé active", goKeys: "Aller aux clés API",
    r1t: "Terminez la vérification de votre entreprise pour activer les règlements.", r1a: "Continuer l’inscription", r2t: "Encaissez sans code avec un lien de paiement.", r2a: "Créer un lien de paiement", r3t: "Ajoutez un collègue avec le bon niveau d’accès.", r3a: "Inviter l’équipe", r4t: "Facturez vos clients avec des factures numérotées.", r4a: "Créer une facture",
    pays7: "Paiements (7 j)", success: "taux de succès", cust30: "Clients (30 j)", disputes: "Litiges ouverts", settle: "Règlements demandés", sandbox: "Sandbox : aucun fonds réel. Solde = écritures comptables internes.", day0: "00:00", dayN: "24:00", held: "Sous protection", heldHint: "Réglable après livraison et fin de protection", recent: "Paiements récents", all: "Tous les paiements", attention: "À traiter", unshipped: "commande(s) payée(s) à expédier", ship: "Expédier", pipeline: "Où en est l’argent protégé", st_awaiting_shipment: "Payée, à expédier", st_shipped: "En transit", st_delivered: "Livrée, protection en cours", nothing: "Rien à traiter.", disputesHint: "litige(s) à répondre", answer: "Répondre", buyer: "Acheteur", amount: "Montant", status: "Statut", date: "Date" },
  en: { today: "Today", payout: "Pay out funds", gross: "Gross volume", yesterday: "Yesterday", balance: "Net balance (sandbox)", payouts: "Payouts", view: "View", none: "—", overview: "Your overview", reco: "Recommendations", close: "Close", apiKeys: "API keys", apiHint: "Set up integrations with secret keys.", secret: "Secret key", noKey: "No active key", goKeys: "Go to API keys",
    r1t: "Finish verifying your business to enable settlements.", r1a: "Continue onboarding", r2t: "Get paid with no code using a payment link.", r2a: "Create a payment link", r3t: "Add a teammate with the right level of access.", r3a: "Invite your team", r4t: "Bill customers with numbered invoices.", r4a: "Create an invoice",
    pays7: "Payments (7d)", success: "success rate", cust30: "Customers (30d)", disputes: "Open disputes", settle: "Settlements requested", sandbox: "Sandbox: no real funds. Balance = internal ledger entries.", day0: "12:00 AM", dayN: "12:00 AM", held: "Under protection", heldHint: "Settleable after delivery and the protection period", recent: "Recent payments", all: "All payments", attention: "Needs your attention", unshipped: "paid order(s) to ship", ship: "Ship", pipeline: "Where protected money is", st_awaiting_shipment: "Paid, to ship", st_shipped: "In transit", st_delivered: "Delivered, protection running", nothing: "Nothing to handle.", disputesHint: "dispute(s) to answer", answer: "Answer", buyer: "Buyer", amount: "Amount", status: "Status", date: "Date" },
  ar: { today: "اليوم", payout: "تسوية الأموال", gross: "الحجم الإجمالي", yesterday: "أمس", balance: "الرصيد الصافي (تجريبي)", payouts: "التسويات", view: "عرض", none: "—", overview: "نظرة عامة", reco: "توصيات", close: "إغلاق", apiKeys: "مفاتيح API", apiHint: "أعدّ التكاملات باستخدام المفاتيح السرية.", secret: "المفتاح السري", noKey: "لا مفتاح نشط", goKeys: "الانتقال إلى مفاتيح API",
    r1t: "أكمل التحقق من نشاطك لتفعيل التسويات.", r1a: "متابعة التسجيل", r2t: "حصّل بلا برمجة عبر رابط دفع.", r2a: "إنشاء رابط دفع", r3t: "أضف زميلًا بمستوى الوصول المناسب.", r3a: "دعوة الفريق", r4t: "فوتر عملاءك بفواتير مرقّمة.", r4a: "إنشاء فاتورة",
    pays7: "المدفوعات (7 أيام)", success: "نسبة النجاح", cust30: "العملاء (30 يومًا)", disputes: "نزاعات مفتوحة", settle: "تسويات مطلوبة", sandbox: "تجريبي: لا أموال حقيقية. الرصيد = قيود دفتر داخلية.", day0: "00:00", dayN: "24:00", held: "تحت الحماية", heldHint: "قابل للتسوية بعد التسليم وانتهاء الحماية", recent: "المدفوعات الأخيرة", all: "كل المدفوعات", attention: "يتطلب انتباهك", unshipped: "طلب(ات) مدفوعة للشحن", ship: "شحن", pipeline: "أين توجد الأموال المحمية", st_awaiting_shipment: "مدفوع، للشحن", st_shipped: "قيد النقل", st_delivered: "مُسلّم، الحماية جارية", nothing: "لا شيء للمعالجة.", disputesHint: "نزاع(ات) للرد", answer: "رد", buyer: "المشتري", amount: "المبلغ", status: "الحالة", date: "التاريخ" },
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
  const held = await q<{ status: string; n: string; amt: string }>(`select o.status, count(*) n, coalesce(sum(p.amount_minor - p.refunded_minor),0) amt from orders o join payments p on p.id=o.payment_id
    where o.org_id=$1 and not exists(select 1 from settlements s where s.order_id=o.id) and o.status in ('awaiting_shipment','shipped','delivered') and p.amount_minor > p.refunded_minor group by o.status`, [org]);
  const heldTotal = held.reduce((a, h) => a + num(h.amt), 0); const heldOf = (k: string) => held.find((h) => h.status === k);
  const recent = await q<{ id: string; amount_minor: string; currency: string; status: string; customer_email: string | null; description: string | null; created_at: string }>("select id,amount_minor,currency,status,customer_email,description,created_at from payments where org_id=$1 order by created_at desc limit 6", [org]);
  const rate = num(ov.p7) ? Math.round((num(ov.ok7) / num(ov.p7)) * 100) : null;
  const tile = (label: string, value: string, hint: string | null, href: string) => <Link key={label} href={href} className="card block p-4 hover:shadow-md"><div className="sp-eb">{label}</div><div className="mono mt-1.5 text-[22px] font-semibold leading-7 tracking-[-0.03em] text-on-surface">{value}</div>{hint && <div className="mt-0.5 text-xs text-on-surface-variant">{hint}</div>}</Link>;
  return (
    <Shell title={x.today} nav={merchantNav} user={u} actions={<>{can(u.role, "commerce:manage") && <Link className="btn-ghost" href="/dashboard/links">{x.r2a}</Link>}{can(u.role, "transfers:create") && <Link className="btn" href="/dashboard/transfers">{x.payout}</Link>}</>}>
      <div className="space-y-4">
        <KpiStrip items={[
          { label: x.gross + " · " + x.today, value: money(todayTotal, "DZD", lang), hint: `${x.yesterday} : ${money(yestSoFar, "DZD", lang)}`, delta: yestSoFar ? `${todayTotal >= yestSoFar ? "+" : ""}${Math.round(((todayTotal - yestSoFar) / yestSoFar) * 100)} %` : undefined, tone: todayTotal >= yestSoFar ? "ok" : "bad" },
          { label: x.held, value: money(heldTotal, "DZD", lang), hint: x.heldHint, delta: `${held.reduce((a, h) => a + num(h.n), 0)}`, tone: "info" },
          { label: x.balance, value: money(netBalance, "DZD", lang), hint: lastPayout ? `${x.payouts} : ${money(lastPayout.amt, "DZD", lang)}` : undefined, tone: "ok" },
          { label: x.disputes, value: ov.dis, hint: `${x.settle} : ${ov.req}`, delta: num(ov.dis) ? "!" : undefined, tone: "bad" },
        ]} />
        <div className="flex flex-wrap items-start gap-4">
          <Panel className="min-w-0 flex-[2_1_560px]" title={x.gross} sub={`${x.today} · ${x.yesterday}`}>
            <TodayChart today={today} yesterday={yest} nowHour={nowHour} startLabel={x.day0} endLabel={x.dayN} />
          </Panel>
          <Panel className="min-w-0 flex-[1_1_340px]" title={x.held} sub={x.pipeline}>
            <div className="flex flex-col">{(["awaiting_shipment", "shipped", "delivered"] as const).map((k) => { const h = heldOf(k); const a = num(h?.amt ?? 0); const c = { awaiting_shipment: "bg-warning", shipped: "bg-secondary", delivered: "bg-primary" }[k];
              return <div key={k} className="flex flex-col gap-1.5 border-b border-dashed border-outline-variant py-3 last:border-0"><div className="flex items-center justify-between gap-2"><span className="flex items-center gap-2 text-sm font-semibold text-on-surface"><span className={`size-2 rounded-full ${c}`} />{x[`st_${k}`]}</span><span className="mono text-[13px] font-semibold">{money(a, "DZD", lang)}</span></div><div className="text-xs text-on-surface-variant">{h?.n ?? 0}</div><div className="h-1.5 overflow-hidden rounded-full bg-surface-container-high"><div className={`h-full rounded-full ${c}`} style={{ width: `${heldTotal ? Math.round((a / heldTotal) * 100) : 0}%` }} /></div></div>; })}</div>
          </Panel>
        </div>
        <div className="flex flex-wrap items-start gap-4">
          <Panel className="min-w-0 flex-[2_1_560px]" flush title={x.recent} actions={<Link className="btn-ghost !min-h-[38px] text-[13px]" href="/dashboard/transactions">{x.all}</Link>}>
            <div className="w-full overflow-x-auto"><table className="w-full min-w-[520px] text-left" data-ref=""><thead><tr><th>{x.buyer}</th><th className="text-right">{x.amount}</th><th>{x.status}</th><th className="text-right">{x.date}</th></tr></thead>
              <tbody>{recent.map((r, i) => <tr key={r.id} className={TR}><td className={TD}><Link href={`/dashboard/payments/${r.id}`}><Cell name={r.customer_email ?? r.description ?? "—"} sub={`pay_${r.id.replaceAll("-", "").slice(0, 12)}`} i={i} /></Link></td><td className={`${TD} mono text-right font-semibold`}>{money(r.amount_minor, r.currency, lang)}</td><td className={TD}><Badge s={r.status} /></td><td className={`${TDM} text-right !whitespace-normal`}>{dt(r.created_at)}</td></tr>)}</tbody></table>
              {!recent.length && <p className="p-4 text-sm text-on-surface-variant">{x.none}</p>}</div>
          </Panel>
          <aside className="flex min-w-0 flex-[1_1_340px] flex-col gap-4">
            <Panel title={x.attention}>
              <div className="flex flex-col">
                {num(ov.dis) > 0 && <div className="flex items-center gap-3 border-b border-dashed border-outline-variant py-3"><span className="flex size-[34px] items-center justify-center rounded-[10px] bg-error-container text-error"><span aria-hidden="true" className="material-symbols-outlined text-[18px]">gavel</span></span><span className="flex-1 text-sm"><strong>{ov.dis}</strong> {x.disputesHint}</span><Link className="btn-ghost !min-h-[38px] text-[13px]" href="/dashboard/orders">{x.answer}</Link></div>}
                {num(heldOf("awaiting_shipment")?.n ?? 0) > 0 && <div className="flex items-center gap-3 border-b border-dashed border-outline-variant py-3"><span className="flex size-[34px] items-center justify-center rounded-[10px] bg-warning/15 text-warning"><span aria-hidden="true" className="material-symbols-outlined text-[18px]">local_shipping</span></span><span className="flex-1 text-sm"><strong>{heldOf("awaiting_shipment")?.n}</strong> {x.unshipped}</span><Link className="btn-ghost !min-h-[38px] text-[13px]" href="/dashboard/orders">{x.ship}</Link></div>}
                {!num(ov.dis) && !num(heldOf("awaiting_shipment")?.n ?? 0) && <p className="py-2 text-sm text-on-surface-variant">{x.nothing}</p>}
              </div>
            </Panel>
            <Dismissible id="reco" label={x.close}>
              <div className="sp-panel bg-surface-container-low p-[22px]">
                <h2 className="mb-3 pe-6 text-[17px] font-bold text-on-surface">{x.reco}</h2>
                <div className="space-y-4">{recs.slice(0, 3).map(([t, a, h]) => <div key={h}><p className="text-sm text-on-surface">{t}</p><Link className="auth-link mt-1 inline-block text-sm font-semibold" href={h}>{a}</Link></div>)}</div>
                <h3 className="mb-1 mt-6 text-base font-bold text-on-surface">{x.apiKeys}</h3>
                <p className="text-sm text-on-surface-variant">{x.apiHint}</p>
                <div className="mt-3 flex items-center justify-between border-t border-outline-variant pt-3 text-sm"><span className="text-on-surface">{x.secret}</span><span className="mono text-xs text-on-surface-variant">{key ? `${key.prefix}••••••••` : x.noKey}</span></div>
                <Link className="auth-link mt-3 inline-block text-sm font-semibold" href="/dashboard/developers">{x.goKeys}</Link>
              </div>
            </Dismissible>
          </aside>
        </div>
        <section>
          <h2 className="mb-3 text-[17px] font-bold text-on-surface">{x.overview}</h2>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {tile(x.pays7, ov.p7, rate == null ? null : `${rate}% ${x.success}`, "/dashboard/transactions")}
            {tile(x.cust30, ov.c30, null, "/dashboard/customers")}
            {tile(x.disputes, ov.dis, null, "/dashboard/transactions?status=disputed")}
            {tile(x.settle, ov.req, null, "/dashboard/payouts?tab=pending")}
          </div>
          <p className="mt-4 text-xs text-on-surface-variant">{x.sandbox}</p>
        </section>
      </div>
    </Shell>);
}
