"use client";
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

export default function SearchBox({ placeholder, action = "/search" }: { placeholder: string; action?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const router = useRouter();
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); ref.current?.focus(); } };
    window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h);
  }, []);
  return (
    <form role="search" className="relative hidden items-center min-w-0 shrink md:flex md:min-w-[11rem]" onSubmit={(e) => { e.preventDefault(); const q = ref.current?.value.trim() ?? ""; if (q.length >= 2) router.push(`${action}?q=${encodeURIComponent(q)}`); }}>
      <span className="material-symbols-outlined absolute left-3 text-outline text-[18px] pointer-events-none">search</span>
      <input ref={ref} type="search" name="q" aria-label={placeholder} placeholder={placeholder} autoComplete="off" maxLength={80}
        className="app-search w-96 min-w-[11rem] max-w-full h-9 pl-9 pr-12 rounded-lg bg-surface-container-lowest font-body-sm text-body-sm text-on-surface placeholder:text-outline focus:outline-none focus:ring-1 focus:ring-primary shadow-inner" />
      <kbd className="absolute right-2 px-1.5 py-0.5 rounded bg-surface-container-high text-outline font-metric-table text-[10px] pointer-events-none">⌘K</kbd>
    </form>);
}
