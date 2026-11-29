import Link from "next/link";
import { q, num } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { money } from "@/lib/format";
import { Shell } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { getT } from "@/lib/i18n";
import { area, scale, smooth, sp } from "@/components/svgpaths";

const mo = (n: number | string, cur = "DZD", lang?: string) => sp(money(n, cur, lang));
const L = {
  fr: { title: "Opérations bancaires & trésorerie", chip: "Sandbox · soldes déclarés par le partenaire", sub: "Comptes d’exploitation, virements en cours et cartes d’entreprise (sandbox, non-custodial).", stmt: "Télécharger le relevé", tr: "Virement", newAcc: "Nouveau compte",
    op: "Compte principal", st: "Statut", opSub: "Solde déclaré par le partenaire", inst: "Établissement", acc: "Compte", manage: "Gérer", none: "Aucun compte lié", verified: "vérifié", pending_verification: "à vérifier", disabled: "désactivé",
    fl: "Virements en cours", flNote: "approuvés, planifiés ou en traitement", done30: "exécutés (30 j)", sweep: "Règle des quatre yeux", sweepNote: "Le créateur ne peut jamais approuver son propre virement.", awaiting: "en attente d’approbation", active: "Actif",
    lim: "Plafonds des cartes", limNote: "Plafond mensuel cumulé des cartes actives", used: "Utilisé", limSub: "Les cartes sandbox ne sont pas des produits financiers réels.",
    alloc: "Répartition des soldes & flux", allocSub: "Soldes déclarés par compte et virements exécutés sur 30 jours", tAlloc: "Répartition", tFlow: "Flux", total: "Total des comptes", flowL: "Virements exécutés (30 j)", fees: "Frais estimés", noData: "Aucune donnée.", others: "Autres",
    cards: "Cartes d’entreprise", cardsSub: "Plafonds des cartes physiques et virtuelles", issue: "Demander", cardsActive: "cartes actives", viewAll: "Voir toutes les cartes", spent: "dépensé", of: "de", manageCard: "Gérer", noCards: "Aucune carte.",
    led: "Virements & règlements", ledSub: "Statut des virements par canal (sandbox)", all: "Tous", completed: "Exécutés", processing: "En cours", failed: "Échoués",
    cp: "Bénéficiaire & description", ch: "Canal / établissement", tx: "Compte / routage", fee: "Frais", amt: "Montant", status: "Statut", showing: "Affichage", ofL: "sur", entries: "virements.", prev: "Précédent", next: "Suivant", sandboxRail: "Virement partenaire (sandbox)" },
  en: { title: "Banking & Treasury Operations", chip: "Sandbox · partner-reported balances", sub: "Operating accounts, in-flight transfers, and corporate cards (sandbox, non-custodial).", stmt: "Download Statement", tr: "Transfer Funds", newAcc: "New Account",
    op: "Operating Account", st: "Status", opSub: "Partner-reported balance", inst: "Institution", acc: "Account", manage: "Manage", none: "No linked account", verified: "verified", pending_verification: "pending", disabled: "disabled",
    fl: "In-flight Transfers", flNote: "approved, scheduled or processing", done30: "completed (30d)", sweep: "Four-eyes Rule", sweepNote: "The creator can never approve their own transfer.", awaiting: "awaiting approval", active: "Active",
    lim: "Card Spending Limits", limNote: "Combined monthly limit of active cards", used: "Used", limSub: "Sandbox cards are not real financial products.",
    alloc: "Balance Allocation & Transfer Flow", allocSub: "Partner-reported balances per account and completed transfers over 30 days", tAlloc: "Allocation", tFlow: "Flow", total: "Total Across Accounts", flowL: "Completed transfers (30d)", fees: "Estimated fees", noData: "No data.", others: "Other",
    cards: "Corporate Cards", cardsSub: "Team physical & virtual limits", issue: "Request", cardsActive: "cards active", viewAll: "View All Cards", spent: "spent", of: "of", manageCard: "Manage", noCards: "No cards.",
    led: "Ledger Transactions & Transfers", ledSub: "Settlement status across transfer channels (sandbox)", all: "All Channels", completed: "Completed", processing: "Processing", failed: "Failed",
    cp: "Counterparty & Description", ch: "Channel / Institution", tx: "Account / Routing", fee: "Fee Breakdown", amt: "Settlement Amount", status: "Status", showing: "Showing", ofL: "of", entries: "transfers.", prev: "Previous", next: "Next", sandboxRail: "Partner transfer (sandbox)" },
  ar: { title: "العمليات المصرفية والخزينة", chip: "تجريبي · أرصدة مصرّح بها من الشريك", sub: "حسابات التشغيل والتحويلات الجارية والبطاقات المؤسسية (تجريبي، غير حاضن).", stmt: "تنزيل الكشف", tr: "تحويل", newAcc: "حساب جديد",
    op: "الحساب الرئيسي", st: "الحالة", opSub: "الرصيد المصرّح به من الشريك", inst: "المؤسسة", acc: "الحساب", manage: "إدارة", none: "لا حساب مرتبط", verified: "موثّق", pending_verification: "قيد التحقق", disabled: "معطّل",
    fl: "تحويلات جارية", flNote: "موافق عليها أو مجدولة أو قيد المعالجة", done30: "منفّذة (30 يومًا)", sweep: "قاعدة العينين الأربع", sweepNote: "لا يمكن لمنشئ التحويل الموافقة عليه.", awaiting: "بانتظار الموافقة", active: "نشط",
    lim: "سقوف البطاقات", limNote: "مجموع السقف الشهري للبطاقات النشطة", used: "المستخدم", limSub: "البطاقات التجريبية ليست منتجات مالية حقيقية.",
    alloc: "توزيع الأرصدة وتدفق التحويلات", allocSub: "الأرصدة المصرّح بها لكل حساب والتحويلات المنفّذة خلال 30 يومًا", tAlloc: "التوزيع", tFlow: "التدفق", total: "إجمالي الحسابات", flowL: "تحويلات منفّذة (30 يومًا)", fees: "الرسوم التقديرية", noData: "لا بيانات.", others: "أخرى",
    cards: "البطاقات المؤسسية", cardsSub: "سقوف البطاقات المادية والافتراضية", issue: "طلب", cardsActive: "بطاقات نشطة", viewAll: "عرض كل البطاقات", spent: "مُنفق", of: "من", manageCard: "إدارة", noCards: "لا بطاقات.",
    led: "التحويلات والتسويات", ledSub: "حالة التحويلات حسب القناة (تجريبي)", all: "كل القنوات", completed: "منفّذة", processing: "قيد المعالجة", failed: "فاشلة",
    cp: "المستفيد والوصف", ch: "القناة / المؤسسة", tx: "الحساب / التوجيه", fee: "الرسوم", amt: "المبلغ", status: "الحالة", showing: "عرض", ofL: "من", entries: "تحويل.", prev: "السابق", next: "التالي", sandboxRail: "تحويل الشريك (تجريبي)" },
} as const;

const PAGE = 5;
type Tf = "all" | "completed" | "processing" | "failed";
const tfWhere: Record<Tf, string> = { all: "", completed: " and t.status='completed'", processing: " and t.status in ('approved','scheduled','submitting','processing','pending_approval','held','pending_reconciliation')", failed: " and t.status in ('failed','cancelled')" };

export default async function Banking({ searchParams }: { searchParams: Promise<{ tf?: string; p?: string; view?: string }> }) {
  const u = await requireUser("merchant", "banking:read"); const { lang } = await getT(); const x = L[lang]; const sp = await searchParams;
  const tf = (["all", "completed", "processing", "failed"].includes(sp.tf ?? "") ? sp.tf : "all") as Tf; const page = Math.max(1, Math.min(500, Number(sp.p) || 1)); const flow = sp.view === "flow";
  const org = u.org_id;
  const accts = await q<{ id: string; nickname: string | null; institution_code: string; last4: string; partner_balance_minor: string | null; status: string }>("select id,nickname,institution_code,last4,partner_balance_minor,status from bank_accounts where org_id=$1 order by is_default desc, created_at limit 6", [org]);
  const s = (await q<Record<string, string>>(`select coalesce(sum(amount_minor) filter (where status in ('approved','scheduled','submitting','processing')),0) inflight,
    coalesce(sum(amount_minor) filter (where status='completed' and created_at > now() - interval '30 days'),0) done30, count(*) filter (where status='pending_approval') awaiting,
    coalesce(sum(fee_estimate_minor) filter (where status='completed' and created_at > now() - interval '30 days'),0) fees from transfers where org_id=$1`, [org]))[0];
  const daily = await q<{ d: string; v: string }>(`select to_char(g.day,'DD/MM') d, coalesce(sum(t.amount_minor),0) v from generate_series(date_trunc('day', now() - interval '29 days'), date_trunc('day', now()), interval '1 day') g(day)
    left join transfers t on t.org_id=$1 and t.status='completed' and date_trunc('day', t.created_at)=g.day group by g.day order by g.day`, [org]);
  const cards = await q<{ id: string; name: string; cardholder_name: string; type: string; last4: string | null; status: string; monthly_minor: string | null; spent: string }>(
    `select c.id,c.name,c.cardholder_name,c.type,c.last4,c.status,c.monthly_minor, coalesce((select sum(amount_minor) from card_transactions t where t.card_id=c.id and t.status='authorized' and t.created_at >= date_trunc('month',now())),0) spent
     from cards c where c.org_id=$1 and c.status in ('active','frozen') order by c.created_at desc limit 3`, [org]);
  const cs = (await q<Record<string, string>>("select count(*) n, coalesce(sum(monthly_minor),0) lim from cards where org_id=$1 and status='active'", [org]))[0];
  const spentAll = (await q<{ v: string }>("select coalesce(sum(t.amount_minor),0) v from card_transactions t join cards c on c.id=t.card_id where c.org_id=$1 and c.status='active' and t.status='authorized' and t.created_at >= date_trunc('month',now())", [org]))[0];
  const total = num((await q<{ n: string }>(`select count(*) n from transfers t where t.org_id=$1${tfWhere[tf]}`, [org]))[0].n);
  const rows = await q<{ id: string; amount_minor: string; currency: string; purpose: string; reference: string; status: string; fee_estimate_minor: string; bname: string; blast4: string; inst: string | null; icode: string; alast4: string }>(
    `select t.id,t.amount_minor,t.currency,t.purpose,t.reference,t.status,t.fee_estimate_minor,b.name bname,b.last4 blast4,i.name inst,b.institution_code icode,a.last4 alast4
     from transfers t join beneficiaries b on b.id=t.beneficiary_id join bank_accounts a on a.id=t.account_id left join institutions i on i.code=b.institution_code
     where t.org_id=$1${tfWhere[tf]} order by t.created_at desc limit ${PAGE} offset ${(page - 1) * PAGE}`, [org]);

  const main = accts[0]; const sumBal = accts.reduce((a, c) => a + num(c.partner_balance_minor), 0);
  const ds = daily.map((r) => num(r.v)); const max = Math.max(1, ...ds); const fl = smooth(scale(ds, 500, 12, 100, max));
  const peakI = ds.indexOf(Math.max(...ds, 0));
  const lim = num(cs.lim), spentTot = num(spentAll.v); const usedPct = lim ? Math.min(100, Math.round((spentTot / lim) * 100)) : 0;
  const palette = ["bg-tertiary", "bg-primary", "bg-secondary-container"]; const dot = ["bg-tertiary", "bg-primary", "bg-secondary-container"];
  const parts = accts.slice(0, 3).map((a) => ({ n: a.nickname ?? a.institution_code, v: num(a.partner_balance_minor) })); const restV = accts.slice(3).reduce((a, c) => a + num(c.partner_balance_minor), 0); if (restV) parts.push({ n: x.others, v: restV });
  const tone = (st: string) => st === "completed" ? "bg-tertiary/10 text-tertiary" : (st === "failed" || st === "cancelled") ? "bg-error/10 text-error" : "bg-surface-container-highest text-secondary";
  const href = (o: Record<string, string>) => { const p = new URLSearchParams({ ...(tf !== "all" ? { tf } : {}), ...(flow ? { view: "flow" } : {}), ...o }); for (const [k, v] of [...p]) if (!v) p.delete(k); const q2 = p.toString(); return `/dashboard/banking${q2 ? `?${q2}` : ""}`; };
  const tfTabs: [Tf, string][] = [["all", x.all], ["completed", x.completed], ["processing", x.processing], ["failed", x.failed]];
  const avCls = ["text-primary", "text-secondary", "text-tertiary"];

  return (
    <Shell title={x.title} nav={merchantNav} user={u} bare>
      <div className="flex flex-col gap-6 pt-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-3 flex-wrap"><h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight">{x.title}</h1>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-surface-container-high text-tertiary font-metric-table text-body-sm"><span className="w-1.5 h-1.5 rounded-full bg-tertiary" />{x.chip}</span></div>
            <p className="font-body-md text-body-md text-on-surface-variant">{x.sub}</p>
          </div>
          <div className="flex items-center flex-wrap gap-2.5">
            {can(u.role, "payments:read") && <a href="/dashboard/export" className="h-10 px-3.5 rounded bg-surface-container-high hover:bg-surface-container-highest text-on-surface font-label-md text-label-md flex items-center gap-2 transition-all"><span className="material-symbols-outlined text-[18px] text-on-surface-variant">description</span><span>{x.stmt}</span></a>}
            <Link href="/dashboard/transfers" className="h-10 px-3.5 rounded bg-surface-container-high hover:bg-surface-container-highest text-on-surface font-label-md text-label-md flex items-center gap-2 transition-all"><span className="material-symbols-outlined text-[18px] text-secondary">swap_horiz</span><span>{x.tr}</span></Link>
            <Link href="/dashboard/accounts" className="h-10 px-4 rounded bg-gradient-to-r from-primary-container to-secondary-container hover:opacity-90 text-on-primary font-label-md text-label-md font-semibold flex items-center gap-2 shadow-md transition-all"><span className="material-symbols-outlined text-[18px]">add_circle</span><span>{x.newAcc}</span></Link>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="relative overflow-hidden rounded-xl bg-surface-container p-6 shadow-xl flex flex-col justify-between [container-type:inline-size]">
            <div className="absolute -right-8 -top-8 w-32 h-32 bg-primary/10 rounded-full blur-2xl pointer-events-none" />
            <div>
              <div className="flex items-center justify-between pb-3 gap-2"><div className="flex items-center gap-2 min-w-0"><span className="p-2 rounded bg-surface-container-lowest text-primary"><span className="material-symbols-outlined text-[20px]">account_balance_wallet</span></span><span className="font-label-md text-label-md text-on-surface-variant truncate">{x.op}</span></div>
                <span className="font-metric-table text-body-sm px-2 py-0.5 rounded bg-surface-container-lowest text-outline whitespace-nowrap">{main ? (x as Record<string, string>)[main.status] ?? main.status : "—"}</span></div>
              <div className="mt-2"><div className="font-headline-lg font-bold text-on-surface tabular-nums tracking-tight whitespace-nowrap text-[clamp(14px,8cqw,24px)] leading-8">{main?.partner_balance_minor != null ? mo(num(main.partner_balance_minor), "DZD", lang) : "—"}</div><span className="font-body-sm text-body-sm text-outline">{x.opSub}</span></div>
            </div>
            <div className="mt-6 bg-surface-container-low rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between font-metric-table text-body-sm"><span className="text-on-surface-variant font-label-sm">{x.inst}:</span><span className="text-on-surface tracking-wider">{main?.institution_code ?? "—"}</span></div>
              <div className="flex items-center justify-between font-metric-table text-body-sm"><span className="text-on-surface-variant font-label-sm">{x.acc}:</span><span className="text-on-surface tracking-wider">{main ? `••••${main.last4}` : x.none}</span></div>
              <div className="pt-1 flex justify-end"><Link href="/dashboard/accounts" className="text-xs text-primary hover:text-secondary-fixed font-metric-table transition-colors flex items-center gap-1"><span className="material-symbols-outlined text-[14px]">open_in_new</span><span>{x.manage}</span></Link></div>
            </div>
          </div>
          <div className="relative overflow-hidden rounded-xl bg-surface-container p-6 shadow-xl flex flex-col justify-between [container-type:inline-size]">
            <div className="absolute -right-8 -top-8 w-32 h-32 bg-tertiary/15 rounded-full blur-2xl pointer-events-none" />
            <div>
              <div className="flex items-center justify-between pb-3 gap-2"><div className="flex items-center gap-2 min-w-0"><span className="p-2 rounded bg-surface-container-lowest text-tertiary"><span className="material-symbols-outlined text-[20px]">show_chart</span></span><span className="font-label-md text-label-md text-on-surface-variant truncate">{x.fl}</span></div>
                <span className="font-metric-table text-body-sm px-2 py-0.5 rounded bg-tertiary-container text-on-tertiary font-semibold whitespace-nowrap">{num(s.awaiting)} {x.awaiting.split(" ")[0]}</span></div>
              <div className="mt-2"><div className="font-headline-lg font-bold text-on-surface tabular-nums tracking-tight whitespace-nowrap text-[clamp(14px,8cqw,24px)] leading-8">{mo(num(s.inflight), "DZD", lang)}</div>
                <div className="flex items-center gap-1.5 mt-1"><span className="material-symbols-outlined text-tertiary text-[16px]">trending_up</span><span className="font-metric-table text-body-sm text-tertiary font-semibold">{mo(num(s.done30), "DZD", lang)} {x.done30}</span></div></div>
            </div>
            <div className="mt-6 bg-surface-container-low rounded-lg p-3">
              <div className="flex items-center justify-between mb-1.5"><span className="font-label-sm text-label-sm text-on-surface-variant">{x.sweep}</span><span className="flex items-center gap-1 font-label-sm text-label-sm text-tertiary"><span className="w-1.5 h-1.5 rounded-full bg-tertiary" /> {x.active}</span></div>
              <p className="font-body-sm text-body-sm text-outline leading-tight">{x.sweepNote} {num(s.awaiting)} {x.awaiting}.</p>
            </div>
          </div>
          <div className="relative overflow-hidden rounded-xl bg-surface-container p-6 shadow-xl flex flex-col justify-between [container-type:inline-size]">
            <div className="absolute -right-8 -top-8 w-32 h-32 bg-secondary-container/20 rounded-full blur-2xl pointer-events-none" />
            <div>
              <div className="flex items-center justify-between pb-3 gap-2"><div className="flex items-center gap-2 min-w-0"><span className="p-2 rounded bg-surface-container-lowest text-secondary"><span className="material-symbols-outlined text-[20px]">lock_clock</span></span><span className="font-label-md text-label-md text-on-surface-variant truncate">{x.lim}</span></div>
                <span className="font-metric-table text-body-sm px-2 py-0.5 rounded bg-surface-container-lowest text-outline whitespace-nowrap">{num(cs.n)} {x.cardsActive.split(" ")[0]}</span></div>
              <div className="mt-2"><div className="font-headline-lg font-bold text-on-surface tabular-nums tracking-tight whitespace-nowrap text-[clamp(14px,8cqw,24px)] leading-8">{mo(lim, "DZD", lang)}</div><span className="font-body-sm text-body-sm text-outline">{x.limNote}</span></div>
            </div>
            <div className="mt-6 bg-surface-container-low rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between text-body-sm"><span className="font-label-sm text-label-sm text-on-surface-variant">{x.used}</span><span className="font-metric-table text-label-sm font-semibold text-secondary">{usedPct}%</span></div>
              <div className="w-full h-1.5 rounded-full bg-surface-container-highest overflow-hidden"><div className="h-full bg-secondary rounded-full" style={{ width: `${usedPct}%` }} /></div>
              <p className="font-body-sm text-body-sm text-outline leading-tight">{x.limSub}</p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 rounded-xl bg-surface-container p-6 shadow-xl flex flex-col justify-between">
            <div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4">
                <div><h2 className="font-headline-lg text-headline-lg text-on-surface">{x.alloc}</h2><p className="font-body-md text-body-md text-on-surface-variant">{x.allocSub}</p></div>
                <div className="flex items-center gap-1.5 p-1 rounded-lg bg-surface-container-lowest self-start sm:self-auto">
                  <Link href={href({ view: "" })} className={`px-2.5 py-1 rounded font-label-sm text-label-sm ${!flow ? "bg-surface-container-high text-on-surface font-semibold" : "text-outline hover:text-on-surface transition-colors"}`}>{x.tAlloc}</Link>
                  <Link href={href({ view: "flow" })} className={`px-2.5 py-1 rounded font-label-sm text-label-sm ${flow ? "bg-surface-container-high text-on-surface font-semibold" : "text-outline hover:text-on-surface transition-colors"}`}>{x.tFlow}</Link>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 my-4 p-3 rounded-lg bg-surface-container-lowest">
                <div><span className="font-label-sm text-label-sm text-outline block">{x.total}</span><span className="font-metric-table text-on-surface font-semibold text-headline-sm tabular-nums break-words">{mo(sumBal, "DZD", lang)}</span></div>
                <div><span className="font-label-sm text-label-sm text-outline block">{x.flowL}</span><span className="font-metric-table text-tertiary font-semibold text-headline-sm tabular-nums break-words">{mo(num(s.done30), "DZD", lang)}</span></div>
                <div><span className="font-label-sm text-label-sm text-outline block">{x.fees}</span><span className="font-metric-table text-primary font-semibold text-headline-sm tabular-nums break-words">{mo(num(s.fees), "DZD", lang)}</span></div>
              </div>
              <div className="relative w-full h-52 bg-surface-container-low rounded-lg p-4 overflow-hidden flex flex-col justify-between">
                <div className="flex items-center justify-between text-body-sm font-metric-table text-outline gap-2"><span>{x.flowL}</span><span className="text-tertiary">{mo(ds[peakI] ?? 0, "DZD", lang)}</span></div>
                {num(s.done30) ? (
                  <svg className="w-full h-28 overflow-visible" preserveAspectRatio="none" viewBox="0 0 500 100">
                    <defs><linearGradient id="tg" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="var(--k-tertiary)" stopOpacity="0.3" /><stop offset="100%" stopColor="var(--k-tertiary)" stopOpacity="0" /></linearGradient></defs>
                    <path d={area(fl, 500, 100)} fill="url(#tg)" /><path d={fl} fill="none" stroke="var(--k-tertiary)" strokeWidth="2.5" />
                  </svg>) : <div className="h-28 flex items-center justify-center text-outline font-label-md text-label-md">{x.noData}</div>}
                <div className="flex items-center justify-between text-body-sm font-metric-table text-on-surface-variant pt-2"><span>{daily[0]?.d}</span><span>{daily[10]?.d}</span><span>{daily[20]?.d}</span><span className="text-tertiary">{daily[daily.length - 1]?.d}</span></div>
              </div>
            </div>
            <div className="mt-4 pt-3 flex flex-col gap-2">
              <div className="w-full h-3 rounded-full bg-surface-container-lowest flex overflow-hidden p-0.5 gap-0.5">
                {parts.map((p, i) => <div key={i} className={`h-full ${palette[i % 3]} ${i === 0 ? "rounded-l-full" : ""} ${i === parts.length - 1 ? "rounded-r-full" : ""}`} style={{ width: `${sumBal ? (p.v / sumBal) * 100 : 0}%` }} title={p.n} />)}
              </div>
              <div className="flex items-center justify-between flex-wrap gap-x-4 gap-y-1 text-body-sm font-label-sm">
                {parts.length ? parts.map((p, i) => <span key={i} className="flex items-center gap-1.5 text-on-surface"><span className={`w-2.5 h-2.5 rounded-full ${dot[i % 3]}`} /> {p.n} ({mo(p.v, "DZD", lang)})</span>) : <span className="text-outline">{x.none}</span>}
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-xl bg-surface-container p-6 shadow-xl flex flex-col justify-between space-y-4">
            <div className="flex items-center justify-between gap-2"><div><h2 className="font-headline-lg text-headline-lg text-on-surface">{x.cards}</h2><p className="font-body-md text-body-md text-on-surface-variant">{x.cardsSub}</p></div>
              <Link href="/dashboard/cards" className="h-8 px-2.5 rounded bg-surface-container-high hover:bg-surface-container-highest text-primary font-label-sm text-label-sm flex items-center gap-1 transition-colors"><span className="material-symbols-outlined text-[16px]">add</span><span>{x.issue}</span></Link></div>
            <div className="space-y-3">
              {cards.length ? cards.map((c, i) => { const mp = num(c.monthly_minor); const pc = mp ? Math.min(100, (num(c.spent) / mp) * 100) : 0; const ini = c.cardholder_name.split(/\s+/).map((w) => w[0]).join("").slice(0, 3).toUpperCase();
                return (<div key={c.id} className="p-3.5 rounded-lg bg-surface-container-low transition-all">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0"><div className={`w-10 h-10 rounded-lg bg-surface-container-highest flex items-center justify-center font-metric-table font-semibold shrink-0 ${avCls[i % 3]}`}>{ini}</div>
                      <div className="min-w-0"><span className="font-label-md text-label-md text-on-surface font-semibold block leading-tight truncate">{c.cardholder_name}</span><span className="font-body-sm text-body-sm text-outline block truncate">{c.name} • {c.type} (••••{c.last4 ?? "----"})</span></div></div>
                    <Link href={`/dashboard/cards/${c.id}`} className={`font-metric-table text-body-sm px-2.5 py-1 rounded bg-surface-container hover:bg-surface-container-high transition-colors whitespace-nowrap ${c.status === "frozen" ? "text-error" : "text-on-surface"}`}>{x.manageCard}</Link>
                  </div>
                  <div className="mt-3"><div className="flex items-center justify-between font-metric-table text-body-sm mb-1 gap-2"><span className="text-on-surface-variant">{mo(num(c.spent), "DZD", lang)} {x.spent}</span><span className="text-on-surface font-semibold">{mp ? `${pc.toFixed(1)}% ${x.of} ${mo(mp, "DZD", lang)}` : "—"}</span></div>
                    <div className="w-full h-1.5 rounded-full bg-surface-container-highest overflow-hidden"><div className={`h-full rounded-full ${["bg-primary-container", "bg-secondary-fixed-dim", "bg-tertiary"][i % 3]}`} style={{ width: `${pc}%` }} /></div></div>
                </div>); }) : <div className="p-3.5 rounded-lg bg-surface-container-low font-label-md text-label-md text-outline">{x.noCards}</div>}
            </div>
            <div className="pt-2 flex items-center justify-between text-body-sm font-metric-table text-outline gap-2"><span>{num(cs.n)} {x.cardsActive}</span><Link className="text-primary hover:underline" href="/dashboard/cards">{x.viewAll} →</Link></div>
          </div>
        </div>

        <div className="rounded-xl bg-surface-container p-6 shadow-xl space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-2">
            <div><h2 className="font-headline-lg text-headline-lg text-on-surface">{x.led}</h2><p className="font-body-md text-body-md text-on-surface-variant">{x.ledSub}</p></div>
            <div className="flex items-center gap-2 overflow-x-auto pb-1 md:pb-0">
              {tfTabs.map(([k, label]) => <Link key={k} href={href({ tf: k === "all" ? "" : k, p: "" })} className={`px-3 py-1.5 rounded font-label-sm text-label-sm whitespace-nowrap ${tf === k ? "bg-surface-container-highest text-primary font-semibold" : "bg-surface-container-low hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface transition-colors"}`}>{label}</Link>)}
            </div>
          </div>
          <div className="w-full overflow-x-auto rounded-lg bg-surface-container-lowest">
            <table data-ref="" className="w-full text-left border-collapse">
              <thead><tr className="bg-surface-container-low text-outline font-label-sm text-label-sm uppercase tracking-wider">
                <th className="py-3 px-4 whitespace-nowrap">{x.cp}</th><th className="py-3 px-4 whitespace-nowrap">{x.ch}</th><th className="py-3 px-4 whitespace-nowrap">{x.tx}</th><th className="py-3 px-4 whitespace-nowrap">{x.fee}</th><th className="py-3 px-4 text-right whitespace-nowrap">{x.amt}</th><th className="py-3 px-4 text-center">{x.status}</th></tr></thead>
              <tbody className="font-body-md text-body-md">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-surface-container transition-colors">
                    <td className="py-3.5 px-4"><div className="flex items-center gap-3"><div className="w-8 h-8 rounded bg-primary-container/20 text-primary flex items-center justify-center shrink-0"><span className="material-symbols-outlined text-[18px]">north_east</span></div>
                      <div className="min-w-0"><span className="font-label-md text-label-md font-semibold text-on-surface block leading-tight truncate max-w-[220px]">{r.bname}</span><span className="font-metric-table text-body-sm text-outline block truncate max-w-[220px]">{r.purpose} • {r.reference}</span></div></div></td>
                    <td className="py-3.5 px-4 font-body-md text-body-md text-on-surface-variant whitespace-nowrap">{r.inst ?? r.icode}</td>
                    <td className="py-3.5 px-4 font-metric-table text-body-sm text-outline whitespace-nowrap">{r.icode} • ••••{r.blast4}<br />{x.sandboxRail}</td>
                    <td className="py-3.5 px-4 font-metric-table text-body-sm text-on-surface-variant whitespace-nowrap">{mo(num(r.fee_estimate_minor), r.currency, lang)}</td>
                    <td className="py-3.5 px-4 text-right font-metric-table text-label-md font-bold text-on-surface whitespace-nowrap">-{mo(num(r.amount_minor), r.currency, lang)}</td>
                    <td className="py-3.5 px-4 text-center"><span className={`inline-flex items-center px-2 py-0.5 rounded font-label-sm text-[11px] font-semibold whitespace-nowrap ${tone(r.status)}`}>{r.status.replaceAll("_", " ")}</span></td>
                  </tr>))}
                {!rows.length && <tr><td colSpan={6} className="py-6 px-4 text-outline font-label-md text-label-md">{x.noData}</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2">
            <div className="font-metric-table text-body-sm text-outline">{x.showing} {total ? (page - 1) * PAGE + 1 : 0}-{Math.min(total, page * PAGE)} {x.ofL} {total} {x.entries}</div>
            <div className="flex items-center gap-4 font-metric-table text-body-sm text-outline">
              {page > 1 ? <Link href={href({ p: String(page - 1) })} className="hover:text-on-surface">{x.prev}</Link> : <span className="opacity-60">{x.prev}</span>}<span className="text-on-surface">{page}</span>
              {page * PAGE < total ? <Link href={href({ p: String(page + 1) })} className="hover:text-on-surface">{x.next}</Link> : <span className="opacity-60">{x.next}</span>}
            </div>
          </div>
        </div>
      </div>
    </Shell>);
}
