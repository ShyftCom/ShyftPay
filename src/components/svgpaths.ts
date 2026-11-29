// Tiny SVG path helpers for the reference-style dashboards (viewBox coordinates, no client JS).
export type Pt = [number, number];
export function smooth(pts: Pt[]): string {
  if (!pts.length) return "";
  const lo = Math.min(...pts.map((p) => p[1])), hi = Math.max(...pts.map((p) => p[1])); const cl = (y: number) => Math.min(hi, Math.max(lo, y));
  if (pts.length === 1) return `M0,${pts[0][1]} L760,${pts[0][1]}`;
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    d += ` C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(1)},${cl(p1[1] + (p2[1] - p0[1]) / 6).toFixed(1)} ${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(1)},${cl(p2[1] - (p3[1] - p1[1]) / 6).toFixed(1)} ${p2[0]},${p2[1]}`;
  }
  return d;
}
export function scale(vals: number[], w: number, top: number, bottom: number, max: number): Pt[] {
  const n = vals.length;
  return vals.map((v, i) => [n === 1 ? 0 : +(i * w / (n - 1)).toFixed(1), +(bottom - (max ? (v / max) * (bottom - top) : 0)).toFixed(1)] as Pt);
}
export const area = (line: string, w: number, bottom: number) => (line ? `${line} L${w},${bottom} L0,${bottom} Z` : "");

// fr/ar currency strings use narrow no-break spaces that some display fonts lack; plain spaces render everywhere (pair with whitespace-nowrap).
export const sp = (s: string) => s.replace(/[\u202f\u00a0]/g, " ");
