import Link from "next/link";
import type { ReactNode } from "react";
import { LogOut, ShieldCheck } from "lucide-react";
import { logout, setLang } from "@/app/actions";
import { getT, LANGS } from "@/lib/i18n";
import ThemeToggle from "@/components/ThemeToggle";
import NavLinks from "@/components/NavLinks";

const tone: Record<string, string> = {
  succeeded: "bg-emerald-50 text-emerald-700", verified: "bg-emerald-50 text-emerald-700", refunded: "bg-zinc-100 text-zinc-700",
  partially_refunded: "bg-amber-50 text-amber-700", failed: "bg-rose-50 text-rose-700", rejected: "bg-rose-50 text-rose-700",
  requires_authentication: "bg-sky-50 text-sky-700", requires_payment_method: "bg-zinc-100 text-zinc-600", draft: "bg-zinc-100 text-zinc-600", submitted: "bg-sky-50 text-sky-700",
  delivered: "bg-emerald-50 text-emerald-700", approved: "bg-emerald-50 text-emerald-700", pending: "bg-amber-50 text-amber-700", info_required: "bg-amber-50 text-amber-700", restricted: "bg-rose-50 text-rose-700", shipped: "bg-sky-50 text-sky-700", open: "bg-amber-50 text-amber-700", under_review: "bg-sky-50 text-sky-700", confirmed: "bg-emerald-50 text-emerald-700",
  resolved_refund: "bg-zinc-100 text-zinc-700", resolved_partial: "bg-zinc-100 text-zinc-700", returned: "bg-rose-50 text-rose-700",
};
export async function Badge({ s }: { s: string }) {
  const { t } = await getT();
  return <span className={`chip border-current/20 ${tone[s] ?? "bg-zinc-100 text-zinc-700"}`}>{t(`s.${s}`, s.replaceAll("_", " "))}</span>;
}
export const Sandbox = () => <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800">Sandbox</span>;
export const Stat = ({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) => (
  <div className="card min-w-0 [container-type:inline-size]"><div className="text-[13px] font-medium text-zinc-500">{label}</div><div className="money mt-1 whitespace-nowrap font-bold leading-tight text-[clamp(14px,9.5cqw,32px)]">{value}</div>{hint && <div className="mt-1 text-xs text-zinc-400">{hint}</div>}</div>);

export async function LangSwitch({ dark }: { dark?: boolean }) {
  const { lang } = await getT();
  return (
    <div className="flex gap-1 text-xs">{LANGS.map((l) => (
      <form key={l} action={setLang.bind(null, l)}><button className={`rounded px-1.5 py-0.5 uppercase ${l === lang ? (dark ? "bg-white/20 text-white" : "bg-brand-100 text-brand-700") : dark ? "text-white/60 hover:text-white" : "text-zinc-500 hover:text-zinc-800"}`}>{l}</button></form>))}</div>);
}

export async function Shell({ title, nav, user, children }: { title: string; nav: [string, string][]; user: { name: string; role: string }; children: ReactNode }) {
  const { t } = await getT();
  return (
    <div className="flex min-h-screen">
      <aside className="sidebar hidden w-[260px] shrink-0 flex-col p-4 md:flex">
        <Link href="/" className="mb-6 flex items-center gap-2 font-display text-lg font-bold text-white"><ShieldCheck size={20} className="text-[var(--accent)]" /> ShyftPay</Link>
        <nav className="flex flex-1 flex-col gap-1 text-sm">
          <NavLinks items={nav.map(([h, k]) => [h, t(k)] as [string, string])} />
        </nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="topbar sticky top-0 z-20 flex h-16 items-center gap-3 px-4 md:px-8">
          <Link href="/" className="flex items-center gap-2 font-display font-bold md:hidden"><ShieldCheck size={18} className="text-[var(--accent)]" /> ShyftPay</Link>
          <span className="chip max-md:!hidden gap-1.5" style={{ background: "color-mix(in srgb, var(--warn) 12%, transparent)", borderColor: "color-mix(in srgb, var(--warn) 35%, transparent)", color: "var(--warn)" }}><span className="h-1.5 w-1.5 rounded-full" style={{ background: "var(--warn)" }} />{t("c.sandboxEnv", "Sandbox")}</span>
          <div className="ml-auto flex min-w-0 items-center gap-2 md:gap-3">
            <LangSwitch /><ThemeToggle />
            <div className="hidden items-center gap-2 border-s ps-3 md:flex" style={{ borderColor: "var(--border)" }}>
              <span className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold text-white" style={{ background: "linear-gradient(135deg,var(--primary),var(--primary-2))" }}>{user.name.trim().slice(0, 2).toUpperCase()}</span>
              <div className="leading-tight"><div className="text-[13px] font-semibold">{user.name}</div><div className="mono text-[11px] text-zinc-500">{user.role}</div></div>
            </div>
            <form action={logout}><button className="btn-ghost !h-8 !px-3 text-xs" aria-label={t("c.logout")} title={t("c.logout")}><LogOut size={14} className="md:hidden" /><span className="hidden md:inline">{t("c.logout")}</span></button></form>
          </div>
        </header>
        <nav className="flex gap-1 overflow-x-auto px-4 pt-3 md:hidden"><NavLinks items={nav.map(([h, k]) => [h, t(k)] as [string, string])} tone="top" /></nav>
        <main className="min-w-0 flex-1 p-4 md:p-8">
          <h1 className="page-title mb-6">{title}</h1>
          {children}
        </main>
      </div>
    </div>);
}
export const adminNav: [string, string][] = [["/admin", "nav.overview"], ["/admin/merchants", "nav.merchants"], ["/admin/kyb", "nav.kyb"], ["/admin/forms", "nav.forms"], ["/admin/orders", "nav.ordersSandbox"], ["/admin/disputes", "nav.disputes"], ["/admin/settlements", "nav.settlements"], ["/admin/ledger", "nav.ledger"], ["/admin/audit", "nav.audit"], ["/admin/flags", "nav.flags"], ["/security", "nav.security"]];
