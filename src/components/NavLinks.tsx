"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ICONS } from "@/components/navmeta";

const closeDrawer = () => { const c = document.getElementById("nav-toggle") as HTMLInputElement | null; if (c) c.checked = false; };
// items: [href, translated label]. Longest matching prefix wins so /dashboard isn't active on /dashboard/payments.
export default function NavLinks({ items }: { items: [string, string][] }) {
  const path = usePathname();
  const best = items.filter(([h]) => path === h || path.startsWith(h + "/")).sort((a, b) => b[0].length - a[0].length)[0]?.[0];
  return <>{items.map(([href, label]) => {
    const on = href === best;
    return (
      <Link key={href} href={href} onClick={closeDrawer} aria-current={on ? "page" : undefined}
        className={`nav-item${on ? " nav-on" : ""} flex items-center gap-space-sm px-space-sm py-space-xs rounded-xl transition-colors ${on ? "bg-surface-container-high text-primary font-semibold shadow-inner" : "text-on-surface-variant hover:bg-surface-container hover:text-on-surface"}`}>
        <span className="material-symbols-outlined text-[20px]">{ICONS[href] ?? "circle"}</span>
        <span className="font-label-md text-label-md">{label}</span>
      </Link>);
  })}</>;
}
