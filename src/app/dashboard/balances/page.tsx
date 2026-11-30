import Link from "next/link";
import { q, num } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { money } from "@/lib/format";
import { Shell } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { getT } from "@/lib/i18n";

const OK = "('succeeded','partially_refunded','refunded')";
const L = {
  fr: { title: "Soldes", note: "Solde comptable interne (sandbox) : ShyftPay est non dépositaire et ne détient jamais de fonds. Ce n’est pas un solde bancaire.", net: "Solde net", pending: "Règlement demandé", settled: "Déjà réglé", rest: "Reste à régler",
    summary: "Récapitulatif du solde", gross: "Paiements bruts", fees: "Frais ShyftPay", refunds: "Remboursements", lessSettled: "Moins : réglé", lessPending: "Moins : règlement demandé", payouts: "Voir les règlements", transfer: "Virement",
    banks: "Comptes liés (solde déclaré par le partenaire)", acct: "Compte", status: "Statut", bal: "Solde", none: "Aucun compte lié", unk: "—" },
  en: { title: "Balances", note: "Internal ledger balance (sandbox): ShyftPay is non-custodial and never holds funds. This is not a bank balance.", net: "Net balance", pending: "Settlement requested", settled: "Already settled", rest: "Left to settle",
    summary: "Balance summary", gross: "Gross payments", fees: "ShyftPay fees", refunds: "Refunds", lessSettled: "Less: settled", lessPending: "Less: settlement requested", payouts: "View payouts", transfer: "Transfer",
    banks: "Linked accounts (partner-reported balance)", acct: "Account", status: "Status", bal: "Balance", none: "No linked account", unk: "—" },
  ar: { title: "الأرصدة", note: "رصيد دفتر داخلي (تجريبي): ShyftPay لا تحتفظ بالأموال أبدًا. هذا ليس رصيدًا مصرفيًا.", net: "الرصيد الصافي", pending: "تسوية مطلوبة", settled: "تمت تسويته", rest: "المتبقي للتسوية",
    summary: "ملخص الرصيد", gross: "المدفوعات الإجمالية", fees: "رسوم ShyftPay", refunds: "المبالغ المستردة", lessSettled: "ناقص: المسوّى", lessPending: "ناقص: تسوية مطلوبة", payouts: "عرض التسويات", transfer: "تحويل",
    banks: "الحسابات المرتبطة (رصيد مصرّح به من الشريك)", acct: "حساب", status: "الحالة", bal: "الرصيد", none: "لا حساب مرتبط", unk: "—" },
} as const;

export default async function Balances() {
  const u = await requireUser("merchant", "payments:read"); const { t, lang } = await getT(); const x = L[lang as keyof typeof L] ?? L.fr;
  const org = u.org_id;
  const s = (await q<Record<string, string>>(`select coalesce(sum(amount_minor) filter (where status in ${OK}),0) gross, coalesce(sum(fee_minor) filter (where status in ${OK}),0) fees, coalesce(sum(refunded_minor),0) refunds from payments where org_id=$1`, [org]))[0];
  const st = (await q<{ status: string; amt: string }>("select status, coalesce(sum(amount_minor),0) amt from settlements where org_id=$1 group by status", [org]));
  const amt = (k: string) => num(st.find((r) => r.status === k)?.amt ?? 0);
  const gross = num(s.gross), fees = num(s.fees), refunds = num(s.refunds), netBal = gross - fees - refunds, settled = amt("confirmed"), pending = amt("requested"), rest = netBal - settled - pending;
  const banks = can(u.role, "banking:read") ? await q<{ nickname: string | null; institution_code: string; last4: string; partner_balance_minor: string | null; status: string }>("select nickname,institution_code,last4,partner_balance_minor,status from bank_accounts where org_id=$1 order by is_default desc, created_at", [org]) : [];
  const stat = (label: string, v: number, em?: boolean) => <div className="min-w-0"><div className="text-sm text-on-surface">{label}</div><div className={`mt-1 text-[24px] leading-8 whitespace-nowrap ${em ? "font-bold" : "font-normal"} text-on-surface`}>{money(v, "DZD", lang)}</div></div>;
  const row = (label: string, v: number, strong?: boolean) => <tr key={label}><td className={strong ? "font-semibold" : ""}>{label}</td><td className={`text-right ${strong ? "font-semibold" : ""}`}>{money(v, "DZD", lang)}</td></tr>;
  return (
    <Shell title={x.title} nav={merchantNav} user={u} actions={<><Link className="btn-ghost" href="/dashboard/payouts">{x.payouts}</Link>{can(u.role, "transfers:create") && <Link className="btn" href="/dashboard/transfers">{x.transfer}</Link>}</>}>
      <p className="mb-6 rounded-lg bg-surface-container-low p-3 text-sm text-on-surface-variant">{x.note}</p>
      <div className="mb-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">{stat(x.net, netBal, true)}{stat(x.pending, pending)}{stat(x.settled, settled)}{stat(x.rest, rest, true)}</div>
      <h2 className="mb-2 text-base font-bold text-on-surface">{x.summary}</h2>
      <div className="card mb-8 overflow-x-auto p-0"><table className="w-full text-sm"><tbody>{row(x.gross, gross)}{row(`− ${x.fees}`, fees ? -fees : 0)}{row(`− ${x.refunds}`, refunds ? -refunds : 0)}{row(x.net, netBal, true)}{row(x.lessSettled, settled ? -settled : 0)}{row(x.lessPending, pending ? -pending : 0)}{row(x.rest, rest, true)}</tbody></table></div>
      {can(u.role, "banking:read") && <><h2 className="mb-2 text-base font-bold text-on-surface">{x.banks}</h2>
        <div className="card overflow-x-auto p-0"><table className="w-full text-sm" data-stack><thead><tr className="text-left"><th>{x.acct}</th><th>{x.status}</th><th className="text-right">{x.bal}</th></tr></thead>
          <tbody>{banks.map((b, i) => <tr key={i}><td data-label={x.acct}>{b.nickname ?? b.institution_code} ••••{b.last4}</td><td data-label={x.status}>{b.status.replaceAll("_", " ")}</td><td data-label={x.bal} className="text-right">{b.partner_balance_minor == null ? x.unk : money(b.partner_balance_minor, "DZD", lang)}</td></tr>)}</tbody></table>
          {!banks.length && <p className="p-6 text-sm text-on-surface-variant">{x.none}</p>}</div></>}
      <span className="hidden">{t("nav.overview")}</span>
    </Shell>);
}
