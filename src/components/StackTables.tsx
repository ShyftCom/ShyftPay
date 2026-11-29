"use client";
import { useEffect } from "react";

// Labels every <td> with its column header so CSS can reflow tables into card lists on phones.
// Opt out per table with data-no-stack.
export default function StackTables() {
  useEffect(() => {
    const main = document.querySelector("main"); if (!main) return;
    let raf = 0;
    const run = () => {
      main.querySelectorAll<HTMLTableElement>("table:not([data-no-stack])").forEach((tb) => {
        const heads = [...tb.querySelectorAll("thead th")].map((th) => th.textContent?.trim() ?? "");
        if (!heads.length) return;
        tb.dataset.stack = "";
        tb.querySelectorAll("tbody tr").forEach((tr) => [...tr.children].forEach((td, i) => { const l = heads[i] ?? ""; if ((td as HTMLElement).dataset.label !== l) (td as HTMLElement).dataset.label = l; }));
      });
    };
    const mo = new MutationObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(run); });
    mo.observe(main, { childList: true, subtree: true });
    run(); return () => { mo.disconnect(); cancelAnimationFrame(raf); };
  }, []);
  return null;
}
