// Haptic-Visual-Auditory Finger-Tracing Panel (HVAM — Bara, Gentaz, & Colé, 2004, 2007).
// Lets children trace the target Arabic letter shape with finger (touch) or mouse while hearing its sound.
import { useEffect, useRef, useState } from "preact/hooks";
import { playSfx, speakWord } from "./sfx.js";

export function TraceCanvas({ letter, label = "", onComplete, onClose }) {
  const canvasRef = useRef(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef(null);
  const distRef = useRef(0);
  const boundsRef = useRef({ minX: 220, maxX: 0, minY: 220, maxY: 0 });
  const doneRef = useRef(false);

  const [traced, setTraced] = useState(false);
  const [progress, setProgress] = useState(0);

  const clearPad = () => {
    const c = canvasRef.current;
    if (c) {
      const ctx = c.getContext("2d");
      ctx.clearRect(0, 0, c.width, c.height);
    }
    drawingRef.current = false;
    lastPtRef.current = null;
    distRef.current = 0;
    boundsRef.current = { minX: 220, maxX: 0, minY: 220, maxY: 0 };
    doneRef.current = false;
    setTraced(false);
    setProgress(0);
  };

  useEffect(() => {
    clearPad();
  }, [letter]);

  const pointFromEvent = (e) => {
    const c = canvasRef.current;
    const rect = c.getBoundingClientRect();
    const scaleX = c.width / rect.width;
    const scaleY = c.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const onDown = (e) => {
    const c = canvasRef.current;
    if (!c) return;
    c.setPointerCapture?.(e.pointerId);
    drawingRef.current = true;
    const pt = pointFromEvent(e);
    lastPtRef.current = pt;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#7a3dc8";
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 7, 0, Math.PI * 2);
    ctx.fill();
  };

  const onMove = (e) => {
    if (!drawingRef.current || !canvasRef.current) return;
    const pt = pointFromEvent(e);
    const prev = lastPtRef.current || pt;
    const dx = pt.x - prev.x;
    const dy = pt.y - prev.y;
    const seg = Math.hypot(dx, dy);
    if (seg < 2) return;

    const ctx = canvasRef.current.getContext("2d");
    ctx.strokeStyle = doneRef.current ? "#5d8c18" : "#7a3dc8";
    ctx.lineWidth = 14;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();

    lastPtRef.current = pt;
    const inLetterZone = pt.x >= 32 && pt.x <= 188 && pt.y >= 36 && pt.y <= 182;
    if (inLetterZone) {
      distRef.current += seg;
      const b = boundsRef.current;
      b.minX = Math.min(b.minX, pt.x);
      b.maxX = Math.max(b.maxX, pt.x);
      b.minY = Math.min(b.minY, pt.y);
      b.maxY = Math.max(b.maxY, pt.y);
    }
    const b = boundsRef.current;
    const span = Math.max(b.maxX - b.minX, b.maxY - b.minY);
    const pct = Math.min(100, Math.round((distRef.current / 140) * 100));
    setProgress(pct);

    if (!doneRef.current && distRef.current >= 140 && span >= 36) {
      doneRef.current = true;
      setTraced(true);
      playSfx("star_earned");
      speakWord(letter, { rate: 0.72 });
      if (onComplete) onComplete(letter);
    }
  };

  const onUp = () => {
    drawingRef.current = false;
    lastPtRef.current = null;
  };

  if (!letter) return null;

  return (
    <div class={`nb-trace-panel ${traced ? "done" : ""}`} data-sec="trace-vakt">
      <div class="nb-trace-head">
        <span class="nb-trace-title">
          {label || `تتبّع الحرف «${letter}»`}
        </span>
        <div class="nb-trace-actions">
          <button
            type="button"
            class="btn sm nb-pill-btn"
            onClick={() => { playSfx("ui_tap"); speakWord(letter, { rate: 0.72 }); }}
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
        {/* Authentic IBM Plex Sans Arabic ghost template + RTL start-dot cue */}
        <svg viewBox="0 0 220 220" class="nb-trace-guide" aria-hidden="true">
          <line x1="20" y1="146" x2="200" y2="146" stroke="#e4dcc6" stroke-width="2" stroke-dasharray="6 6" />
          <text
            x="110"
            y="144"
            text-anchor="middle"
            font-family="'IBM Plex Sans Arabic', 'Noto Sans Arabic', sans-serif"
            font-weight="600"
            font-size="136"
            fill="rgba(122, 61, 200, 0.12)"
            stroke="#b594e6"
            stroke-width="2.5"
            stroke-dasharray="7 6"
          >
            {letter}
          </text>
          {!traced && (
            <circle cx="152" cy="96" r="8" fill="#e8a33d" opacity="0.82" class="nb-trace-pulse" />
          )}
        </svg>

        <canvas
          ref={canvasRef}
          width={220}
          height={220}
          class="nb-trace-canvas"
          aria-label={`لوح تتبّع الحرف ${letter}`}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        />
      </div>

      <div class="nb-trace-foot">
        <div class="nb-trace-meter" aria-hidden="true">
          <i style={`width:${progress}%`} />
        </div>
        <span class={`nb-trace-status ${traced ? "ok" : ""}`}>
          {traced ? "أحسنت! اكتمل التتبّع" : "مرّر إصبعك على الخط المتقطع من اليمين إلى اليسار"}
        </span>
      </div>
    </div>
  );
}
