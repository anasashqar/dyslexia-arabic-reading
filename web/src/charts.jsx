import { CODE } from "./ui.jsx";

// Inline-SVG charts (no library). RTL: the oldest session is on the right, the scale on the right edge.
const W = 640, H = 210, PL = 14, PR = 40, PT = 14, PB = 30;
const dayLabel = (ts) => new Date(ts * 1000).toLocaleDateString("ar", { day: "numeric", month: "numeric" });

// series: [{ key, label, dash, color, points: [{ ts, value, auto, tip }] }], values are percentages 0..100
export function LineChart({ series, label }) {
  const all = series.flatMap((s) => s.points);
  if (all.length === 0) return <div class="muted" style="min-height:120px;display:flex;align-items:center">لا بيانات بعد</div>;
  const t0 = Math.min(...all.map((p) => p.ts)), t1 = Math.max(...all.map((p) => p.ts));
  const X = (ts) => (t1 === t0 ? (W - PR + PL) / 2 : W - PR - ((ts - t0) / (t1 - t0)) * (W - PR - PL));
  const Y = (v) => PT + (1 - v / 100) * (H - PT - PB);
  const ticks = [];  // date labels, never closer than 60 units (newest first so the latest date always shows)
  [...new Set(all.map((p) => p.ts))].sort((a, b) => b - a).forEach((ts) => { if (ticks.every((t) => Math.abs(X(t) - X(ts)) >= 60)) ticks.push(ts); });
  return (
    <svg class="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      {[0, 50, 100].map((v) => (
        <g key={v}>
          <line x1={PL} x2={W - PR} y1={Y(v)} y2={Y(v)} stroke="var(--line)" stroke-width="1" />
          <text x={W - PR + 8} y={Y(v) + 4} font-size="12" fill="var(--muted)">{v}٪</text>
        </g>
      ))}
      {ticks.map((ts) => (
        <text key={ts} x={X(ts)} y={H - 8} font-size="12" text-anchor="middle" fill="var(--muted)">{dayLabel(ts)}</text>
      ))}
      {series.map((s) => (
        <g key={s.key}>
          {s.points.length > 1 && (
            <polyline fill="none" stroke={s.color} stroke-width="3" stroke-linejoin="round" stroke-dasharray={s.dash || undefined}
              points={s.points.map((p) => `${X(p.ts)},${Y(p.value)}`).join(" ")} />
          )}
          {s.points.map((p) => (
            <circle key={p.ts + s.key} cx={X(p.ts)} cy={Y(p.value)} r="5.5" stroke={s.color} stroke-width="3" fill={p.auto ? "var(--paper)" : s.color}>
              <title>{`${s.label}: ${p.value}٪ · ${dayLabel(p.ts)}${p.auto ? " · آلي" : ""}`}</title>
            </circle>
          ))}
        </g>
      ))}
    </svg>
  );
}

export const Legend = ({ items, hollow }) => (
  <div class="row" style="gap:14px">
    {items.map((s) => (
      <span class="row" style="gap:6px" key={s.key}>
        <svg width="30" height="10" aria-hidden="true"><line x1="2" x2="28" y1="5" y2="5" stroke={s.color} stroke-width="3" stroke-dasharray={s.dash || undefined} stroke-linecap="round" /></svg>
        <span style="font-size:.9rem">{s.label}</span>
      </span>
    ))}
    {hollow && <span class="row" style="gap:6px"><svg width="14" height="14" aria-hidden="true"><circle cx="7" cy="7" r="5" fill="var(--paper)" stroke="var(--muted)" stroke-width="3" /></svg><span style="font-size:.9rem">{hollow}</span></span>}
  </div>
);

// Horizontal bars: error patterns (8 codes). A bar that includes unreviewed (automatic) flags is marked «آلي».
export function Bars({ rows }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <div class="bars">
      {rows.map((r) => (
        <div class="bar-row" key={r.code}>
          <span class="bar-l">{CODE[r.code] || r.code}</span>
          <div class="bar-t"><i style={`width:${Math.max(4, Math.round((r.count / max) * 100))}%`} /></div>
          <b class="bar-n">{r.count}</b>
          {r.auto_count > 0 ? <span class="tag a" title={`منها ${r.auto_count} بلا مراجعة`}>آلي</span> : <span class="bar-gap" />}
        </div>
      ))}
    </div>
  );
}
