/** Cumulative volume over the day: solid = today (up to now), dashed = yesterday. Pure SVG, server-rendered. */
export default function TodayChart({ today, yesterday, nowHour, startLabel, endLabel }: { today: number[]; yesterday: number[]; nowHour: number; startLabel: string; endLabel: string }) {
  const W = 740, H = 170, padT = 8, padB = 4, max = Math.max(1, ...today.slice(0, nowHour + 1), ...yesterday);
  const x = (h: number) => (h / 23) * W, y = (v: number) => padT + (H - padT - padB) * (1 - v / max);
  const line = (a: number[], to: number) => a.slice(0, to + 1).map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-[170px] w-full" role="img" aria-label="Volume today vs yesterday" preserveAspectRatio="none">
        <line x1="0" x2={W} y1={H - padB} y2={H - padB} stroke="var(--k-outline-variant)" strokeWidth="1" />
        <path d={line(yesterday, 23)} fill="none" stroke="var(--k-outline)" strokeWidth="1.5" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
        <path d={line(today, nowHour)} fill="none" stroke="var(--k-primary)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="mt-1 flex justify-between text-xs text-on-surface-variant"><span>{startLabel}</span><span>{endLabel}</span></figcaption>
    </figure>);
}
