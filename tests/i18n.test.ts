import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { T } from "@/lib/i18n";
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.(tsx?|ts)$/.test(p) ? [p] : []; });
describe("i18n", () => {
  it("every entry has fr/en/ar non-empty", () => { for (const [k, v] of Object.entries(T)) { expect(v.length, k).toBe(3); v.forEach((s, i) => expect(s.trim().length, `${k}[${i}]`).toBeGreaterThan(0)); } });
  it("every t(\"key\") used in source exists", () => {
    const missing: string[] = [];
    for (const f of walk("src/app").concat(walk("src/components"))) for (const m of readFileSync(f, "utf8").matchAll(/\bt\("([\w.]+)"/g)) if (!T[m[1]]) missing.push(`${f}:${m[1]}`);
    expect(missing).toEqual([]);
  });
  it("Arabic entries contain Arabic script", () => { for (const [k, v] of Object.entries(T)) if (!/^[\w.]+$/.test(v[2]) && !["l.title", "nav.flags", "c.email"].includes(k)) expect(/[؀-ۿ]/.test(v[2]), k).toBe(true); });
});
