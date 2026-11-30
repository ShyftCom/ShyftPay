import Link from "next/link";
import { q, num } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { money, dt } from "@/lib/format";
import { Shell } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { getT } from "@/lib/i18n";
import { area, scale, smooth, sp } from "@/components/svgpaths";

const mo = (n: number | string, cur = "DZD", lang?: string) => sp(money(n, cur, lang));
const L = {
  fr: { title: "Tableau de bord financier", synced: "SYNCHRO", sub: "Volumes de paiement, soldes comptables et flux de règlement en temps réel (sandbox).", last30: "30 derniers jours", export: "Exporter CSV", move: "Virement",
    gross: "Ventes brutes", rate: "taux de succès", netProc: "Traitement sandbox, net", vs: "30 derniers jours", fees: "Frais ShyftPay", feesLbl: "Frais", refLbl: "Remboursé", ledger: "Solde comptable (net)", sandboxChip: "Sandbox", nonCust: "Non-custodial · registre interne", partner: "Pas un solde bancaire",
    next: "Règlement en attente", req: "demandes", settle: "Règlement partenaire", review: "Voir les règlements", noSettle: "Aucune demande",
    tele: "Analyse de télémétrie", teleSub: "Volume de paiements réconcilié avec les frais et remboursements", vol: "Volume de paiements", net: "Flux net", inflow: "Brut encaissé", netSet: "Net", feeRes: "Frais & remb.", none: "Aucune donnée sur la période.", peak: "Pic", netL: "Net",
    card: "Carte sandbox", freeze: "Gérer", cardNone: "Aucune carte active", cardCta: "Demander une carte", spend: "Dépenses mensuelles", cardWord: "SANDBOX", exp: "EXP", active: "Active", frozen: "Gelée",
    accts: "Comptes & virements", acct: "Compte", noAcct: "Aucun compte lié", transfers: "Virements", accounts: "Comptes", acctNote: "Solde déclaré par le partenaire (sandbox)",
    recent: "Activité financière récente", recentSub: "Flux des paiements sandbox, remboursements et règlements.", all: "Toutes", succeeded: "Réussis", refunded: "Remboursés", failed: "Échoués",
    cp: "Contrepartie & référence", type: "Type", amount: "Montant (DZD)", status: "Statut", ts: "Horodatage", actions: "Actions", pay: "Paiement (sandbox)", showing: "Affichage", of: "sur", live: "transactions.", prev: "Précédent", nextB: "Suivant", cust: "Client" },
  en: { title: "Financial Dashboard", synced: "SYNCED", sub: "Real-time payment volumes, ledger balances, and settlement pipelines (sandbox).", last30: "Last 30 Days", export: "Export CSV", move: "Move Money",
    gross: "Gross Sales", rate: "success rate", netProc: "Sandbox processing, net", vs: "last 30 days", fees: "ShyftPay Fees", feesLbl: "Fees", refLbl: "Refunded", ledger: "Ledger Balance (net)", sandboxChip: "Sandbox", nonCust: "Non-custodial · internal ledger", partner: "Not a bank balance",
    next: "Pending Settlement", req: "requests", settle: "Partner settlement", review: "View settlements", noSettle: "No requests",
    tele: "Telemetry Analytics", teleSub: "Payment volume reconciled against fees and refunds", vol: "Payment Volume", net: "Net Cash Flow", inflow: "Gross inflow", netSet: "Net", feeRes: "Fees & refunds", none: "No data for this period.", peak: "Peak", netL: "Net",
    card: "Sandbox Card", freeze: "Manage", cardNone: "No active card", cardCta: "Request a card", spend: "Monthly Card Spend", cardWord: "SANDBOX", exp: "EXP", active: "Active", frozen: "Frozen",
    accts: "Accounts & Transfers", acct: "Account", noAcct: "No linked account", transfers: "Transfers", accounts: "Accounts", acctNote: "Balance reported by partner (sandbox)",
    recent: "Recent Financial Activity", recentSub: "Stream of sandbox payments, refunds, and settlements.", all: "All Transactions", succeeded: "Succeeded", refunded: "Refunded", failed: "Failed",
    cp: "Counterparty & Reference", type: "Transaction Type", amount: "Amount (DZD)", status: "Settlement Status", ts: "Timestamp", actions: "Actions", pay: "Payment (sandbox)", showing: "Showing", of: "of", live: "transactions.", prev: "Previous", nextB: "Next Batch", cust: "Customer" },
  ar: { title: "لوحة المعلومات المالية", synced: "متزامن", sub: "أحجام الدفع وأرصدة السجل ومسارات التسوية في الوقت الفعلي (تجريبي).", last30: "آخر 30 يومًا", export: "تصدير CSV", move: "تحويل",
    gross: "إجمالي المبيعات", rate: "نسبة النجاح", netProc: "معالجة تجريبية، صافي", vs: "آخر 30 يومًا", fees: "رسوم ShyftPay", feesLbl: "الرسوم", refLbl: "مسترد", ledger: "رصيد السجل (صافي)", sandboxChip: "تجريبي", nonCust: "غير حاضن · سجل داخلي", partner: "ليس رصيدًا مصرفيًا",
    next: "تسوية معلّقة", req: "طلبات", settle: "تسوية الشريك", review: "عرض التسويات", noSettle: "لا طلبات",
    tele: "تحليلات القياس", teleSub: "حجم المدفوعات مطابَق مع الرسوم والمبالغ المستردة", vol: "حجم المدفوعات", net: "صافي التدفق", inflow: "إجمالي المقبوضات", netSet: "الصافي", feeRes: "رسوم واسترداد", none: "لا بيانات لهذه الفترة.", peak: "الذروة", netL: "صافي",
    card: "بطاقة تجريبية", freeze: "إدارة", cardNone: "لا توجد بطاقة نشطة", cardCta: "طلب بطاقة", spend: "الإنفاق الشهري", cardWord: "تجريبي", exp: "انتهاء", active: "نشطة", frozen: "مجمّدة",
    accts: "الحسابات والتحويلات", acct: "حساب", noAcct: "لا حساب مرتبط", transfers: "التحويلات", accounts: "الحسابات", acctNote: "الرصيد المصرّح به من الشريك (تجريبي)",
    recent: "النشاط المالي الأخير", recentSub: "تدفق المدفوعات التجريبية والمبالغ المستردة والتسويات.", all: "كل المعاملات", succeeded: "ناجحة", refunded: "مستردة", failed: "فاشلة",
    cp: "الطرف المقابل والمرجع", type: "نوع المعاملة", amount: "المبلغ (دج)", status: "الحالة", ts: "الوقت", actions: "إجراءات", pay: "دفعة (تجريبي)", showing: "عرض", of: "من", live: "معاملة.", prev: "السابق", nextB: "التالي", cust: "عميل" },
} as const;

const PAGE = 6;
// Short mono timestamp like the reference: "Today, 14:28:11" / "Yesterday, 17:15:00" / "23 Oct, 10:14:02".
function stamp(d: string, lang: string) {
  const dd = new Date(d), now = new Date(); const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(dd)) / 86400000); const tm = dd.toLocaleTimeString("en-GB", { hour12: false });
  const W = { fr: ["Aujourd’hui", "Hier"], en: ["Today", "Yesterday"], ar: ["اليوم", "أمس"] }[lang as "fr" | "en" | "ar"];
  if (diff === 0) return `${W[0]}, ${tm}`; if (diff === 1) return `${W[1]}, ${tm}`;
  return `${dd.toLocaleDateString(lang === "ar" ? "ar-DZ" : lang === "en" ? "en-GB" : "fr-DZ", { day: "2-digit", month: "short" })}, ${tm}`;
}
const OK = "('succeeded','partially_refunded','refunded')";
type Tab = "all" | "succeeded" | "refunded" | "failed";
const tabWhere: Record<Tab, string> = { all: "", succeeded: " and status='succeeded'", refunded: " and status in ('refunded','partially_refunded')", failed: " and status='failed'" };

export default async function Dash({ searchParams }: { searchParams: Promise<{ tab?: string; p?: string; chart?: string }> }) {
  const u = await requireUser("merchant"); const { lang } = await getT(); const x = L[lang];
  const sp = await searchParams;
  const tab = (["all", "succeeded", "refunded", "failed"].includes(sp.tab ?? "") ? sp.tab : "all") as Tab;
  const page = Math.max(1, Math.min(500, Number(sp.p) || 1)); const chartNet = sp.chart === "net";
  const org = u.org_id;
  const s = (await q<Record<string, string>>(`select coalesce(sum(amount_minor) filter (where status in ${OK}),0) gross, coalesce(sum(fee_minor) filter (where status in ${OK}),0) fees, coalesce(sum(refunded_minor),0) refunded,
    count(*) total, count(*) filter (where status in ${OK}) ok from payments where org_id=$1 and created_at > now() - interval '30 days'`, [org]))[0];
  const daily = await q<{ d: string; gross: string; net: string }>(`select to_char(g.day,'DD/MM') d, coalesce(sum(p.amount_minor),0) gross, coalesce(sum(p.amount_minor-p.fee_minor-p.refunded_minor),0) net
    from generate_series(date_trunc('day', now() - interval '29 days'), date_trunc('day', now()), interval '1 day') g(day)
    left join payments p on p.org_id=$1 and p.status in ${OK} and date_trunc('day', p.created_at)=g.day group by g.day order by g.day`, [org]);
  const st = (await q<{ amt: string; n: string }>("select coalesce(sum(amount_minor),0) amt, count(*) n from settlements where org_id=$1 and status='requested'", [org]))[0];
  const card = (await q<{ id: string; name: string; last4: string | null; brand: string | null; exp_month: number | null; exp_year: number | null; status: string; monthly_minor: string | null; spent: string }>(
    `select c.id,c.name,c.last4,c.brand,c.exp_month,c.exp_year,c.status,c.monthly_minor,
     coalesce((select sum(amount_minor) from card_transactions t where t.card_id=c.id and t.status='authorized' and t.created_at >= date_trunc('month',now())),0) spent
     from cards c where c.org_id=$1 and c.status in ('active','frozen') order by c.created_at desc limit 1`, [org]))[0];
  const accts = await q<{ nickname: string | null; institution_code: string; last4: string; partner_balance_minor: string | null; status: string }>("select nickname,institution_code,last4,partner_balance_minor,status from bank_accounts where org_id=$1 order by is_default desc, created_at limit 2", [org]);
  const total = num((await q<{ n: string }>(`select count(*) n from payments where org_id=$1${tabWhere[tab]}`, [org]))[0].n);
  const rows = await q<{ id: string; amount_minor: string; currency: string; status: string; description: string | null; customer_email: string | null; refunded_minor: string; created_at: string }>(
    `select id,amount_minor,currency,status,description,customer_email,refunded_minor,created_at from payments where org_id=$1${tabWhere[tab]} order by created_at desc limit ${PAGE} offset ${(page - 1) * PAGE}`, [org]);

  const gross = num(s.gross), fees = num(s.fees), ref = num(s.refunded), netBal = gross - fees - ref;
  const rate = num(s.total) ? Math.round((num(s.ok) / num(s.total)) * 100) : 0;
  const gs = daily.map((r) => num(r.gross)), ns = daily.map((r) => num(r.net)); const max = Math.max(1, ...gs);
  const gl = smooth(scale(gs, 760, 20, 240, max)), nl = smooth(scale(ns, 760, 20, 240, max));
  const spark = smooth(scale(gs, 160, 2, 30, max));
  const peakI = gs.indexOf(Math.max(...gs, 0)); const peakX = daily.length > 1 ? (peakI * 760) / (daily.length - 1) : 0; const peakY = scale(gs, 760, 20, 240, max)[peakI]?.[1] ?? 240;
  const ticks = daily.length ? Array.from({ length: Math.min(6, daily.length) }, (_, i) => daily[Math.round((i * (daily.length - 1)) / Math.max(1, Math.min(6, daily.length) - 1))].d) : [];
  const pct = (n: number) => (gross ? Math.min(100, Math.round((n / gross) * 100)) : 0);
  const tone = (s: string) => s === "succeeded" ? "bg-tertiary/10 text-tertiary" : s === "failed" ? "bg-error/10 text-error" : s.includes("refunded") ? "bg-secondary-container/30 text-secondary" : "bg-surface-container-highest text-secondary";
  const href = (o: Record<string, string>) => { const p = new URLSearchParams({ ...(tab !== "all" ? { tab } : {}), ...(chartNet ? { chart: "net" } : {}), ...o }); const s2 = p.toString(); return `/dashboard/finance${s2 ? `?${s2}` : ""}`; };
  const tabs: [Tab, string][] = [["all", x.all], ["succeeded", x.succeeded], ["refunded", x.refunded], ["failed", x.failed]];
  const canExport = can(u.role, "payments:read");

  return (
    <Shell title={x.title} nav={merchantNav} user={u} bare>
      <div className="relative w-full">
        <div className="absolute -top-12 left-1/4 w-96 h-96 bg-primary/10 rounded-full blur-3xl pointer-events-none -z-10" />
        <div className="absolute top-20 right-10 w-80 h-80 bg-secondary-container/20 rounded-full blur-3xl pointer-events-none -z-10" />
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-space-md py-space-md">
          <div className="flex flex-col">
            <div className="flex items-center gap-space-xs flex-wrap"><h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight">{x.title}</h1><span className="px-2 py-0.5 rounded bg-surface-container text-tertiary font-metric-table text-[11px] font-semibold tracking-wide">{x.synced}</span></div>
            <p className="font-label-md text-label-md text-on-surface-variant mt-0.5">{x.sub}</p>
          </div>
          <div className="flex items-center flex-wrap gap-space-sm">
            <div className="flex items-center bg-surface-container-low px-space-sm py-1.5 rounded-lg shadow-sm"><span className="material-symbols-outlined text-outline text-[18px] me-1.5">calendar_today</span><span className="font-label-md text-label-md text-on-surface">{x.last30}</span></div>
            {canExport && <a href="/dashboard/export" className="h-10 px-space-md bg-surface-container-low hover:bg-surface-container text-on-surface rounded-lg font-label-md text-label-md flex items-center gap-1.5 transition-colors shadow-sm"><span className="material-symbols-outlined text-[18px] text-outline">file_download</span><span>{x.export}</span></a>}
            <Link href="/dashboard/transfers" className="h-10 px-space-lg rounded-lg bg-gradient-to-r from-primary-container to-secondary-container text-on-primary font-headline-sm text-headline-sm flex items-center gap-2 hover:opacity-95 shadow-lg shadow-primary-container/20 transition-all"><span className="material-symbols-outlined text-[20px]">send_money</span><span>{x.move}</span></Link>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter mt-space-sm">
          <div className="relative bg-surface-container-low p-space-md rounded-xl shadow-md overflow-hidden hover:bg-surface-container transition-all [container-type:inline-size]">
            <div className="flex items-center justify-between"><span className="font-label-md text-label-md text-on-surface-variant">{x.gross}</span><span className="px-2 py-0.5 rounded bg-tertiary/10 text-tertiary font-metric-table text-label-sm font-semibold">{rate}%</span></div>
            <div className="mt-space-xs"><span className="font-metric-table font-bold text-on-surface tracking-tight whitespace-nowrap text-[clamp(15px,9.5cqw,24px)] leading-8">{mo(gross, "DZD", lang)}</span></div>
            <div className="mt-space-sm flex items-center justify-between text-on-surface-variant font-label-sm text-label-sm"><span>{x.netProc}</span><span className="text-outline">{x.vs}</span></div>
            <div className="mt-2 w-full h-9"><svg className="w-full h-full overflow-visible" fill="none" preserveAspectRatio="none" viewBox="0 0 160 36"><defs><linearGradient id="gradViolet" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="var(--k-primary-container)" stopOpacity="0.45" /><stop offset="100%" stopColor="var(--k-primary-container)" stopOpacity="0" /></linearGradient></defs>
              {spark && <><path d={area(spark, 160, 36)} fill="url(#gradViolet)" /><path d={spark} fill="none" stroke="var(--k-primary)" strokeLinecap="round" strokeWidth="2" /></>}</svg></div>
          </div>
          <div className="relative bg-surface-container-low p-space-md rounded-xl shadow-md overflow-hidden hover:bg-surface-container transition-all [container-type:inline-size]">
            <div className="flex items-center justify-between"><span className="font-label-md text-label-md text-on-surface-variant">{x.fees}</span><span className="px-2 py-0.5 rounded bg-tertiary/10 text-tertiary font-metric-table text-label-sm font-semibold">{pct(fees)}%</span></div>
            <div className="mt-space-xs"><span className="font-metric-table font-bold text-on-surface tracking-tight whitespace-nowrap text-[clamp(15px,9.5cqw,24px)] leading-8">{mo(fees, "DZD", lang)}</span></div>
            <div className="mt-space-sm space-y-1.5">
              <div className="flex items-center justify-between font-label-sm text-label-sm gap-2"><span className="text-tertiary font-metric-table truncate">{x.feesLbl} {mo(fees, "DZD", lang)}</span><span className="text-error font-metric-table truncate">-{mo(ref, "DZD", lang)} {x.refLbl}</span></div>
              <div className="w-full h-1.5 bg-surface-container-highest rounded-full overflow-hidden flex"><div className="bg-tertiary h-full" style={{ width: `${pct(fees)}%` }} /><div className="bg-error h-full" style={{ width: `${pct(ref)}%` }} /><div className="bg-primary h-full" style={{ width: `${Math.max(0, 100 - pct(fees) - pct(ref))}%` }} /></div>
            </div>
          </div>
          <div className="relative bg-surface-container-low p-space-md rounded-xl shadow-md overflow-hidden hover:bg-surface-container transition-all [container-type:inline-size]">
            <div className="flex items-center justify-between"><span className="font-label-md text-label-md text-on-surface-variant">{x.ledger}</span><span className="px-2 py-0.5 rounded bg-primary-container/20 text-primary font-label-sm text-[11px] font-semibold">{x.sandboxChip}</span></div>
            <div className="mt-space-xs"><span className="font-metric-table font-bold text-on-surface tracking-tight whitespace-nowrap text-[clamp(15px,9.5cqw,24px)] leading-8">{mo(netBal, "DZD", lang)}</span></div>
            <div className="mt-space-sm flex items-center justify-between gap-2"><div className="flex items-center gap-1 text-tertiary font-label-sm text-label-sm"><span className="material-symbols-outlined text-[16px]">verified</span><span>{x.nonCust}</span></div></div>
            <div className="font-metric-table text-body-sm text-outline mt-1">{x.partner}</div>
          </div>
          <div className="relative bg-surface-container-low p-space-md rounded-xl shadow-md overflow-hidden hover:bg-surface-container transition-all [container-type:inline-size]">
            <div className="flex items-center justify-between"><span className="font-label-md text-label-md text-on-surface-variant">{x.next}</span><span className="px-2 py-0.5 rounded bg-surface-container-highest text-secondary font-label-sm text-[11px]">{num(st.n)} {x.req}</span></div>
            <div className="mt-space-xs"><span className="font-metric-table font-bold text-on-surface tracking-tight whitespace-nowrap text-[clamp(15px,9.5cqw,24px)] leading-8">{mo(num(st.amt), "DZD", lang)}</span></div>
            <div className="mt-space-sm flex flex-wrap items-center justify-between gap-x-2 gap-y-1"><div className="flex items-center gap-1.5 text-on-surface-variant font-label-sm text-label-sm"><span className="material-symbols-outlined text-secondary text-[16px]">schedule</span><span>{x.settle}</span></div><Link href="/dashboard/orders" className="text-primary hover:text-on-surface font-label-sm text-label-sm font-semibold transition-colors whitespace-nowrap">{x.review}</Link></div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter mt-space-lg">
          <div className="lg:col-span-8 bg-surface-container-low p-space-lg rounded-xl shadow-md flex flex-col justify-between">
            <div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-sm pb-space-md">
                <div><h2 className="font-headline-lg text-headline-lg text-on-surface tracking-tight">{x.tele}</h2><p className="font-label-md text-label-md text-on-surface-variant">{x.teleSub}</p></div>
                <div className="flex items-center bg-surface-container-lowest p-1 rounded-lg self-start">
                  <Link href={href({ chart: "" }).replace(/[?&]chart=(&|$)/, "$1")} className={`px-3 py-1 rounded font-headline-sm text-[12px] transition-all whitespace-nowrap ${!chartNet ? "bg-surface-container-high text-primary shadow-sm" : "text-outline hover:text-on-surface"}`}>{x.vol}</Link>
                  <Link href={href({ chart: "net" })} className={`px-3 py-1 rounded font-headline-sm text-[12px] transition-all whitespace-nowrap ${chartNet ? "bg-surface-container-high text-primary shadow-sm" : "text-outline hover:text-on-surface"}`}>{x.net}</Link>
                </div>
              </div>
              <div className="flex items-center gap-space-lg py-space-xs flex-wrap">
                <div className="flex items-center gap-2"><span className="w-3 h-3 rounded-full bg-primary inline-block" /><span className="font-label-sm text-label-sm text-on-surface-variant">{x.inflow}</span><span className="font-metric-table text-label-md text-on-surface font-semibold ms-1">{mo(gross, "DZD", lang)}</span></div>
                <div className="flex items-center gap-2"><span className="w-3 h-3 rounded-full bg-tertiary inline-block" /><span className="font-label-sm text-label-sm text-on-surface-variant">{x.netSet}</span><span className="font-metric-table text-label-md text-on-surface font-semibold ms-1">{mo(netBal, "DZD", lang)}</span></div>
                <div className="hidden sm:flex items-center gap-2"><span className="w-3 h-3 rounded-full bg-outline-variant inline-block" /><span className="font-label-sm text-label-sm text-on-surface-variant">{x.feeRes}</span><span className="font-metric-table text-label-md text-on-surface-variant ms-1">{mo(fees + ref, "DZD", lang)}</span></div>
              </div>
            </div>
            <div>
              <div className="relative w-full h-72 mt-space-md select-none">
                {daily.length ? (<>
                  <svg className="w-full h-full overflow-visible" preserveAspectRatio="none" viewBox="0 0 760 260">
                    <defs><linearGradient id="areaV" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="var(--k-primary-container)" stopOpacity="0.35" /><stop offset="100%" stopColor="var(--k-primary-container)" stopOpacity="0" /></linearGradient><linearGradient id="areaC" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="var(--k-tertiary)" stopOpacity="0.22" /><stop offset="100%" stopColor="var(--k-tertiary)" stopOpacity="0" /></linearGradient></defs>
                    {[20, 80, 140, 200].map((y) => <line key={y} stroke="var(--k-surface-container-highest)" strokeDasharray="4 4" strokeOpacity="0.5" x1="0" x2="760" y1={y} y2={y} />)}
                    <path d={area(nl, 760, 240)} fill="url(#areaC)" /><path d={nl} fill="none" stroke="var(--k-tertiary)" strokeWidth="2.5" />
                    {!chartNet && <><path d={area(gl, 760, 240)} fill="url(#areaV)" /><path d={gl} fill="none" stroke="var(--k-primary)" strokeWidth="3" /></>}
                    <line stroke="var(--k-primary-container)" strokeDasharray="2 2" strokeOpacity="0.7" strokeWidth="1.5" x1={peakX} x2={peakX} y1="20" y2="240" />
                    {!chartNet && <circle cx={peakX} cy={peakY} fill="var(--k-surface)" r="5" stroke="var(--k-primary)" strokeWidth="3" />}
                  </svg>
                  <div className="absolute top-4 -translate-x-1/2 bg-surface-container-highest px-3 py-2 rounded-lg shadow-xl pointer-events-none" style={{ left: `${Math.min(88, Math.max(12, (peakX / 760) * 100))}%` }}>
                    <div className="font-label-sm text-[11px] text-outline">{x.peak} · {daily[peakI]?.d}</div>
                    <div className="flex items-center gap-1.5 mt-0.5"><span className="font-metric-table text-headline-sm font-bold text-on-surface">{mo(gs[peakI] ?? 0, "DZD", lang)}</span></div>
                    <div className="font-label-sm text-[10px] text-on-surface-variant flex items-center justify-between gap-3 mt-1"><span>{x.netL}:</span><span className="font-metric-table text-tertiary font-semibold">{mo(ns[peakI] ?? 0, "DZD", lang)}</span></div>
                  </div></>) : <div className="h-full flex items-center justify-center text-outline font-label-md text-label-md">{x.none}</div>}
              </div>
              <div className="flex items-center justify-between text-outline font-metric-table text-label-sm pt-2">{ticks.map((d, i) => <span key={i} className={i === ticks.length - 1 ? "text-primary font-bold" : ""}>{d}</span>)}</div>
            </div>
          </div>

          <div className="lg:col-span-4 flex flex-col gap-gutter">
            <div className="bg-surface-container-low p-space-md rounded-xl shadow-md flex flex-col">
              <div className="flex items-center justify-between mb-space-sm"><span className="font-headline-sm text-headline-sm text-on-surface">{x.card}</span>
                <Link href={card ? `/dashboard/cards/${card.id}` : "/dashboard/cards"} className="flex items-center gap-1 text-label-sm font-semibold text-primary hover:text-on-surface transition-colors"><span className="material-symbols-outlined text-[16px]">{card?.status === "frozen" ? "lock" : "lock_open"}</span><span>{x.freeze}</span></Link></div>
              <div className="relative w-full aspect-[1.58/1] rounded-xl p-space-md overflow-hidden bg-gradient-to-tr from-surface-container-lowest via-surface-container to-surface-container-high shadow-xl flex flex-col justify-between">
                <div className="absolute inset-0 bg-gradient-to-br from-primary/10 to-transparent pointer-events-none" />
                <div className="flex items-center justify-between z-10"><div className="flex items-center gap-1.5"><span className="material-symbols-outlined text-tertiary text-[20px]">contactless</span><span className="font-headline-sm text-headline-sm tracking-wider text-on-surface">SHYFTPAY</span></div><span className="font-label-sm text-[10px] uppercase font-bold tracking-widest text-outline bg-surface-container-lowest px-2 py-0.5 rounded">{x.cardWord}</span></div>
                <div className="w-10 h-7 rounded bg-secondary-fixed-dim/20 flex flex-col justify-around p-1 z-10"><div className="w-full h-0.5 bg-primary/40" /><div className="w-full h-0.5 bg-primary/40" /></div>
                {card ? <div className="z-10 flex flex-col"><span className="font-metric-table text-headline-sm text-on-surface tracking-widest font-semibold">•••• •••• •••• {card.last4 ?? "••••"}</span>
                  <div className="flex items-center justify-between mt-1 text-on-surface-variant font-metric-table text-[11px]"><span>{x.exp} {String(card.exp_month ?? "--").padStart(2, "0")}/{String(card.exp_year ?? "--").slice(-2)}</span><span>CVV •••</span><span className={`${card.status === "active" ? "text-tertiary" : "text-error"} font-bold uppercase`}>{card.status === "active" ? x.active : x.frozen}</span></div></div>
                  : <div className="z-10 flex flex-col"><span className="font-metric-table text-headline-sm text-outline tracking-widest">•••• •••• •••• ••••</span><Link href="/dashboard/cards" className="mt-1 text-primary font-label-sm text-label-sm font-semibold">{x.cardNone} — {x.cardCta}</Link></div>}
              </div>
              {card && <div className="mt-space-md flex flex-col gap-1.5">
                <div className="flex items-center justify-between font-label-sm text-label-sm gap-2"><span className="text-on-surface-variant">{x.spend}</span><span className="font-metric-table text-on-surface font-semibold">{mo(num(card.spent), "DZD", lang)}{card.monthly_minor ? ` / ${mo(num(card.monthly_minor), "DZD", lang)}` : ""}</span></div>
                <div className="w-full h-2 bg-surface-container-highest rounded-full overflow-hidden"><div className="bg-gradient-to-r from-primary to-primary-container h-full rounded-full" style={{ width: `${card.monthly_minor && num(card.monthly_minor) ? Math.min(100, (num(card.spent) / num(card.monthly_minor)) * 100) : 0}%` }} /></div></div>}
            </div>
            <div className="bg-surface-container-low p-space-md rounded-xl shadow-md flex-1 flex flex-col justify-between">
              <span className="font-headline-sm text-headline-sm text-on-surface mb-2">{x.accts}</span>
              <div className="space-y-space-xs">
                {accts.length ? accts.map((a, i) => (
                  <div key={i} className="flex items-center justify-between p-2 rounded-lg bg-surface-container gap-2">
                    <div className="flex items-center gap-2 min-w-0"><div className={`w-7 h-7 rounded-lg bg-surface-container-high flex items-center justify-center shrink-0 ${i ? "text-tertiary" : "text-primary"}`}><span className="material-symbols-outlined text-[16px]">account_balance</span></div>
                      <div className="min-w-0"><div className="font-label-sm text-label-sm font-semibold text-on-surface truncate">{a.nickname ?? a.institution_code}</div><div className="font-metric-table text-[11px] text-outline">{x.acct} ···{a.last4}</div></div></div>
                    <span className={`font-metric-table text-label-md font-semibold whitespace-nowrap ${i ? "text-tertiary" : "text-on-surface"}`}>{a.partner_balance_minor != null ? mo(num(a.partner_balance_minor), "DZD", lang) : "—"}</span>
                  </div>)) : <div className="p-2 rounded-lg bg-surface-container font-label-sm text-label-sm text-outline">{x.noAcct}</div>}
                <div className="font-metric-table text-[11px] text-outline px-1">{x.acctNote}</div>
              </div>
              <div className="pt-space-sm flex items-center gap-2">
                <Link href="/dashboard/transfers" className="w-full py-2 bg-surface-container-high hover:bg-surface-container text-on-surface rounded-lg font-label-sm text-label-sm font-medium flex items-center justify-center gap-1.5 transition-colors"><span className="material-symbols-outlined text-[16px]">sync_alt</span><span>{x.transfers}</span></Link>
                <Link href="/dashboard/accounts" className="w-full py-2 bg-surface-container-high hover:bg-surface-container text-on-surface rounded-lg font-label-sm text-label-sm font-medium flex items-center justify-center gap-1.5 transition-colors"><span className="material-symbols-outlined text-[16px]">account_balance</span><span>{x.accounts}</span></Link>
              </div>
            </div>
          </div>
        </div>

        <div className="bg-surface-container-low mt-space-lg rounded-xl shadow-md overflow-hidden">
          <div className="p-space-md flex flex-col md:flex-row md:items-center justify-between gap-space-sm">
            <div><h2 className="font-headline-lg text-headline-lg text-on-surface tracking-tight">{x.recent}</h2><p className="font-label-md text-label-md text-on-surface-variant">{x.recentSub}</p></div>
            <div className="flex items-center gap-1 bg-surface-container-lowest p-1 rounded-lg overflow-x-auto self-start">
              {tabs.map(([k, label]) => <Link key={k} href={href({ tab: k, p: "1" }).replace(/([?&])p=1&?/, "$1").replace(/[?&]$/, "").replace(k === "all" ? /[?&]tab=all/ : /^$/, "")} className={`px-3 py-1 text-label-sm rounded whitespace-nowrap ${tab === k ? "font-semibold bg-surface-container-high text-primary shadow-sm" : "font-normal text-outline hover:text-on-surface"}`}>{label}</Link>)}
            </div>
          </div>
          <div className="w-full overflow-x-auto">
            <table data-ref="" className="w-full text-left">
              <thead className="bg-surface-container-lowest text-outline font-label-sm text-label-sm uppercase tracking-wider"><tr>
                <th className="py-3 px-space-md whitespace-nowrap" scope="col">{x.cp}</th><th className="py-3 px-space-md whitespace-nowrap" scope="col">{x.type}</th><th className="py-3 px-space-md text-right whitespace-nowrap" scope="col">{x.amount}</th><th className="py-3 px-space-md text-center whitespace-nowrap" scope="col">{x.status}</th><th className="py-3 px-space-md whitespace-nowrap" scope="col">{x.ts}</th><th className="py-3 px-space-md text-right" scope="col">{x.actions}</th></tr></thead>
              <tbody className="divide-y divide-surface-container">
                {rows.map((r, i) => { const name = r.description ?? r.customer_email ?? x.cust; const ini = name.replace(/[^\p{L}\p{N} ]/gu, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "··"; const inflow = r.status !== "failed";
                  return (<tr key={r.id} className="hover:bg-surface-container transition-colors group">
                    <td className="py-3.5 px-space-md"><div className="flex items-center gap-space-sm"><div className={`w-9 h-9 rounded-lg bg-surface-container-highest flex items-center justify-center font-bold font-headline-sm text-[12px] shrink-0 ${["text-primary", "text-secondary", "text-tertiary", "text-outline"][i % 4]}`}>{ini}</div>
                      <div className="min-w-0"><div className="font-headline-sm text-label-md text-on-surface font-semibold truncate max-w-[200px]">{name}</div><div className="font-metric-table text-body-sm text-outline">pay_{r.id.replaceAll("-", "").slice(0, 14)}</div></div></div></td>
                    <td className="py-3.5 px-space-md font-label-md text-label-md text-on-surface-variant whitespace-nowrap">{x.pay}</td>
                    <td className={`py-3.5 px-space-md text-right font-metric-table text-label-md font-bold whitespace-nowrap ${inflow ? "text-tertiary" : "text-on-surface"}`}>{inflow ? "+" : ""}{mo(num(r.amount_minor), r.currency, lang)}</td>
                    <td className="py-3.5 px-space-md text-center"><span className={`inline-flex items-center px-2 py-0.5 rounded font-label-sm text-[11px] font-semibold whitespace-nowrap ${tone(r.status)}`}>{r.status.replaceAll("_", " ")}</span></td>
                    <td className="py-3.5 px-space-md font-metric-table text-body-sm text-on-surface-variant whitespace-nowrap">{stamp(r.created_at, lang)}</td>
                    <td className="py-3.5 px-space-md text-right"><Link href="/dashboard/payments" aria-label={x.actions} className="inline-flex text-outline hover:text-on-surface p-1 rounded hover:bg-surface-container-highest"><span className="material-symbols-outlined text-[18px]">more_vert</span></Link></td>
                  </tr>); })}
              </tbody>
            </table>
          </div>
          <div className="p-space-md flex flex-col sm:flex-row sm:items-center justify-between gap-space-sm bg-surface-container-lowest/50">
            <div className="font-label-sm text-label-sm text-outline">{x.showing} <span className="text-on-surface font-metric-table">{total ? (page - 1) * PAGE + 1 : 0}-{Math.min(total, page * PAGE)}</span> {x.of} <span className="text-on-surface font-metric-table">{total}</span> {x.live}</div>
            <div className="flex items-center gap-2">
              {page > 1 ? <Link href={href({ p: String(page - 1) })} className="px-3 py-1 rounded bg-surface-container text-outline hover:text-on-surface font-label-sm text-label-sm transition-colors">{x.prev}</Link> : <span className="px-3 py-1 rounded bg-surface-container text-outline font-label-sm text-label-sm opacity-60 cursor-not-allowed">{x.prev}</span>}
              {page * PAGE < total ? <Link href={href({ p: String(page + 1) })} className="px-3 py-1 rounded bg-surface-container-high text-primary font-label-sm text-label-sm font-semibold hover:bg-surface-container transition-colors">{x.nextB}</Link> : <span className="px-3 py-1 rounded bg-surface-container-high text-outline font-label-sm text-label-sm opacity-60 cursor-not-allowed">{x.nextB}</span>}
            </div>
          </div>
        </div>
      </div>
    </Shell>);
}
