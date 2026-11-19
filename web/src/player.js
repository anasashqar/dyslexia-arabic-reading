// Plays one word of a recording exactly: the file is fetched and decoded once (Web Audio), then the
// [start, end] slice is played sample-accurately with 8 ms fades. <audio>+timeupdate stopped up to
// ~250 ms late and bled into the next word. Falls back to <audio> where Web Audio is missing.
import { audioUrl } from "./api.js";

let ctx = null;
const cache = new Map(); // url -> Promise<AudioBuffer>
let current = null;

function context() {
  const C = window.AudioContext || window.webkitAudioContext;
  if (!C) return null;
  if (!ctx) ctx = new C();
  return ctx;
}

function buffer(url) {
  if (!cache.has(url)) {
    const p = fetch(url).then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.arrayBuffer();
    }).then((b) => new Promise((ok, bad) => context().decodeAudioData(b, ok, bad)));
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return cache.get(url);
}

export function stopClip() {
  if (current) { try { current.stop(); } catch (_) { /* already stopped */ } current = null; }
}

// resolves when the clip ends (or is replaced); rejects when the audio cannot be loaded
export async function playClip(url, start = 0, end = 0) {
  const src = audioUrl(url);
  const c = context();
  stopClip();
  if (!c) return fallback(src, start, end);
  if (c.state === "suspended") await c.resume();
  const buf = await buffer(src);
  const s = Math.max(0, Math.min(start || 0, buf.duration));
  const dur = end > s ? Math.min(end, buf.duration) - s : buf.duration - s;
  if (dur <= 0.02) throw new Error("empty");
  const node = c.createBufferSource();
  const gain = c.createGain();
  node.buffer = buf;
  node.connect(gain).connect(c.destination);
  const t = c.currentTime, f = 0.008;
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(1, t + f);
  gain.gain.setValueAtTime(1, t + Math.max(f, dur - f));
  gain.gain.linearRampToValueAtTime(0, t + dur);
  current = node;
  return new Promise((done) => {
    node.onended = () => { if (current === node) current = null; done(); };
    node.start(t, s, dur);
  });
}

function fallback(src, start, end) {
  return new Promise((done, fail) => {
    const a = new Audio(src);
    a.onloadedmetadata = () => {
      a.currentTime = start || 0;
      a.play().catch(fail);
      if (end > start) setTimeout(() => { a.pause(); done(); }, (end - start) * 1000);
    };
    a.onended = done;
    a.onerror = fail;
  });
}
