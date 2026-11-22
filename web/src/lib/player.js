// Plays one word of a recording instantly & sample-accurately:
// preloads + decodes once into Web Audio (with automatic fallback to <audio>),
// cancels previous/in-flight playback on rapid clicks, and applies 8 ms fades.
import { audioUrl } from "./api.js";

let ctx = null;
const rawCache = new Map(); // src -> Promise<ArrayBuffer>
const bufCache = new Map(); // src -> Promise<AudioBuffer>
let currentStop = null;
let playSeq = 0;

function context() {
  const C = window.AudioContext || window.webkitAudioContext;
  if (!C) return null;
  if (!ctx) ctx = new C();
  return ctx;
}

async function fetchBytes(src) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await fetch(src);
    if (r.ok) return r.arrayBuffer();
    if (![502, 503, 504].includes(r.status) || attempt === 1) throw new Error(String(r.status));
    await new Promise((ok) => setTimeout(ok, 1200));
  }
  throw new Error("fetch");
}

function loadRaw(src) {
  if (!rawCache.has(src)) {
    const p = fetchBytes(src);
    p.catch(() => rawCache.delete(src));
    rawCache.set(src, p);
  }
  return rawCache.get(src);
}

function loadBuffer(src, c) {
  if (!bufCache.has(src)) {
    const p = loadRaw(src).then((ab) => {
      const copy = ab.slice(0);
      return new Promise((ok, bad) => {
        const maybe = c.decodeAudioData(copy, ok, bad);
        if (maybe && typeof maybe.then === "function") maybe.then(ok, bad);
      });
    });
    p.catch(() => bufCache.delete(src));
    bufCache.set(src, p);
  }
  return bufCache.get(src);
}

// Warm up network download + audio decode as soon as the result screen opens.
export function preloadClip(url) {
  const src = audioUrl(url);
  if (!src) return;
  loadRaw(src).catch(() => {});
  const c = context();
  if (c) loadBuffer(src, c).catch(() => {});
}

export function stopClip() {
  playSeq += 1;
  if (currentStop) {
    const fn = currentStop;
    currentStop = null;
    try { fn(); } catch (_) { /* already stopped */ }
  }
}

// Resolves when the clip ends (or is superseded); rejects only when audio cannot be loaded/played.
export async function playClip(url, start = 0, end = 0) {
  const src = audioUrl(url);
  if (!src) throw new Error("no-url");
  stopClip();
  const token = playSeq;
  const c = context();
  if (!c) return fallback(src, start, end, token);

  const resuming = c.state === "suspended" ? c.resume().catch(() => {}) : Promise.resolve();
  let buf;
  try {
    [, buf] = await Promise.all([resuming, loadBuffer(src, c)]);
  } catch (err) {
    if (token !== playSeq) return;
    // If decodeAudioData fails in a browser quirk, try native <audio> element before failing.
    return fallback(src, start, end, token);
  }
  if (token !== playSeq) return;

  const s = Math.max(0, Math.min(start || 0, Math.max(0, buf.duration - 0.05)));
  const rawDur = end > s ? Math.min(end, buf.duration) - s : buf.duration - s;
  const dur = Math.min(buf.duration - s, Math.max(rawDur, 0.08));
  if (dur <= 0.02) throw new Error("empty");

  const node = c.createBufferSource();
  const gain = c.createGain();
  node.buffer = buf;
  node.connect(gain).connect(c.destination);
  const t = c.currentTime, f = Math.min(0.008, dur / 4);
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(1, t + f);
  gain.gain.setValueAtTime(1, t + Math.max(f, dur - f));
  gain.gain.linearRampToValueAtTime(0, t + dur);

  return new Promise((done) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (currentStop === halt) currentStop = null;
      done();
    };
    const halt = () => {
      try { node.stop(); } catch (_) { /* already stopped */ }
      finish();
    };
    currentStop = halt;
    node.onended = finish;
    node.start(t, s, dur);
  });
}

function fallback(src, start, end, token) {
  return new Promise((done, fail) => {
    if (token !== playSeq) { done(); return; }
    const a = new Audio(src);
    a.crossOrigin = "anonymous";
    let timer = null;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (timer) { clearTimeout(timer); timer = null; }
      if (currentStop === halt) currentStop = null;
      done();
    };
    const halt = () => {
      try { a.pause(); } catch (_) {}
      finish();
    };
    currentStop = halt;
    const begin = () => {
      if (token !== playSeq) { halt(); return; }
      try { a.currentTime = Math.max(0, start || 0); } catch (_) {}
      a.play().catch((e) => {
        if (!settled) { settled = true; if (currentStop === halt) currentStop = null; fail(e); }
      });
      if (end > start) timer = setTimeout(halt, Math.max(80, (end - start) * 1000));
    };
    a.onloadedmetadata = begin;
    a.onended = finish;
    a.onerror = () => {
      if (!settled) { settled = true; if (currentStop === halt) currentStop = null; fail(new Error("audio-error")); }
    };
  });
}
