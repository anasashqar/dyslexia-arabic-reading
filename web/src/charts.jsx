import { SKILL } from "./ui.jsx";

// Inline-SVG charts (no library). RTL: sessions are spaced evenly by sequence (oldest right -> newest left)
// so two sessions on the same day never stack vertically on top of each other.
const W = 640, H = 192, PL = 22, PR = 44, PT = 22, PB = 28;
const dayLabel = (ts) => new Date(ts * 1000).toLocaleDateString("ar-u-nu-latn", { day: "numeric", month: "numeric" });

// series: [{ key, label, dash, color, points: [{ ts, value, auto }] }], values are percentages 0..100
export function LineChart({ series, label }) {
  const tagged = series.flatMap((s) => s.points.map((p, idx) => ({ sk: s.key, idx, ts: p.ts, id: p.id || `${s.key}_${idx}_${p.ts}` })));
  if (tagged.length === 0) return <div class="muted" style="min-height:110px;display:flex;align-items:center">لا بيانات بعد</div>;

  // Build one unified chronological slot list across all series (distinct session slots, oldest -> newest)
  const slots = [];
  const slotOf = new Map();
  const sorted = [...tagged].sort((a, b) => (a.ts - b.ts) || a.sk.localeCompare(b.sk));
  sorted.forEach((it) => {
    const pos = slots.length;
    slots.push(it.ts);
    slotOf.set(`${it.sk}:${it.idx}`, pos);
  });

  const n = slots.length;
  const X = (slotIdx) => (n <= 1 ? (W - PR + PL) / 2 : W - PR - (slotIdx / (n - 1)) * (W - PR - PL));
  const Y = (v) => PT + (1 - Math.max(0, Math.min(100, v)) / 100) * (H - PT - PB);

  const ticks = [];
  slots.forEach((ts, idx) => {
    if (ticks.every((t) => Math.abs(X(t.idx) - X(idx)) >= 56)) ticks.push({ idx, ts });
  });

  return (
    <svg class="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      {[0, 50, 100].map((v) => (
        <g key={v}>
          <line x1={PL} x2={W - PR} y1={Y(v)} y2={Y(v)} stroke="var(--line)" stroke-width="1" />
          <text x={W - PR + 8} y={Y(v) + 4} font-size="11.5" fill="var(--muted)">{v}٪</text>
        </g>
      ))}
      {ticks.map((t) => (
        <text key={t.idx} x={X(t.idx)} y={H - 8} font-size="11.5" text-anchor="middle" fill="var(--muted)">{dayLabel(t.ts)}</text>
      ))}
      {series.map((s) => {
        const pts = s.points.map((p, idx) => ({ ...p, x: X(slotOf.get(`${s.key}:${idx}`) ?? idx), y: Y(p.value) }));
        return (
          <g key={s.key}>
            {pts.length > 1 && (
              <polyline fill="none" stroke={s.color} stroke-width="3" stroke-linejoin="round" stroke-dasharray={s.dash || undefined}
                points={pts.map((p) => `${p.x},${p.y}`).join(" ")} />
            )}
            {pts.map((p, idx) => (
              <g key={`${s.key}_${idx}`}>
                <circle cx={p.x} cy={p.y} r="5.5" stroke={s.color} stroke-width="2.5" fill={s.color}>
                  <title>{`${s.label}: ${p.value}٪ · ${dayLabel(p.ts)}`}</title>
                </circle>
                <text x={p.x} y={Math.max(12, p.y - 9)} font-size="10.5" font-weight="700" text-anchor="middle" fill={s.color}>{p.value}٪</text>
              </g>
            ))}
          </g>
        );
      })}
    </svg>
  );
}

export const Legend = ({ items }) => (
  <div class="row" style="gap:14px">
    {items.map((s) => (
      <span class="row" style="gap:6px" key={s.key}>
        <svg width="28" height="10" aria-hidden="true"><line x1="2" x2="26" y1="5" y2="5" stroke={s.color} stroke-width="3" stroke-dasharray={s.dash || undefined} stroke-linecap="round" /></svg>
        <span style="font-size:.88rem;font-weight:600">{s.label}</span>
      </span>
    ))}
  </div>
);

// Six-skill radar chart from real BKT tracker data (confirmed errors only).
export function SkillRadar({ skills }) {
  if (!skills || skills.length < 3) return null;
  const cx = 160, cy = 116, R = 74;
  const n = skills.length;
  const pt = (i, r) => {
    const a = (-Math.PI / 2) + (i * 2 * Math.PI) / n;
    return [cx + Math.cos(a) * R * r, cy + Math.sin(a) * R * r];
  };
  const ring = (r) => skills.map((_, i) => pt(i, r).join(",")).join(" ");
  const vals = skills.map((k, i) => pt(i, Math.max(0.08, Math.min(1, Number(k.p_known || 0)))).join(",")).join(" ");
  return (
    <svg class="radar" viewBox="0 0 320 232" role="img" aria-label="خريطة المهارات الست">
      {[0.33, 0.66, 1].map((r) => <polygon key={r} points={ring(r)} fill="none" stroke="var(--line)" stroke-width="1.1" />)}
      {skills.map((k, i) => {
        const [x, y] = pt(i, 1);
        return <line key={k.skill_id} x1={cx} y1={cy} x2={x} y2={y} stroke="var(--line)" stroke-width="1" />;
      })}
      <polygon points={vals} fill="rgba(122, 61, 200, 0.16)" stroke="var(--purple)" stroke-width="2.4" stroke-linejoin="round" />
      {skills.map((k, i) => {
        const p = Math.round((k.p_known || 0) * 100);
        const [x, y] = pt(i, Math.max(0.08, Math.min(1, Number(k.p_known || 0))));
        const [lx, ly] = pt(i, 1.27);
        const label = SKILL[k.skill_id] || k.title_ar;
        return (
          <g key={k.skill_id}>
            <circle cx={x} cy={y} r="4.5" fill={k.attempts > 0 ? "var(--green)" : "var(--muted)"} stroke="var(--surface)" stroke-width="1.5">
              <title>{`${label}: ${p}٪`}</title>
            </circle>
            <text x={lx} y={ly} font-size="11" font-weight="600" fill="var(--muted)" text-anchor="middle" dominant-baseline="middle">{label}</text>
          </g>
        );
      })}
    </svg>
  );
}
