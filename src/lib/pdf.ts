/** Minimal dependency-free PDF writer (Helvetica, Latin-1). Non-Latin scripts (Arabic) are not rendered: they fall back to "?". */
export type PLine = { x: number; y: number; text: string; size?: number; bold?: boolean; align?: "l" | "r" };
// typographic punctuation common in French has no glyph in our Latin-1 subset: use the plain equivalent instead of "?"
const PLAIN: Record<string, string> = { "\u2019": "'", "\u2018": "'", "\u201c": '"', "\u201d": '"', "\u2013": "-", "\u2014": "-", "\u2026": "...", "\u0153": "oe", "\u0152": "OE" };
const clean = (t: string) => t.replace(/[\u2013\u2014\u2018\u2019\u201c\u201d\u2026\u0152\u0153]/g, (c) => PLAIN[c]).replace(/[  ]/g, " ").replace(/[^\x20-\x7e¡-ÿ]/g, "?");
const esc = (t: string) => clean(t).replace(/([()\\])/g, "\\$1");
const width = (t: string, size: number, bold?: boolean) => [...clean(t)].reduce((w, c) => w + (/\d/.test(c) ? 0.556 : c === " " || c === "," || c === "." ? 0.278 : bold ? 0.6 : 0.55), 0) * size;
export function buildPdf(pages: PLine[][]): Buffer {
  const objs: Buffer[] = []; const add = (s: string | Buffer) => { objs.push(Buffer.isBuffer(s) ? s : Buffer.from(s, "latin1")); return objs.length; };
  add("<< /Type /Catalog /Pages 2 0 R >>"); add(""); // 1 catalog, 2 pages (filled below)
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"); add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const kids: number[] = [];
  for (const lines of pages) {
    const body = lines.map((l) => { const size = l.size ?? 10; const x = l.align === "r" ? l.x - width(l.text, size, l.bold) : l.x; return `BT /${l.bold ? "F2" : "F1"} ${size} Tf ${x.toFixed(1)} ${l.y.toFixed(1)} Td (${esc(l.text)}) Tj ET`; }).join("\n");
    const c = add(`<< /Length ${Buffer.byteLength(body, "latin1")} >>\nstream\n${body}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${c} 0 R >>`));
  }
  objs[1] = Buffer.from(`<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`, "latin1");
  let out = Buffer.from("%PDF-1.4\n", "latin1"); const off: number[] = [];
  objs.forEach((o, i) => { off.push(out.length); out = Buffer.concat([out, Buffer.from(`${i + 1} 0 obj\n`, "latin1"), o, Buffer.from("\nendobj\n", "latin1")]); });
  const xref = out.length; let t = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`; for (const o of off) t += `${String(o).padStart(10, "0")} 00000 n \n`;
  return Buffer.concat([out, Buffer.from(`${t}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`, "latin1")]);
}
export const pdfMoney = (minor: number | string, cur = "DZD") => { const n = Number(minor) / 100; const [i, d] = n.toFixed(2).split("."); return `${i.replace(/\B(?=(\d{3})+(?!\d))/g, " ")},${d} ${cur}`; };
