"use client";
import { useEffect, useLayoutEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
type Mode = "light" | "dark";
const KEY = "shyftpay-pay-theme"; // separate from the dashboard's key, so a link's theme isn't hidden by the merchant's own console choice
const read = (k: string): Mode | null => { try { const v = localStorage.getItem(k); return v === "light" || v === "dark" ? v : null; } catch { return null; } };
const app = (): Mode => read("shyftpay-theme") ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;
export default function PayThemeSwitch({ initial, light, dark }: { initial: Mode | null; light: string; dark: string }) {
  const [mode, setMode] = useState<Mode | null>(null);
  useIso(() => {
    const m = read(KEY) ?? initial ?? app(); document.documentElement.dataset.theme = m; setMode(m);
    return () => { document.documentElement.dataset.theme = app(); }; // leaving checkout restores the app theme
  }, [initial]);
  const choose = (m: Mode) => { try { localStorage.setItem(KEY, m); } catch {} document.documentElement.dataset.theme = m; setMode(m); };
  return (
    <span className="inline-flex rounded-full border p-0.5">{([["light", light, Sun], ["dark", dark, Moon]] as const).map(([m, label, Icon]) => (
      <button key={m} type="button" onClick={() => choose(m)} aria-label={label} title={label} aria-pressed={mode === m}
        className={`inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full ${mode === m ? "bg-brand-100 text-brand-700" : "text-zinc-500"}`}><Icon size={14} /></button>))}</span>);
}
