import Link from "next/link";
import type { ReactNode } from "react";

/** Reference-design building blocks (Obsidian Kinetic). Server-safe, token-only styling. */
export function PageHead({ title, sub, chip, actions }: { title: string; sub?: string; chip?: string; actions?: ReactNode }) {
  return (
    <div className="relative w-full">
      <div className="page-glow absolute -top-12 left-1/4 w-96 h-96 bg-primary/10 rounded-full blur-3xl pointer-events-none -z-10" />
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-space-md py-space-md">
        <div className="flex flex-col min-w-0">
          <div className="flex items-center gap-space-xs flex-wrap"><h1 className="page-h1 font-headline-lg text-headline-lg text-on-surface tracking-tight">{title}</h1>{chip && <span className="px-2 py-0.5 rounded bg-surface-container text-tertiary font-metric-table text-[11px] font-semibold tracking-wide">{chip}</span>}</div>
          {sub && <p className="font-label-md text-label-md text-on-surface-variant mt-0.5">{sub}</p>}
        </div>
        {actions && <div className="flex items-center flex-wrap gap-space-sm">{actions}</div>}
      </div>
    </div>);
}

export function Panel({ title, sub, actions, flush, className = "", children }: { title?: string; sub?: string; actions?: ReactNode; flush?: boolean; className?: string; children: ReactNode }) {
  return (
    <section className={`bg-surface-container-low rounded-xl shadow-md overflow-hidden ${className}`}>
      {(title || actions) && (
        <div className="p-space-md flex flex-col md:flex-row md:items-center justify-between gap-space-sm">
          <div className="min-w-0">{title && <h2 className="font-headline-lg text-headline-lg text-on-surface tracking-tight">{title}</h2>}{sub && <p className="font-label-md text-label-md text-on-surface-variant">{sub}</p>}</div>
          {actions}
        </div>)}
      <div className={flush ? "" : `px-space-md pb-space-md ${title || actions ? "" : "pt-space-md"}`}>{children}</div>
    </section>);
}

export function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "error" | "ok"; children: ReactNode }) {
  const c = { info: "bg-primary-container/15 text-on-surface", warn: "bg-warning/15 text-warning", error: "bg-error/10 text-error", ok: "bg-tertiary/10 text-tertiary" }[tone];
  const ic = { info: "info", warn: "warning", error: "error", ok: "check_circle" }[tone];
  return <div className={`mb-space-md flex items-start gap-space-sm rounded-lg p-space-sm font-label-md text-label-md ${c}`}><span className="material-symbols-outlined text-[18px] mt-px">{ic}</span><div className="min-w-0">{children}</div></div>;
}

export function Pills({ items }: { items: { href: string; label: string; active: boolean }[] }) {
  return (
    <div className="flex items-center gap-1 bg-surface-container-lowest p-1 rounded-lg overflow-x-auto max-w-full">
      {items.map((it) => <Link key={it.href + it.label} href={it.href} className={`px-3 py-1 text-label-sm rounded whitespace-nowrap ${it.active ? "font-semibold bg-surface-container-high text-primary shadow-sm" : "font-normal text-outline hover:text-on-surface"}`}>{it.label}</Link>)}
    </div>);
}

type Head = string | [string, "right" | "center"];
export function RefTable({ heads, empty, count, children }: { heads: Head[]; empty?: string; count?: number; children: ReactNode }) {
  return (
    <div className="w-full overflow-x-auto">
      <table data-ref="" className="w-full text-left">
        <thead className="bg-surface-container-lowest text-outline font-label-sm text-label-sm uppercase tracking-wider"><tr>
          {heads.map((h, i) => { const [l, a] = typeof h === "string" ? [h, ""] : h; return <th key={i} scope="col" className={`py-3 px-space-md whitespace-nowrap ${a === "right" ? "text-right" : a === "center" ? "text-center" : ""}`}>{l}</th>; })}
        </tr></thead>
        <tbody className="divide-y divide-surface-container">{children}</tbody>
      </table>
      {empty && count === 0 && <p className="p-space-md font-label-md text-label-md text-outline">{empty}</p>}
    </div>);
}
export const TD = "py-3.5 px-space-md";
export const TDM = "py-3.5 px-space-md font-metric-table text-body-sm text-on-surface-variant whitespace-nowrap";
export const TR = "hover:bg-surface-container transition-colors";
const TONES = ["text-primary", "text-secondary", "text-tertiary", "text-outline"];

/** Avatar tile + name + mono sub-line, as in the reference activity table. */
export function Cell({ name, sub, i = 0 }: { name: string; sub?: ReactNode; i?: number }) {
  const ini = name.replace(/[^\p{L}\p{N} ]/gu, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "··";
  return (
    <div className="flex items-center gap-space-sm">
      <div className={`w-9 h-9 rounded-lg bg-surface-container-highest flex items-center justify-center font-bold font-headline-sm text-[12px] shrink-0 ${TONES[i % 4]}`}>{ini}</div>
      <div className="min-w-0"><div className="font-headline-sm text-label-md text-on-surface font-semibold truncate max-w-[260px]">{name}</div>{sub != null && <div className="font-metric-table text-body-sm text-outline truncate max-w-[260px]">{sub}</div>}</div>
    </div>);
}
export const LinkBtn = ({ href, children, target }: { href: string; children: ReactNode; target?: string }) => (
  <Link href={href} target={target} className="inline-flex items-center gap-1 text-primary hover:text-on-surface font-label-sm text-label-sm font-semibold transition-colors whitespace-nowrap">{children}</Link>);
