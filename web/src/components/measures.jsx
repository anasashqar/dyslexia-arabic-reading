import { num } from "./ui.jsx";

// The three measures as a plain table: letters (x/20), reading accuracy (%), speed (words/min).
// Used by the profile (latest vs previous) and the report (first vs latest). Values with no teacher review yet carry «*».
const r1 = (x) => Math.round(x * 10) / 10;
const delta = (d, unit = "") => (d === 0 ? "0" : `${d > 0 ? "+" : "−"}${num(r1(Math.abs(d)))}${unit}`);

const MEASURES = [
  { id: "letters", label: "الحروف", pts: (pr) => pr.letters, show: (p) => `${num(p.correct)}/${num(p.read)}`,
    change: (a, b) => (a.read === b.read ? delta(b.correct - a.correct) : delta(b.value - a.value, "٪")) },
  { id: "reading", label: "دقة القراءة", pts: (pr) => pr.reading, show: (p) => `${num(p.value)}٪`, change: (a, b) => delta(b.value - a.value, "٪") },
  { id: "speed", label: "السرعة", pts: (pr) => pr.speed, show: (p) => `${num(r1(p.value))} ك/د`, change: (a, b) => delta(b.value - a.value) },
];

const cell = (m, p) => (p ? `${m.show(p)}${p.auto ? " *" : ""}` : "—");

export function measureRows(pr, mode = "prev") {
  return MEASURES.map((m) => {
    const a = m.pts(pr);
    const last = a.length ? a[a.length - 1] : null;
    const from = a.length > 1 ? (mode === "first" ? a[0] : a[a.length - 2]) : null;
    return {
      id: m.id,
      label: m.label,
      last: cell(m, last),
      lastClean: last ? m.show(last) : "—",
      lastAuto: Boolean(last && last.auto),
      from: cell(m, from),
      change: last && from ? m.change(from, last) : "—",
      ts: last ? last.ts : null,
      fromTs: from ? from.ts : null,
    };
  });
}

export function MeasureTable({ pr }) {
  const rows = measureRows(pr);
  const hasChange = rows.some((r) => r.change !== "—");
  return (
    <table class="tbl" data-sec="measures">
      <thead><tr><th>المقياس</th><th>آخر قياس</th>{hasChange && <th>التغيّر</th>}</tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} data-m={r.id}>
            <td><b>{r.label}</b></td>
            <td data-c="last">
              <span>{r.lastClean}</span>
              {r.lastAuto && <span class="tag m" style="margin-inline-start:6px" title="بانتظار مراجعتك">آلي</span>}
            </td>
            {hasChange && <td><bdi dir="ltr">{r.change}</bdi></td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
