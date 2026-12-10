import Link from "next/link";
import type { ReactNode } from "react";

/** Reference-design building blocks (Obsidian Kinetic). Server-safe, token-only styling. */
export function PageHead({ title, sub, chip, actions }: { title: string; sub?: string; chip?: string; actions?: ReactNode }) {
  return (
    <div className="relative w-full">
      <div className="page-glow absolute -top-12 left-1/4 w-96 h-96 bg-primary/10 rounded-full blur-3xl pointer-events-none -z-10" />
      <div className="sp-rise flex flex-col lg:flex-row lg:items-end justify-between gap-space-md py-space-md">
        <div className="flex flex-col gap-1.5 min-w-0">
          {chip && <span className="sp-eb">{chip}</span>}
          <h1 className="page-h1 text-on-surface">{title}</h1>
          {sub && <p className="text-[15px] leading-relaxed text-on-surface-variant">{sub}</p>}
        </div>
        {actions && <div className="flex items-center flex-wrap gap-space-sm">{actions}</div>}
      </div>
    </div>);
}

export function Panel({ title, sub, actions, flush, className = "", children }: { title?: string; sub?: string; actions?: ReactNode; flush?: boolean; className?: string; children: ReactNode }) {
  return (
    <section className={`sp-panel bg-surface-container-low overflow-hidden ${className}`}>
      {(title || actions) && (
        <div className="p-space-md flex flex-col md:flex-row md:items-center justify-between gap-space-sm">
          <div className="min-w-0">{title && <h2 className="text-[17px] font-bold leading-6 tracking-[-0.01em] text-on-surface">{title}</h2>}{sub && <p className="text-[13.5px] text-on-surface-variant">{sub}</p>}</div>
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
      <div className={`w-9 h-9 rounded-full bg-primary-fixed flex items-center justify-center font-bold text-[12px] shrink-0 ${TONES[i % 4]}`}>{ini}</div>
      <div className="min-w-0"><div className="font-headline-sm text-label-md text-on-surface font-semibold truncate max-w-[260px]">{name}</div>{sub != null && <div className="font-metric-table text-body-sm text-outline truncate max-w-[260px]">{sub}</div>}</div>
    </div>);
}
export const LinkBtn = ({ href, children, target }: { href: string; children: ReactNode; target?: string }) => (
  <Link href={href} target={target} className="inline-flex items-center gap-1 text-primary hover:text-on-surface font-label-sm text-label-sm font-semibold transition-colors whitespace-nowrap">{children}</Link>);

/** ShyftPay 2027 KPI strip: one ticked card split into cells (label · mono value · optional delta pill · hint). */
export function KpiStrip({ items }: { items: { label: string; value: ReactNode; hint?: ReactNode; delta?: string; tone?: "ok" | "warn" | "bad" | "info" }[] }) {
  const tc = { ok: "bg-tertiary/15 text-tertiary", warn: "bg-warning/15 text-warning", bad: "bg-error-container text-error", info: "bg-primary-fixed text-primary" };
  return (
    <section className="sp-rise sp-panel sp-tk grid overflow-hidden [grid-template-columns:repeat(auto-fit,minmax(210px,1fr))]">
      {items.map((it, i) => (
        <div key={i} className="-me-px flex min-w-0 flex-col gap-2.5 border-e border-outline-variant px-[22px] pb-[18px] pt-[22px] [container-type:inline-size]">
          <div className="flex items-center justify-between gap-2"><span className="sp-eb truncate">{it.label}</span>{it.delta && <span className={`mono whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${tc[it.tone ?? "info"]}`}>{it.delta}</span>}</div>
          <div className="mono whitespace-nowrap text-[clamp(18px,11cqw,28px)] font-semibold leading-8 tracking-[-0.04em] text-on-surface">{it.value}</div>
          {it.hint != null && <div className="text-[12.5px] text-on-surface-variant">{it.hint}</div>}
        </div>))}
    </section>);
}

/** Server-rendered bar chart (last bar highlighted with the brand gradient). Values are plain numbers. */
export function Bars({ values, labels, height = 170, label = "Bar chart" }: { values: number[]; labels?: string[]; height?: number; label?: string }) {
  const max = Math.max(1, ...values);
  return (
    <div className="flex flex-col gap-2">
      <div role="img" aria-label={label} className="flex items-end gap-[5px]" style={{ height }}>
        {values.length === 0 ? <p className="self-center text-sm text-on-surface-variant">—</p> : values.map((v, i) => <div key={i} title={String(v)} className={`flex-1 rounded-t-[5px] rounded-b-[2px] ${i === values.length - 1 ? "bg-[image:var(--sp-grad)]" : "bg-[var(--sp-bar)]"}`} style={{ height: `${Math.max(2, Math.round((v / max) * 100))}%` }} />)}
      </div>
      {labels && <div className="mono flex justify-between text-[11px] text-on-surface-variant">{labels.map((l, i) => <span key={i}>{l}</span>)}</div>}
    </div>);
}

/** Work queue tile (icon, title, count, hint, action link) as in the Ops overview design. */
export function QueueTile({ icon, title, count, hint, href, action, tone = "info" }: { icon: string; title: string; count: ReactNode; hint?: string; href: string; action: string; tone?: "ok" | "warn" | "bad" | "info" }) {
  const tc = { ok: "bg-tertiary/15 text-tertiary", warn: "bg-warning/15 text-warning", bad: "bg-error-container text-error", info: "bg-primary-fixed text-primary" }[tone];
  return (
    <div className="flex items-center gap-3 rounded-[14px] bg-surface-container-low p-3.5 shadow-[inset_0_0_0_1px_var(--k-outline-variant)]">
      <span className={`flex size-[38px] shrink-0 items-center justify-center rounded-[10px] ${tc}`}><span aria-hidden="true" className="material-symbols-outlined text-[19px]">{icon}</span></span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5"><span className="flex flex-wrap items-baseline gap-2"><strong className="text-sm text-on-surface">{title}</strong><span className={`mono text-[12.5px] ${tc.split(" ")[1]}`}>{count}</span></span>{hint && <span className="text-xs text-on-surface-variant">{hint}</span>}</span>
      <Link href={href} className="btn-ghost !min-h-[38px] !px-3.5 text-[13px]">{action}</Link>
    </div>);
}
