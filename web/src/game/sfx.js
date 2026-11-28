// Pro audio cue & Reference Arabic Voice player for Nabrah Bridge («جسر نبرة»).
// Uses normalized -16 LUFS MP3s in /static/art/game/sfx/ and studio reference Arabic MP3s
// in /static/art/game/voice/ (indexed by /static/art/game/data/voice_map.json), with graceful
// Web Speech API fallback only for arbitrary teacher-authored words outside the voice pack.
// Strictly never plays child_audio_url; gracefully degrades when muted or autoplay-blocked.

const SFX_BASE = "/static/art/game/";
const MUTE_KEY = "nabrah.game.muted";

const CUES = {
  ui_tap: ["sfx/tap.mp3", 0.58],
  option_select: ["sfx/button-soft.mp3", 0.64],
  dot_place: ["sfx/dot-pop.mp3", 0.72],
  card_transition: ["sfx/card-slide.mp3", 0.6],
  rtl_swipe: ["sfx/whoosh-rtl.mp3", 0.56],
  bird_hop: ["sfx/hop-up.mp3", 0.7],
  plank_lit: ["sfx/plank-lit.mp3", 0.76],
  word_complete: ["sfx/word-complete.mp3", 0.72],
  star_earned: ["sfx/star-ding.mp3", 0.72],
  hint_open: ["sfx/hint-chime.mp3", 0.62],
  try_again_soft: ["sfx/try-soft.mp3", 0.55],
  syllable_beat: ["sfx/drum-beat.mp3", 0.7],
  plant_grow: ["sfx/plant-grow.mp3", 0.74],
  chest_open: ["sfx/chest-open.mp3", 0.72],
  reward_twinkle: ["sfx/reward-twinkle.mp3", 0.78],
  session_complete: ["sfx/session-fanfare.mp3", 0.78],
};

const pool = new Map();
const voicePool = new Map();
let voiceMapPromise = null;
let voiceMapCache = null;
let activeAudio = null;
let voiceToken = 0;

export function isMuted() {
  try { return sessionStorage.getItem(MUTE_KEY) === "1"; } catch { return false; }
}

export function setMuted(val) {
  try { sessionStorage.setItem(MUTE_KEY, val ? "1" : "0"); } catch { /* ignore */ }
  if (val) stopVoice();
}

export function playSfx(name) {
  if (isMuted()) return;
  const spec = CUES[name];
  if (!spec) return;
  try {
    const [rel, vol] = spec;
    let a = pool.get(name);
    if (!a) {
      a = new Audio(`${SFX_BASE}${rel}`);
      a.preload = "auto";
      pool.set(name, a);
    }
    a.volume = vol;
    a.currentTime = 0;
    const p = a.play();
    if (p && typeof p.catch === "function") p.catch(() => {});
  } catch { /* silent visual fallback */ }
}

function isSingleArabicLetter(s) {
  const raw = String(s || "").replace(/[\u0640\u200c\u200d\s]/g, "");
  return /^[\u0621-\u064A][\u064B-\u065F\u0670]?$/.test(raw);
}

function cleanArabicKey(s) {
  const cleaned = String(s || "")
    .replace(/[\u0640\u200c\u200d]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  // Single unvocalized consonant (e.g. ل, م, ـمـ): vocalize with Fatha so TTS speaks its phonetic sound, not its letter name
  if (cleaned.length === 1 && /[\u0621-\u064A]/.test(cleaned) && !["ا", "آ", "ى"].includes(cleaned)) {
    return `${cleaned}\u064E`;
  }
  return cleaned;
}

function phoneticSpeechText(clean) {
  // Single Arabic consonant with sukun (e.g. لْ) cannot start speech alone; prefixing أَ produces the pure consonant sound
  if (/^[\u0621-\u064A]\u0652$/.test(clean)) {
    return `أَ${clean}`;
  }
  return clean;
}

function stripPunct(s) {
  return cleanArabicKey(s).replace(/[؟?!.,،؛:«»"']/g, "").replace(/\s+/g, " ").trim();
}

function stripArabicMarks(s) {
  return stripPunct(s).replace(/[\u064B-\u065F\u0670]/g, "").trim();
}

function loadVoiceMap() {
  if (voiceMapCache) return Promise.resolve(voiceMapCache);
  if (!voiceMapPromise) {
    voiceMapPromise = fetch(`${SFX_BASE}data/voice_map.json?v=2`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        voiceMapCache = d || { exact: {}, bare: {}, base: "voice/" };
        return voiceMapCache;
      })
      .catch(() => {
        voiceMapCache = { exact: {}, bare: {}, base: "voice/" };
        return voiceMapCache;
      });
  }
  return voiceMapPromise;
}

function resolveVoiceUrl(map, text) {
  if (!map || !text) return "";
  const exact = map.exact || {};
  const bare = map.bare || {};
  const base = map.base || "voice/";

  const k1 = cleanArabicKey(text);
  if (k1 && exact[k1]) return `${SFX_BASE}${base}${exact[k1]}`;

  // Never fall back to bare `l_*.mp3` letter-name recordings ("حرف اللام") for single isolated letters/phonemes
  if (isSingleArabicLetter(text)) return "";

  const k2 = stripPunct(text);
  if (k2 && exact[k2]) return `${SFX_BASE}${base}${exact[k2]}`;

  const k3 = stripArabicMarks(text);
  if (k3 && bare[k3]) return `${SFX_BASE}${base}${bare[k3]}`;

  return "";
}

export function stopVoice() {
  voiceToken += 1;
  if (activeAudio) {
    try {
      activeAudio.pause();
      activeAudio.currentTime = 0;
    } catch { /* ignore */ }
    activeAudio = null;
  }
  try {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  } catch { /* ignore */ }
}

function playbackRateFor(rate) {
  if (rate <= 0.68) return 0.78;
  if (rate <= 0.78) return 0.88;
  return 1.0;
}

function playVoiceClip(url, rate, tok) {
  return new Promise((resolve) => {
    if (tok !== voiceToken || isMuted()) {
      resolve(false);
      return;
    }
    try {
      let a = voicePool.get(url);
      if (!a) {
        a = new Audio(url);
        a.preload = "auto";
        if (voicePool.size > 48) {
          const oldest = voicePool.keys().next().value;
          voicePool.delete(oldest);
        }
        voicePool.set(url, a);
      }
      if (activeAudio && activeAudio !== a) {
        try { activeAudio.pause(); activeAudio.currentTime = 0; } catch { /* ignore */ }
      }
      activeAudio = a;
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        clearTimeout(guard);
        a.onended = null;
        a.onerror = null;
        if (activeAudio === a) activeAudio = null;
        resolve(ok);
      };
      const guard = setTimeout(() => finish(true), 7000);
      a.onended = () => finish(true);
      a.onerror = () => finish(false);
      a.volume = 0.96;
      a.currentTime = 0;
      const pr = playbackRateFor(rate);
      try {
        a.preservesPitch = true;
        a.mozPreservesPitch = true;
        a.webkitPreservesPitch = true;
        a.playbackRate = pr;
      } catch { /* ignore */ }
      const p = a.play();
      if (p && typeof p.catch === "function") {
        p.catch(() => finish(false));
      }
    } catch {
      resolve(false);
    }
  });
}

function speakViaWebSpeech(text, rate, tok) {
  return new Promise((resolve) => {
    if (tok !== voiceToken || isMuted()) {
      resolve(false);
      return;
    }
    try {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        setTimeout(() => resolve(false), 450);
        return;
      }
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(guard);
        resolve(true);
      };
      const u = new SpeechSynthesisUtterance(phoneticSpeechText(text));
      u.lang = "ar-SA";
      u.rate = rate;
      const voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
      const arVoice = voices.find((v) => /^ar[-_]/i.test(v.lang) && /noura|zariyah|hoda|salma|laila|maged|tarik/i.test(v.name))
        || voices.find((v) => /^ar\b/i.test(v.lang));
      if (arVoice) u.voice = arVoice;
      u.onend = finish;
      u.onerror = finish;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
      const guard = setTimeout(finish, Math.max(1200, text.length * 180 + 900));
    } catch {
      resolve(false);
    }
  });
}

// Speaks Arabic text using pre-generated studio reference MP3s when available (zero robotic browser TTS),
// falling back seamlessly to Web Speech only for arbitrary teacher-entered words outside the voice pack.
export function speakWord(text, { rate = 0.85, onStart, onEnd } = {}) {
  const clean = cleanArabicKey(text);
  if (isMuted() || !clean) {
    if (onEnd) onEnd();
    return false;
  }
  stopVoice();
  const tok = voiceToken;
  let started = false;
  const markStart = () => {
    if (!started && tok === voiceToken) {
      started = true;
      if (onStart) onStart();
    }
  };
  let ended = false;
  const finish = () => {
    if (ended) return;
    ended = true;
    if (onEnd) onEnd();
  };

  loadVoiceMap().then(async (map) => {
    if (tok !== voiceToken || isMuted()) {
      finish();
      return;
    }
    markStart();
    const url = resolveVoiceUrl(map, clean);
    if (url) {
      const ok = await playVoiceClip(url, rate, tok);
      if (ok || tok !== voiceToken) {
        finish();
        return;
      }
    }
    await speakViaWebSpeech(clean, rate, tok);
    finish();
  }).catch(finish);

  return true;
}

// Speaks a short sequence of Arabic strings (e.g. spoken cue + target word) seamlessly without overlap.
export function speakSequence(parts, { rate = 0.85, onStart, onEnd } = {}) {
  const list = (parts || []).map((s) => cleanArabicKey(s)).filter(Boolean);
  if (isMuted() || !list.length) {
    if (onEnd) onEnd();
    return false;
  }
  if (list.length === 1) return speakWord(list[0], { rate, onStart, onEnd });

  stopVoice();
  const tok = voiceToken;
  let ended = false;
  const finish = () => {
    if (ended) return;
    ended = true;
    if (onEnd) onEnd();
  };

  loadVoiceMap().then(async (map) => {
    if (tok !== voiceToken || isMuted()) {
      finish();
      return;
    }
    if (onStart) onStart();
    for (let idx = 0; idx < list.length; idx++) {
      if (tok !== voiceToken || isMuted()) break;
      const item = list[idx];
      const itemRate = idx === list.length - 1 ? rate : Math.min(0.95, rate + 0.08);
      const url = resolveVoiceUrl(map, item);
      let played = false;
      if (url) {
        played = await playVoiceClip(url, itemRate, tok);
      }
      if (!played && tok === voiceToken && !isMuted()) {
        await speakViaWebSpeech(item, itemRate, tok);
      }
      if (idx < list.length - 1 && tok === voiceToken && !isMuted()) {
        await new Promise((r) => setTimeout(r, 150));
      }
    }
    finish();
  }).catch(finish);

  return true;
}

export function preloadCoreSfx() {
  // Warm up Reference Voice Map JSON so the very first round uses studio MP3s instantaneously
  loadVoiceMap();

  // Preload key mascot poses & bridge states so mid-leap swaps are 0ms instantaneous (zero image blink)
  [
    "mascot/bird-idle.png",
    "mascot/bird-jump.png",
    "mascot/bird-fly.svg",
    "mascot/bird-cheer.svg",
    "mascot/bird-encourage.svg",
    "mascot/bird-listen.svg",
    "mascot/bird-think.svg",
    "bridge/bridge-plank-lit.png",
    "bridge/bridge-plank-try.png",
    "rewards/treasure-chest-open.svg",
  ].forEach((rel) => {
    try { const im = new Image(); im.src = `${SFX_BASE}${rel}`; } catch { /* ignore */ }
  });
  if (isMuted()) return;
  ["ui_tap", "dot_place", "plank_lit", "try_again_soft", "bird_hop", "word_complete", "chest_open"].forEach((k) => {
    const spec = CUES[k];
    if (!spec || pool.has(k)) return;
    try {
      const a = new Audio(`${SFX_BASE}${spec[0]}`);
      a.preload = "auto";
      pool.set(k, a);
    } catch { /* ignore */ }
  });
}
