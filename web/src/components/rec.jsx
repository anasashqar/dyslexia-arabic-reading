import { useEffect, useRef, useState } from "preact/hooks";
import { Icon, toast } from "./ui.jsx";

// Shared recording pieces: the microphone hook, the live level bars and the "analysing" state.
const MIMES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];

// phase: idle -> rec -> busy (the upload and the analysis). `upload(blob, ext)` does the request.
// keepBusy: stay in «busy» after a success (the screen is about to change anyway).
export function useRecorder(upload, { keepBusy = false } = {}) {
  const [phase, setPhase] = useState("idle");
  const [stream, setStream] = useState(null);
  const mr = useRef(null);
  const chunks = useRef([]);
  const live = useRef(null);
  const up = useRef(upload);
  up.current = upload;

  const release = () => {
    if (live.current) live.current.getTracks().forEach((t) => t.stop());
    live.current = null;
    setStream(null);
  };
  useEffect(() => () => {  // leaving the screen: stop the microphone
    if (live.current) live.current.getTracks().forEach((t) => t.stop());
    const r = mr.current;
    if (r && r.state !== "inactive") { r.onstop = null; try { r.stop(); } catch { /* already stopped */ } }
  }, []);

  const start = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      live.current = s;
      const mime = MIMES.find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || "";
      const rec = new MediaRecorder(s, mime ? { mimeType: mime } : undefined);
      mr.current = rec;
      chunks.current = [];
      rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      rec.onstop = async () => {
        release();
        const type = rec.mimeType || "audio/webm";
        const ext = type.includes("mp4") ? "mp4" : type.includes("ogg") ? "ogg" : "webm";
        setPhase("busy");
        try { await up.current(new Blob(chunks.current, { type }), ext); if (!keepBusy) setPhase("idle"); }
        catch (e) { toast(e.message, true); setPhase("idle"); }
      };
      rec.start();
      setStream(s);
      setPhase("rec");
    } catch { release(); toast("لم نتمكن من استخدام الميكروفون", true); }
  };
  const stop = () => { const r = mr.current; if (r && r.state !== "inactive") r.stop(); };
  return { phase, stream, start, stop };
}

// Bars that follow the voice (Web Audio AnalyserNode on the same stream). No numbers, no timer.
// The AudioContext is closed as soon as the stream goes away.
export function LevelMeter({ stream, bars = 23 }) {
  const box = useRef(null);
  useEffect(() => {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!stream || !box.current || !AC) return undefined;
    let ctx, src, raf, alive = true;
    const els = [...box.current.children];
    try {
      ctx = new AC();
      if (ctx.resume) ctx.resume().catch(() => {});
      src = ctx.createMediaStreamSource(stream);
      const an = ctx.createAnalyser();
      an.fftSize = 256;
      an.smoothingTimeConstant = 0.7;
      src.connect(an);
      const data = new Uint8Array(an.frequencyBinCount);
      const calm = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;  // slower refresh, no easing
      const mid = (els.length - 1) / 2;
      let last = 0;
      const tick = (t) => {
        if (!alive) return;
        raf = requestAnimationFrame(tick);
        if (calm && t - last < 160) return;
        last = t;
        an.getByteFrequencyData(data);
        els.forEach((el, i) => {
          const k = Math.abs(i - mid) / mid;               // 0 in the middle, 1 at the edges
          const v = Math.min(1, (data[1 + Math.round(k * 26)] / 255) * (1.15 + k * 0.9));
          el.style.transform = `scaleY(${(0.1 + v * 0.9).toFixed(3)})`;
        });
      };
      raf = requestAnimationFrame(tick);
    } catch { /* no Web Audio: the bars stay flat */ }
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      try { if (src) src.disconnect(); } catch { /* gone */ }
      try { if (ctx) ctx.close(); } catch { /* closed */ }
      els.forEach((el) => { el.style.transform = ""; });
    };
  }, [stream]);
  return <div class={`meter ${stream ? "on" : ""}`} ref={box} aria-hidden="true">{Array.from({ length: bars }).map((_, i) => <i key={i} />)}</div>;
}

// Stages advance by time only; the last one never means "done" (the screen changes when the answer arrives).
const STAGES = ["رفع", "مطابقة", "تحليل", "النتيجة"];
const AT = [0, 4, 14, 30];  // seconds at which each stage becomes the current one
export function Analysing({ compact = false }) {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    const t0 = Date.now();
    const id = setInterval(() => setSec((Date.now() - t0) / 1000), 500);
    return () => clearInterval(id);
  }, []);
  const at = AT.filter((a) => sec >= a).length - 1;
  return (
    <div class={`ana ${compact ? "compact" : ""}`} role="status" aria-live="polite" data-stage={at}>
      <div class="ana-ring" aria-hidden="true"><i /><i /><i /><Icon n="mic" s={compact ? 22 : 30} /></div>
      <div style="display:flex;flex-direction:column;align-items:center;gap:6px">
        <ol class="ana-steps">
          {STAGES.map((t, i) => <li key={t} class={i < at ? "done" : i === at ? "on" : ""} aria-current={i === at ? "step" : undefined}>{t}</li>)}
        </ol>
        <div class="muted" style="min-height:26px">{sec > 40 ? "الخادم يستيقظ" : ""}</div>
      </div>
    </div>
  );
}
