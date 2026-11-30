"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const closeDrawer = () => { const c = document.getElementById("nav-toggle") as HTMLInputElement | null; if (c) c.checked = false; };
const KEY = "shortcuts:v1";
/** Stripe-style "Shortcuts": the pages you opened most recently (browser-local), shown with a clock icon above the main menu. */
export default function Shortcuts({ items, label, scope }: { items: [string, string][]; label: string; scope: string }) {
  const path = usePathname(); const [recent, setRecent] = useState<string[]>([]); const sig = items.map((i) => i[0]).join("|");
  useEffect(() => {
    const best = items.filter(([h]) => path === h || path.startsWith(h + "/")).sort((a, b) => b[0].length - a[0].length)[0]?.[0];
    try {
      const all = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, string[]>;
      const list = (all[scope] ?? []).filter((h) => items.some(([i]) => i === h));
      const next = best ? [best, ...list.filter((h) => h !== best)].slice(0, 8) : list;
      all[scope] = next; localStorage.setItem(KEY, JSON.stringify(all));
      setRecent(next.filter((h) => h !== best).slice(0, 3));
    } catch { setRecent([]); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, sig, scope]);
  const shown = recent.map((h) => items.find(([i]) => i === h)).filter((x): x is [string, string] => !!x);
  if (!shown.length) return null;
  return (
    <div className="space-y-space-xs">
      <div className="px-space-sm py-space-xs"><span className="nav-group font-label-sm text-label-sm text-outline uppercase tracking-wider font-semibold">{label}</span></div>
      {shown.map(([href, text]) => (
        <Link key={href} href={href} onClick={closeDrawer} className="nav-item flex items-center gap-space-sm px-space-sm py-space-xs rounded-xl text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface">
          <span className="material-symbols-outlined text-[20px]">schedule</span><span className="font-label-md text-label-md">{text}</span>
        </Link>))}
    </div>);
}
