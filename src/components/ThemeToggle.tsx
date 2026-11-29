"use client";
import { useEffect, useState } from "react";

type Mode = "light" | "dark" | "system";
const ORDER: Mode[] = ["light", "dark", "system"];
const ICON: Record<Mode, string> = { light: "light_mode", dark: "dark_mode", system: "contrast" };
const apply = (m: Mode) => {
  const eff = m === "system" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : m;
  document.documentElement.dataset.theme = eff;
};
export default function ThemeToggle() {
  const [mode, setMode] = useState<Mode | null>(null);
  useEffect(() => {
    let m: Mode = "system";
    try { const v = localStorage.getItem("shyftpay-theme"); if (v === "light" || v === "dark") m = v; } catch {}
    setMode(m);
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const on = () => { try { const v = localStorage.getItem("shyftpay-theme"); if (v !== "light" && v !== "dark") apply("system"); } catch {} };
    mq.addEventListener("change", on); return () => mq.removeEventListener("change", on);
  }, []);
  const next = () => {
    const n = ORDER[(ORDER.indexOf(mode ?? "system") + 1) % 3];
    try { n === "system" ? localStorage.removeItem("shyftpay-theme") : localStorage.setItem("shyftpay-theme", n); } catch {}
    apply(n); setMode(n);
  };
  const label = `Theme: ${mode ?? "system"}`;
  return (
    <button type="button" onClick={next} aria-label={label} title={label}
      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface transition-colors cursor-pointer">
      <span className="material-symbols-outlined text-[20px]">{ICON[mode ?? "system"]}</span>
    </button>);
}
