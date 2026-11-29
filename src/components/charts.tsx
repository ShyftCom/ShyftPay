"use client";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
const BRAND = "var(--color-brand-500, #7c3aed)", MUTED = "var(--color-zinc-400, #a1a1aa)";
const PALETTE = ["#7c3aed", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#64748b", "#ec4899", "#14b8a6"];
const fmt = (v: number) => `${v.toLocaleString("fr-FR", { maximumFractionDigits: 0 })} DZD`;
export function TimeSeries({ data, compare }: { data: { bucket: string; gross: number; prevGross: number | null }[]; compare?: boolean }) {
  const rows = data.map((d) => ({ ...d, v: d.gross / 100, p: d.prevGross === null ? null : d.prevGross / 100 }));
  return <div className="h-64 w-full"><ResponsiveContainer><AreaChart data={rows} margin={{ left: 8, right: 8, top: 8 }}><CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} /><XAxis dataKey="bucket" fontSize={11} tickFormatter={(s: string) => s.slice(5)} /><YAxis fontSize={11} tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} width={44} /><Tooltip formatter={(v) => fmt(Number(v))} labelFormatter={(l) => String(l)} />
    {compare && <Area type="monotone" dataKey="p" name="Période de comparaison" stroke={MUTED} strokeDasharray="4 3" fill="none" connectNulls />}<Area type="monotone" dataKey="v" name="Volume brut" stroke={BRAND} fill={BRAND} fillOpacity={0.15} />{compare && <Legend />}</AreaChart></ResponsiveContainer></div>;
}
export function Bars({ data, money = true }: { data: { name: string; value: number }[]; money?: boolean }) {
  const rows = data.slice(0, 10).map((d) => ({ name: d.name.length > 22 ? d.name.slice(0, 21) + "…" : d.name, v: money ? d.value / 100 : d.value }));
  return <div style={{ height: Math.max(120, rows.length * 34 + 30) }} className="w-full"><ResponsiveContainer><BarChart data={rows} layout="vertical" margin={{ left: 8, right: 16 }}><CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} horizontal={false} /><XAxis type="number" fontSize={11} hide /><YAxis type="category" dataKey="name" fontSize={11} width={120} /><Tooltip formatter={(v) => (money ? fmt(Number(v)) : String(v))} /><Bar dataKey="v" fill={BRAND} radius={[0, 4, 4, 0]} /></BarChart></ResponsiveContainer></div>;
}
export function Donut({ data }: { data: { name: string; value: number }[] }) {
  if (!data.length) return <p className="text-sm text-zinc-500">Aucune donnée.</p>;
  return <div className="h-56 w-full"><ResponsiveContainer><PieChart><Pie data={data} dataKey="value" nameKey="name" innerRadius={48} outerRadius={80} paddingAngle={2}>{data.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}</Pie><Tooltip /><Legend verticalAlign="bottom" height={36} iconSize={10} /></PieChart></ResponsiveContainer></div>;
}
