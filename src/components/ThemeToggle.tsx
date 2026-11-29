"use client";
import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

export default function ThemeToggle({ dark }: { dark?: boolean }) {
  const [theme, setTheme] = useState<"light" | "dark" | null>(null);
  useEffect(() => { setTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light"); }, []);
  const flip = () => {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("shyftpay-theme", next); } catch {}
    setTheme(next);
  };
  const label = theme === "dark" ? "Light mode" : "Dark mode";
  return (
    <button type="button" onClick={flip} aria-label={label} title={label}
      className={`inline-flex h-8 w-8 items-center justify-center rounded border ${dark ? "border-white/20 text-white/80 hover:bg-white/10" : "border-zinc-300 text-zinc-700 hover:bg-zinc-50"}`}>
      {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
    </button>);
}
