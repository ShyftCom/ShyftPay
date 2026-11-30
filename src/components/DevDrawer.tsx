"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

type Data = {
  keys: { name: string; kind: string; prefix: string; last_used_at: string | null; expires_at: string | null; revoked_at: string | null }[];
  endpoints: { url: string; enabled: boolean }[];
  deliveries: { type: string; status: string; response_code: number | null; created_at: string }[];
  requests: { method: string; path: string; status: number; created_at: string }[];
};
export type DevLabels = Record<"bar" | "overview" | "keys" | "webhooks" | "logs" | "full" | "docs" | "loading" | "error" | "none" | "active" | "revoked" | "expired" | "never" | "lastUsed" | "enabled" | "disabled" | "close" | "open" | "retry", string>;
const TABS = ["overview", "keys", "webhooks", "logs"] as const;
type Tab = (typeof TABS)[number];

/** Stripe-style bottom "Developers" bar that expands into a drawer (overview / API keys / webhooks / logs). Data loads on first open. */
export default function DevDrawer({ L, lang }: { L: DevLabels; lang: string }) {
  const [open, setOpen] = useState(false); const [tab, setTab] = useState<Tab>("overview");
  const [data, setData] = useState<Data | null>(null); const [err, setErr] = useState(false); const [busy, setBusy] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const load = useCallback(async () => {
    setBusy(true); setErr(false);
    try { const r = await fetch("/dashboard/developers/drawer", { cache: "no-store" }); if (!r.ok) throw new Error(String(r.status)); setData(await r.json()); } catch { setErr(true); } finally { setBusy(false); }
  }, []);
  useEffect(() => { if (open && !data && !busy && !err) void load(); }, [open, data, busy, err, load]);
  useEffect(() => { if (!open) return; const h = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); btn.current?.focus(); } }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [open]);
  const df = (s: string | null) => (s ? new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" }).format(new Date(s)) : L.never);
  const tone = (n: number | string) => (typeof n === "number" ? (n >= 400 ? "text-error" : "text-tertiary") : n === "succeeded" ? "text-tertiary" : n === "dead" ? "text-error" : "text-on-surface-variant");
  const keyState = (k: Data["keys"][number]) => (k.revoked_at ? L.revoked : k.expires_at && new Date(k.expires_at) < new Date() ? L.expired : L.active);
  const activeKeys = data?.keys.filter((k) => keyState(k) === L.active).length ?? 0;
  const body = () => {
    if (err) return <div className="flex items-center gap-3 p-4 text-sm"><span className="text-error">{L.error}</span><button className="btn-ghost" onClick={() => void load()}>{L.retry}</button></div>;
    if (!data) return <p className="p-4 text-sm text-on-surface-variant">{L.loading}</p>;
    if (tab === "overview") return (
      <div className="grid gap-4 p-4 sm:grid-cols-3">
        <div><div className="text-sm text-on-surface-variant">{L.keys}</div><div className="text-[20px] leading-7">{activeKeys}</div></div>
        <div><div className="text-sm text-on-surface-variant">{L.webhooks}</div><div className="text-[20px] leading-7">{data.endpoints.filter((e) => e.enabled).length}<span className="text-sm text-on-surface-variant"> / {data.endpoints.length}</span></div></div>
        <div><div className="text-sm text-on-surface-variant">{L.logs}</div><div className="text-[20px] leading-7">{data.requests[0] ? <span className={tone(data.requests[0].status)}>{data.requests[0].method} {data.requests[0].status}</span> : L.none}</div></div>
        <div className="sm:col-span-3 flex flex-wrap gap-4 text-sm"><Link className="auth-link" href="/dashboard/developers">{L.full}</Link><a className="auth-link" href="/developers" target="_blank" rel="noreferrer">{L.docs}</a></div>
      </div>);
    const table = (rows: React.ReactNode[][], empty: boolean) => (
      <div className="overflow-x-auto">{empty ? <p className="p-4 text-sm text-on-surface-variant">{L.none}</p> : <table className="w-full text-sm"><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="whitespace-nowrap">{c}</td>)}</tr>)}</tbody></table>}</div>);
    if (tab === "keys") return table(data.keys.map((k) => [k.name, <span key="p" className="font-mono text-xs">{k.prefix}••••</span>, <span key="s" className={keyState(k) === L.active ? "text-tertiary" : "text-on-surface-variant"}>{keyState(k)}</span>, `${L.lastUsed}: ${df(k.last_used_at)}`]), !data.keys.length);
    if (tab === "webhooks") return table([...data.endpoints.map((e) => [<span key="u" className="font-mono text-xs">{e.url}</span>, e.enabled ? L.enabled : L.disabled, ""]), ...data.deliveries.map((d) => [d.type, <span key="s" className={tone(d.status)}>{d.status}{d.response_code ? ` · ${d.response_code}` : ""}</span>, df(d.created_at)])], !data.endpoints.length && !data.deliveries.length);
    return table(data.requests.map((r) => [r.method, <span key="p" className="font-mono text-xs">{r.path}</span>, <span key="s" className={tone(r.status)}>{r.status}</span>, df(r.created_at)]), !data.requests.length);
  };
  return (
    <div className="fixed bottom-0 start-0 end-0 z-30 border-t border-outline-variant bg-surface lg:start-60" role="region" aria-label={L.bar}>
      {open && (
        <div className="max-h-[42vh] overflow-y-auto border-b border-outline-variant">
          <div className="sticky top-0 z-10 flex items-center gap-5 border-b border-outline-variant bg-surface px-4 pt-2" role="tablist">
            {TABS.map((k) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`-mb-px border-b-2 px-1 pb-2 text-sm font-semibold ${tab === k ? "border-primary text-on-surface" : "border-transparent text-on-surface-variant hover:text-on-surface"}`}>{L[k]}</button>)}
          </div>
          {body()}
        </div>)}
      <button ref={btn} type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex h-12 w-full items-center gap-2 px-4 text-start text-sm text-on-surface hover:bg-surface-container-low">
        <span className="material-symbols-outlined text-[20px]">terminal</span><span className="font-medium">{L.bar}</span>
        <span className="material-symbols-outlined ms-auto text-[20px] text-on-surface-variant">{open ? "keyboard_arrow_down" : "keyboard_arrow_up"}</span><span className="sr-only">{open ? L.close : L.open}</span>
      </button>
    </div>);
}
