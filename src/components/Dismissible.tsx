"use client";
import { useEffect, useState, type ReactNode } from "react";

/** A panel the user can close; the choice is remembered per browser (localStorage, best-effort). */
export default function Dismissible({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => { try { if (localStorage.getItem(`dismissed:${id}`) === "1") setHidden(true); } catch { /* storage unavailable */ } }, [id]);
  if (hidden) return null;
  return (
    <div className="relative">
      <button type="button" aria-label={label} title={label} onClick={() => { setHidden(true); try { localStorage.setItem(`dismissed:${id}`, "1"); } catch { /* ignore */ } }}
        className="absolute end-3 top-3 flex h-6 w-6 items-center justify-center rounded text-on-surface-variant hover:bg-surface-container-high"><span className="material-symbols-outlined text-[18px]">close</span></button>
      {children}
    </div>);
}
