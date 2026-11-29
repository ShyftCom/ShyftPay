"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

// items: [href, translated label]. Longest matching prefix wins so /dashboard isn't active on /dashboard/payments.
export default function NavLinks({ items, tone }: { items: [string, string][]; tone?: "top" }) {
  const path = usePathname();
  const best = items.filter(([h]) => path === h || path.startsWith(h + "/")).sort((a, b) => b[0].length - a[0].length)[0]?.[0];
  return <>{items.map(([href, label]) => <Link key={href} href={href} className={tone === "top" ? "nav-link nav-top" : "nav-link"} aria-current={href === best ? "page" : undefined}>{label}</Link>)}</>;
}
