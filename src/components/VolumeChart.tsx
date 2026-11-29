"use client";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
export default function VolumeChart({ data }: { data: { day: string; total: number }[] }) {
  const tick = { fill: "var(--chart-tick)", fontSize: 12, fontFamily: "var(--font-jbmono), monospace" };
  return (
    <div className="h-64">
      <ResponsiveContainer>
        <AreaChart data={data}>
          <defs><linearGradient id="vol" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--chart)" stopOpacity={0.45} /><stop offset="100%" stopColor="var(--chart)" stopOpacity={0} /></linearGradient></defs>
          <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
          <XAxis dataKey="day" tick={tick} axisLine={false} tickLine={false} />
          <YAxis tick={tick} axisLine={false} tickLine={false} />
          <Tooltip formatter={(v) => `${Number(v).toLocaleString("fr-FR")} DZD`} contentStyle={{ background: "var(--surface)", border: "1px solid var(--border-active)", borderRadius: 8, color: "var(--fg)" }} />
          <Area type="monotone" dataKey="total" stroke="var(--chart)" strokeWidth={2} fill="url(#vol)" />
        </AreaChart>
      </ResponsiveContainer>
    </div>);
}
