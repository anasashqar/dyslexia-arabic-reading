// Real Glyph-Mask Arabic Letter Drawing Stage («رسم الحرف»).
// Renders the exact target Arabic glyph onto an offscreen canvas to build a pixel-accurate
// target grid and tolerance corridor — rejects off-path scribbles and only completes when the
// child genuinely traces the letter shape.
import { useEffect, useRef, useState } from "preact/hooks";
import { playSfx, speakWord } from "./sfx.js";

const SIZE = 220;
const CELL = 8;
const CORRIDOR_R = 15;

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

  // 1) Collect target 8x8 cells that actually contain glyph stroke pixels
  const targetCells = new Set();
  for (let y = 0; y < SIZE; y += 2) {
    for (let x = 0; x < SIZE; x += 2) {
      if (raw[(y * SIZE + x) * 4 + 3] > 40) {
        targetCells.add(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`);
      }
    }
  }

  // 2) Build dilated corridor mask (strokeWidth = 2 * CORRIDOR_R around the glyph)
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
    corridor[idx] = corrData[idx * 4 + 3] > 20 ? 1 : 0;
  }

  return { targetCells, corridor };
}

export function TraceCanvas({ letter, label = "", standalone = false, onComplete, onClose }) {
  const canvasRef = useRef(null);
  const maskRef = useRef(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef(null);
  const coveredRef = useRef(new Set());
  const onTrackRef = useRef(0);
  const offTrackRef = useRef(0);
  const doneRef = useRef(false);

  const [traced, setTraced] = useState(false);
  const [offWarn, setOffWarn] = useState(false);
  const [progress, setProgress] = useState(0);

  const clearPad = () => {
    const c = canvasRef.current;
    if (c) {
      const ctx = c.getContext("2d");
      ctx.clearRect(0, 0, c.width, c.height);
    }
    drawingRef.current = false;
    lastPtRef.current = null;
    coveredRef.current = new Set();
    onTrackRef.current = 0;
    offTrackRef.current = 0;
    doneRef.current = false;
    setTraced(false);
    setOffWarn(false);
    setProgress(0);
  };

  useEffect(() => {
    clearPad();
    let live = true;
    const initMask = () => {
      if (live && letter) maskRef.current = buildGlyphMask(letter);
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

  const samplePoint = (x, y) => {
    const mask = maskRef.current;
    if (!mask || !mask.targetCells.size) return true;
    const ix = Math.max(0, Math.min(SIZE - 1, Math.round(x)));
    const iy = Math.max(0, Math.min(SIZE - 1, Math.round(y)));
    const inside = mask.corridor[iy * SIZE + ix] === 1;
    if (inside) {
      onTrackRef.current += 1;
      const cx0 = Math.floor((ix - 12) / CELL);
      const cx1 = Math.floor((ix + 12) / CELL);
      const cy0 = Math.floor((iy - 12) / CELL);
      const cy1 = Math.floor((iy + 12) / CELL);
      for (let cy = cy0; cy <= cy1; cy++) {
        for (let cx = cx0; cx <= cx1; cx++) {
          const key = `${cx},${cy}`;
          if (mask.targetCells.has(key)) coveredRef.current.add(key);
        }
      }
    } else {
      offTrackRef.current += 1;
    }
    return inside;
  };

  const updateMetrics = () => {
    const mask = maskRef.current;
    if (!mask || !mask.targetCells.size) return;
    const totalTarget = mask.targetCells.size;
    const cov = coveredRef.current.size / totalTarget;
    const totalPts = onTrackRef.current + offTrackRef.current;
    const prec = totalPts > 0 ? onTrackRef.current / totalPts : 1;

    const badPath = offTrackRef.current >= 14 && prec < 0.60;
    setOffWarn(badPath);

    const pct = Math.min(100, Math.round((cov / 0.68) * 100));
    setProgress(badPath ? Math.min(pct, 60) : pct);

    if (!doneRef.current && cov >= 0.68 && prec >= 0.62) {
      doneRef.current = true;
      setTraced(true);
      setOffWarn(false);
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
    lastPtRef.current = pt;
    const ok = samplePoint(pt.x, pt.y);
    const ctx = c.getContext("2d");
    ctx.fillStyle = ok ? "#4d7c0f" : "#dc2626";
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 6, 0, Math.PI * 2);
    ctx.fill();
    updateMetrics();
  };

  const onMove = (e) => {
    if (!drawingRef.current || !canvasRef.current || doneRef.current) return;
    const pt = pointFromEvent(e);
    const prev = lastPtRef.current || pt;
    const seg = Math.hypot(pt.x - prev.x, pt.y - prev.y);
    if (seg < 2) return;

    const steps = Math.max(1, Math.ceil(seg / 4));
    let onSeg = 0;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      if (samplePoint(prev.x + (pt.x - prev.x) * t, prev.y + (pt.y - prev.y) * t)) onSeg += 1;
    }
    const mostlyOn = onSeg >= steps / 2;

    const ctx = canvasRef.current.getContext("2d");
    ctx.strokeStyle = mostlyOn ? "#4d7c0f" : "#dc2626";
    ctx.lineWidth = 12;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();

    lastPtRef.current = pt;
    updateMetrics();
  };

  const onUp = () => {
    drawingRef.current = false;
    lastPtRef.current = null;
  };

  if (!letter) return null;

  return (
    <div class={`nb-trace-panel ${standalone ? "standalone" : ""} ${traced ? "done" : ""} ${offWarn ? "warn" : ""}`} data-sec="trace-vakt">
      <div class="nb-trace-head">
        <span class="nb-trace-title">
          {label || `رسم الحرف «${letter}»`}
        </span>
        <div class="nb-trace-actions">
          <button
            type="button"
            class="btn sm nb-pill-btn"
            onClick={() => { playSfx("ui_tap"); speakWord(letter, { rate: 0.78 }); }}
          >
            اسمع
          </button>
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
            fill="rgba(122, 61, 200, 0.10)"
            stroke="#9a72d8"
            stroke-width="2.2"
            stroke-dasharray="7 6"
          >
            {letter}
          </text>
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
          <i class={offWarn ? "warn" : ""} style={`width:${progress}%`} />
        </div>
        <span class={`nb-trace-status ${traced ? "ok" : offWarn ? "warn" : ""}`}>
          {traced
            ? "أحسنت! اكتمل الرسم"
            : offWarn
              ? "خارج الخط — اضغط مسح وارسم فوق الحرف المنقّط"
              : "ارسم فوق الخط المنقّط من اليمين إلى اليسار"}
        </span>
      </div>
    </div>
  );
}
