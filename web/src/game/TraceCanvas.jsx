// Guided Constrained-Rail Arabic Letter Drawing Stage («رسم الحرف»).
// Pedagogical principle (Errorless Guided Motor Learning / VAKT):
// - Displays a clear starting anchor dot at the glyph's natural top-right entry point.
// - Constrains ink strictly inside the letter corridor: drifting outside pauses ink instead
//   of allowing messy off-track scribbles that reinforce wrong motor trajectories.
// - Measures true pixel-cell coverage (CELL=6, tight ±5px brush, >=85% coverage) so partial
//   half-letter strokes never falsely trigger completion.
import { useEffect, useRef, useState } from "preact/hooks";
import { playSfx, speakWord } from "./sfx.js";

const SIZE = 220;
const CELL = 6;
const CORRIDOR_R = 13;
const BRUSH_COVER_R = 5;
const COMPLETE_COV = 0.85;

function buildGlyphMask(letter) {
  const off = document.createElement("canvas");
  off.width = SIZE;
  off.height = SIZE;
  const ctx = off.getContext("2d");
  if (!ctx) return null;

  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.fillStyle = "#000";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = "600 136px 'IBM Plex Sans Arabic', 'Noto Sans Arabic', sans-serif";
  ctx.fillText(letter, 110, 144);
  const raw = ctx.getImageData(0, 0, SIZE, SIZE).data;

  // 1) Collect fine 6x6 target cells that contain actual glyph pixels + find top-right start anchor
  const targetCells = new Set();
  let minY = SIZE;
  let maxX = 0;
  const pts = [];
  for (let y = 0; y < SIZE; y += 2) {
    for (let x = 0; x < SIZE; x += 2) {
      if (raw[(y * SIZE + x) * 4 + 3] > 50) {
        targetCells.add(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`);
        pts.push([x, y]);
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
      }
    }
  }

  // Arabic stroke start anchor: highest-rightmost pixel cluster (top of ا/ل, right entry of ب/س/ع)
  let startAnchor = { x: 110, y: 70 };
  if (pts.length) {
    let best = pts[0];
    let bestScore = -1e9;
    for (let i = 0; i < pts.length; i++) {
      const [x, y] = pts[i];
      // Prefer top (low y) and right (high x) for natural Arabic writing direction
      const score = x * 0.85 - y * 1.15;
      if (score > bestScore) {
        bestScore = score;
        best = [x, y];
      }
    }
    startAnchor = { x: best[0], y: best[1] };
  }

  // 2) Build constrained corridor mask around the glyph stroke
  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.strokeStyle = "#000";
  ctx.fillStyle = "#000";
  ctx.lineWidth = CORRIDOR_R * 2;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeText(letter, 110, 144);
  ctx.fillText(letter, 110, 144);
  const corrData = ctx.getImageData(0, 0, SIZE, SIZE).data;
  const corridor = new Uint8Array(SIZE * SIZE);
  for (let idx = 0; idx < SIZE * SIZE; idx++) {
    corridor[idx] = corrData[idx * 4 + 3] > 24 ? 1 : 0;
  }

  return { targetCells, corridor, startAnchor };
}

export function TraceCanvas({ letter, label = "", standalone = false, onComplete, onClose }) {
  const canvasRef = useRef(null);
  const maskRef = useRef(null);
  const drawingRef = useRef(false);
  const lastOnPtRef = useRef(null);
  const coveredRef = useRef(new Set());
  const doneRef = useRef(false);

  const [traced, setTraced] = useState(false);
  const [offTrack, setOffTrack] = useState(false);
  const [progress, setProgress] = useState(0);
  const [anchor, setAnchor] = useState({ x: 110, y: 70 });

  const clearPad = () => {
    const c = canvasRef.current;
    if (c) {
      const ctx = c.getContext("2d");
      ctx.clearRect(0, 0, c.width, c.height);
    }
    drawingRef.current = false;
    lastOnPtRef.current = null;
    coveredRef.current = new Set();
    doneRef.current = false;
    setTraced(false);
    setOffTrack(false);
    setProgress(0);
  };

  useEffect(() => {
    clearPad();
    let live = true;
    const initMask = () => {
      if (!live || !letter) return;
      const m = buildGlyphMask(letter);
      maskRef.current = m;
      if (m && m.startAnchor) setAnchor(m.startAnchor);
    };
    initMask();
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(initMask);
    }
    return () => { live = false; };
  }, [letter]);

  const pointFromEvent = (e) => {
    const c = canvasRef.current;
    const rect = c.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * c.width) / rect.width,
      y: ((e.clientY - rect.top) * c.height) / rect.height,
    };
  };

  const isInsideCorridor = (x, y) => {
    const mask = maskRef.current;
    if (!mask) return true;
    const ix = Math.max(0, Math.min(SIZE - 1, Math.round(x)));
    const iy = Math.max(0, Math.min(SIZE - 1, Math.round(y)));
    return mask.corridor[iy * SIZE + ix] === 1;
  };

  const markCovered = (x, y) => {
    const mask = maskRef.current;
    if (!mask || !mask.targetCells.size) return;
    const ix = Math.max(0, Math.min(SIZE - 1, Math.round(x)));
    const iy = Math.max(0, Math.min(SIZE - 1, Math.round(y)));
    const cx0 = Math.floor((ix - BRUSH_COVER_R) / CELL);
    const cx1 = Math.floor((ix + BRUSH_COVER_R) / CELL);
    const cy0 = Math.floor((iy - BRUSH_COVER_R) / CELL);
    const cy1 = Math.floor((iy + BRUSH_COVER_R) / CELL);
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const key = `${cx},${cy}`;
        if (mask.targetCells.has(key)) coveredRef.current.add(key);
      }
    }
  };

  const updateMetrics = () => {
    const mask = maskRef.current;
    if (!mask || !mask.targetCells.size) return;
    const cov = coveredRef.current.size / mask.targetCells.size;
    const pct = Math.min(100, Math.round((cov / COMPLETE_COV) * 100));
    setProgress(pct);

    if (!doneRef.current && cov >= COMPLETE_COV) {
      doneRef.current = true;
      setTraced(true);
      setOffTrack(false);
      setProgress(100);
      playSfx("star_earned");
      speakWord(letter, { rate: 0.78 });
      if (onComplete) onComplete(letter);
    }
  };

  const onDown = (e) => {
    const c = canvasRef.current;
    if (!c || doneRef.current) return;
    c.setPointerCapture?.(e.pointerId);
    drawingRef.current = true;
    const pt = pointFromEvent(e);
    if (!isInsideCorridor(pt.x, pt.y)) {
      lastOnPtRef.current = null;
      setOffTrack(true);
      return;
    }
    setOffTrack(false);
    lastOnPtRef.current = pt;
    markCovered(pt.x, pt.y);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#4d7c0f";
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 6, 0, Math.PI * 2);
    ctx.fill();
    updateMetrics();
  };

  const onMove = (e) => {
    if (!drawingRef.current || !canvasRef.current || doneRef.current) return;
    const pt = pointFromEvent(e);
    if (!isInsideCorridor(pt.x, pt.y)) {
      // Constrained rail: do NOT draw outside the letter path; pause ink until back on track
      lastOnPtRef.current = null;
      setOffTrack(true);
      return;
    }
    setOffTrack(false);
    const prev = lastOnPtRef.current || pt;
    const seg = Math.hypot(pt.x - prev.x, pt.y - prev.y);
    const ctx = canvasRef.current.getContext("2d");
    ctx.strokeStyle = "#4d7c0f";
    ctx.fillStyle = "#4d7c0f";
    ctx.lineWidth = 11;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (seg < 1.5) {
      markCovered(pt.x, pt.y);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 5.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const steps = Math.max(1, Math.ceil(seg / 3));
      let segPrev = prev;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const sx = prev.x + (pt.x - prev.x) * t;
        const sy = prev.y + (pt.y - prev.y) * t;
        if (isInsideCorridor(sx, sy)) {
          markCovered(sx, sy);
          ctx.beginPath();
          ctx.moveTo(segPrev.x, segPrev.y);
          ctx.lineTo(sx, sy);
          ctx.stroke();
          segPrev = { x: sx, y: sy };
        }
      }
    }

    lastOnPtRef.current = pt;
    updateMetrics();
  };

  const onUp = () => {
    drawingRef.current = false;
    lastOnPtRef.current = null;
    setOffTrack(false);
  };

  if (!letter) return null;

  return (
    <div class={`nb-trace-panel ${standalone ? "standalone" : ""} ${traced ? "done" : ""} ${offTrack ? "warn" : ""}`} data-sec="trace-vakt">
      <div class="nb-trace-head">
        <span class="nb-trace-title">
          {label || `رسم الحرف «${letter}»`}
        </span>
        <div class="nb-trace-actions">
          {!standalone && (
            <button
              type="button"
              class="btn sm nb-pill-btn"
              onClick={() => { playSfx("ui_tap"); speakWord(letter, { rate: 0.78 }); }}
            >
              اسمع
            </button>
          )}
          <button type="button" class="btn sm nb-pill-btn" onClick={clearPad}>
            مسح
          </button>
          {onClose && (
            <button type="button" class="btn sm nb-pill-btn" onClick={onClose} aria-label="إغلاق">
              إغلاق
            </button>
          )}
        </div>
      </div>

      <div class="nb-trace-box">
        <svg viewBox="0 0 220 220" class="nb-trace-guide" aria-hidden="true">
          <line x1="20" y1="146" x2="200" y2="146" stroke="#e4dcc6" stroke-width="2" stroke-dasharray="6 6" />
          <text
            x="110"
            y="144"
            text-anchor="middle"
            font-family="'IBM Plex Sans Arabic', 'Noto Sans Arabic', sans-serif"
            font-weight="600"
            font-size="136"
            fill="rgba(122, 61, 200, 0.09)"
            stroke={offTrack ? "#c25a0a" : "#9a72d8"}
            stroke-width="2.2"
            stroke-dasharray="6 5"
          >
            {letter}
          </text>
          {!traced && (
            <g class="nb-trace-start">
              <circle cx={anchor.x} cy={anchor.y} r="9" fill="rgba(77, 124, 15, 0.18)" />
              <circle cx={anchor.x} cy={anchor.y} r="5" fill="#4d7c0f" stroke="#ffffff" stroke-width="2" />
            </g>
          )}
        </svg>

        <canvas
          ref={canvasRef}
          width={SIZE}
          height={SIZE}
          class="nb-trace-canvas"
          aria-label={`لوح رسم الحرف ${letter}`}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        />
      </div>

      <div class="nb-trace-foot">
        <div class="nb-trace-meter" aria-hidden="true">
          <i class={offTrack ? "warn" : ""} style={`width:${progress}%`} />
        </div>
        <span class={`nb-trace-status ${traced ? "ok" : offTrack ? "warn" : ""}`}>
          {traced
            ? "أحسنت! اكتمل رسم الحرف"
            : offTrack
              ? "ابقَ داخل المسار المنقّط للحرف"
              : "ابدأ من النقطة الخضراء وتتبّع الحرف بالكامل"}
        </span>
      </div>
    </div>
  );
}
