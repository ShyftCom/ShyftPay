import Link from "next/link";
import Logo from "@/components/Logo";
import type { ReactNode } from "react";
import { logout, setLang } from "@/app/actions";
import { getT, LANGS } from "@/lib/i18n";
import ThemeToggle from "@/components/ThemeToggle";
import NavLinks from "@/components/NavLinks";
import Shortcuts from "@/components/Shortcuts";
import DevDrawer, { type DevLabels } from "@/components/DevDrawer";
import { can } from "@/lib/rbac";
import SearchBox from "@/components/SearchBox";
import StackTables from "@/components/StackTables";
import { PageHead } from "@/components/ref";
import { groupNav } from "@/components/navmeta";

const tone: Record<string, string> = {
  succeeded: "bg-tertiary/10 text-tertiary", verified: "bg-tertiary/10 text-tertiary", refunded: "bg-surface-container-highest text-on-surface-variant",
  partially_refunded: "bg-surface-container-highest text-secondary", failed: "bg-error/10 text-error", rejected: "bg-error/10 text-error",
  requires_authentication: "bg-primary-container/20 text-primary", requires_payment_method: "bg-surface-container-highest text-on-surface-variant", draft: "bg-surface-container-highest text-on-surface-variant", submitted: "bg-primary-container/20 text-primary",
  delivered: "bg-tertiary/10 text-tertiary", completed: "bg-tertiary/10 text-tertiary", cancelled: "bg-surface-container-highest text-on-surface-variant", approved: "bg-tertiary/10 text-tertiary", pending: "bg-surface-container-highest text-secondary", info_required: "bg-surface-container-highest text-secondary", restricted: "bg-error/10 text-error", shipped: "bg-primary-container/20 text-primary", open: "bg-surface-container-highest text-secondary", under_review: "bg-primary-container/20 text-primary", confirmed: "bg-tertiary/10 text-tertiary",
  resolved_refund: "bg-surface-container-highest text-on-surface-variant", resolved_partial: "bg-surface-container-highest text-on-surface-variant", returned: "bg-error/10 text-error",
};
export async function Badge({ s }: { s: string }) {
  const { t } = await getT();
  return <span className={`chip ${tone[s] ?? "bg-surface-container-highest text-on-surface-variant"}`}>{t(`s.${s}`, s.replaceAll("_", " "))}</span>;
}
export const Sandbox = () => <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800">Sandbox</span>;
export const Stat = ({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) => (
  <div className="card sp-tk min-w-0 p-space-md [container-type:inline-size]">
    <div className="font-label-md text-label-md text-on-surface-variant">{label}</div>
    <div className="mt-space-xs font-metric-table font-bold text-on-surface tracking-tight whitespace-nowrap text-[clamp(15px,9.5cqw,24px)] leading-8">{value}</div>
    {hint && <div className="mt-space-sm font-label-sm text-label-sm text-outline">{hint}</div>}
  </div>);

export async function LangSwitch({ dark }: { dark?: boolean }) {
  const { lang } = await getT();
  return (
    <div className="flex gap-1 text-xs">{LANGS.map((l) => (
      <form key={l} action={setLang.bind(null, l)}><button className={`rounded px-1.5 py-0.5 uppercase ${l === lang ? (dark ? "bg-white/20 text-white" : "bg-brand-100 text-brand-700") : dark ? "text-white/60 hover:text-white" : "text-zinc-500 hover:text-zinc-800"}`}>{l}</button></form>))}</div>);
}

export async function Shell({ title, nav, user, bare, sub, chip, actions, children }: { title: string; nav: [string, string][]; user: { name: string; role: string }; bare?: boolean; sub?: string; chip?: string; actions?: ReactNode; children: ReactNode }) {
  const { t, lang } = await getT();
  const groups = groupNav(nav);
  const showDev = nav.some(([h]) => h === "/dashboard/developers") && can(user.role, "developers:manage");
  const devLabels = Object.fromEntries((["bar", "overview", "keys", "webhooks", "logs", "full", "docs", "loading", "error", "none", "active", "revoked", "expired", "never", "lastUsed", "enabled", "disabled", "close", "open", "retry"] as const).map((k) => [k, t(`dd.${k}`)])) as DevLabels;
  const scNav = nav.map(([h, k]) => [h, t(k)] as [string, string]);
  const hasPayout = nav.some(([h]) => h === "/dashboard/transfers");
  const initials = user.name.trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  return (
    <div className="bg-background font-body-md text-on-surface antialiased min-h-screen">
      <input id="nav-toggle" type="checkbox" className="peer sr-only" tabIndex={-1} aria-hidden="true" />
      <label htmlFor="nav-toggle" aria-hidden="true" className="fixed inset-0 z-[45] hidden bg-black/50 peer-checked:block lg:!hidden" />
      <aside className="app-aside fixed start-0 top-0 h-full w-60 bg-surface-container-lowest shadow-[0_1px_8px_rgba(0,0,0,0.04)] z-50 flex flex-col justify-between -translate-x-full rtl:translate-x-full peer-checked:translate-x-0 lg:translate-x-0 lg:rtl:translate-x-0 transition-transform duration-200">
        <div className="flex flex-col flex-1 overflow-y-auto">
          <div className="app-aside-head h-16 px-space-md flex items-center justify-between bg-surface-container-low shrink-0">
            <Link href="/" className="flex items-center gap-space-sm">
              <div className="flex flex-col gap-1"><Logo className="h-7 w-auto" /><span className="inline-flex items-center gap-space-xs"><span className="px-1.5 py-0.5 rounded bg-primary-container text-on-primary-container font-label-sm text-[10px] uppercase font-bold tracking-wider leading-none">Sandbox</span><span className="font-label-sm text-label-sm text-on-surface-variant">Payment orchestration</span></span></div>
            </Link>
            <label htmlFor="nav-toggle" className="lg:hidden cursor-pointer p-1 text-on-surface-variant" aria-label="Close menu"><span className="material-symbols-outlined">close</span></label>
          </div>
          <nav className="flex-1 px-space-sm py-space-md space-y-space-xs">
            <Shortcuts items={scNav} label={t("sc.title")} scope={nav.some(([h]) => h.startsWith("/admin")) ? "admin" : "merchant"} />
            {groups.map((g, i) => (
              <div key={g.key} className="space-y-space-xs">
                <div className={`px-space-sm py-space-xs ${i ? "pt-space-sm" : ""}`}><span className="nav-group font-label-sm text-label-sm text-outline uppercase tracking-wider font-semibold">{t(g.key)}</span></div>
                <NavLinks items={g.items.map(([h, k]) => [h, t(k)] as [string, string])} />
              </div>))}
          </nav>
        </div>
        <div className="p-space-sm m-space-sm rounded-xl bg-surface-container-low shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
          <div className="flex items-center justify-between mb-space-xs">
            <div className="flex items-center gap-space-xs"><span className="material-symbols-outlined text-primary text-[18px]">shield</span><span className="font-headline-sm text-headline-sm text-on-surface">{t("sb.title")}</span></div>
            <span className="font-label-sm text-label-sm text-tertiary font-medium">{t("sb.state")}</span>
          </div>
          <p className="font-body-sm text-body-sm text-on-surface-variant leading-snug mb-space-sm">{t("sb.body")}</p>
          <div className="w-full h-1.5 bg-surface-container-highest rounded-full overflow-hidden mb-space-xs"><div className="h-full bg-gradient-to-r from-primary via-primary-container to-tertiary w-full rounded-full" /></div>
          <div className="flex items-center justify-between text-outline"><span className="font-label-sm text-label-sm">{t("sb.foot")}</span><span className="font-metric-table text-metric-table text-on-surface">{t("sb.foot2")}</span></div>
        </div>
      </aside>
      <div className="lg:ps-60">
        <header className="app-header fixed top-0 start-0 lg:start-60 end-0 h-16 bg-surface-dim/80 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)] z-40 px-space-md lg:px-space-lg flex items-center justify-between gap-space-sm">
          <div className="flex items-center gap-space-md min-w-0">
            <label htmlFor="nav-toggle" className="lg:hidden cursor-pointer p-1 -ms-1 text-on-surface-variant" aria-label="Open menu"><span className="material-symbols-outlined">menu</span></label>
            <div className="hidden xl:flex items-center gap-space-xs px-2.5 py-1 rounded-full bg-surface-container-low whitespace-nowrap">
              <span className="relative flex h-2 w-2"><span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-tertiary opacity-75" /><span className="relative inline-flex rounded-full h-2 w-2 bg-tertiary" /></span>
              <span className="font-label-sm text-label-sm text-on-surface tracking-wide">{t("c.sandboxEnv", "Sandbox environment")}</span>
            </div>
            <SearchBox placeholder={t("c.search")} />
          </div>
          <div className="flex items-center gap-space-sm md:gap-space-md shrink-0">
            {hasPayout && <Link href="/dashboard/transfers" className="hidden xl:flex h-9 px-space-md rounded-lg bg-gradient-to-r from-primary-container to-secondary-container text-on-primary font-label-md text-label-md font-semibold items-center gap-1.5 hover:opacity-95 shadow-[0_2px_8px_rgba(139,92,246,0.3)] transition-all whitespace-nowrap"><span className="material-symbols-outlined text-[18px]">add</span><span>{t("c.sendPayout")}</span></Link>}
            <ThemeToggle />
            <Link href="/notifications" aria-label={t("nav.notifications")} className="relative p-2 rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface transition-colors"><span className="material-symbols-outlined text-[22px]">notifications</span></Link>
            <div className="hidden sm:block h-6 w-px bg-surface-container-high" />
            <details className="relative group">
              <summary className="flex items-center gap-space-sm cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                <span className="w-8 h-8 rounded-full ring-1 ring-primary/40 bg-surface-container-high flex items-center justify-center font-headline-sm text-[12px] text-primary">{initials}</span>
                <div className="hidden lg:flex flex-col text-start"><div className="flex items-center gap-1"><span className="font-headline-sm text-headline-sm text-on-surface leading-tight whitespace-nowrap">{user.name}</span><span className="material-symbols-outlined text-outline text-[16px]">expand_more</span></div><span className="font-metric-table text-metric-table text-on-surface-variant text-[11px]">{user.role}</span></div>
              </summary>
              <div className="absolute end-0 top-full mt-2 w-56 rounded-xl bg-surface-container-high shadow-xl p-space-sm space-y-space-sm">
                <div className="px-space-sm pt-1"><div className="font-label-md text-label-md font-semibold text-on-surface truncate">{user.name}</div><div className="font-metric-table text-[11px] text-outline">{user.role}</div></div>
                <div className="px-space-sm"><LangSwitch /></div>
                <form action={logout}><button className="w-full flex items-center gap-space-sm px-space-sm py-space-xs rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface transition-colors cursor-pointer font-label-md text-label-md"><span className="material-symbols-outlined text-[20px]">logout</span><span>{t("c.logout")}</span></button></form>
              </div>
            </details>
          </div>
        </header>
        <StackTables />
        <main className={`w-full pt-16 bg-background px-margin-mobile lg:px-space-lg min-h-screen overflow-x-clip ${showDev ? "pb-12" : ""}`}>
          <div className="flex flex-col w-full pb-margin">
            {!bare && <PageHead title={title} sub={sub} chip={chip} actions={actions} />}
            {children}
          </div>
        </main>
        {showDev && <DevDrawer L={devLabels} lang={lang} />}
      </div>
    </div>);
}
export const adminNav: [string, string][] = [["/admin", "nav.overview"], ["/admin/merchants", "nav.merchants"], ["/admin/kyb", "nav.kyb"], ["/admin/forms", "nav.forms"], ["/admin/orders", "nav.ordersSandbox"], ["/admin/disputes", "nav.disputes"], ["/admin/settlements", "nav.settlements"], ["/admin/ledger", "nav.ledger"], ["/admin/audit", "nav.audit"], ["/admin/flags", "nav.flags"], ["/security", "nav.security"]];
