// API client: same origin locally, the Hugging Face Space when served from Cloudflare Pages.
const API_HOST = "https://anasashqar-nabrah-api.hf.space";
export const BASE = location.hostname.endsWith(".pages.dev") ? API_HOST : "";

// A sleeping Space needs up to ~2 minutes to wake: until then the proxy answers 502/503/504 or a page without
// CORS headers (a network error in fetch). The remote client waits and retries instead of failing.
const WAKE_MS = 120000;     // keep retrying for this long
const ATTEMPT_MS = 150000;  // one request may run this long (cold analysis included)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (BASE) fetch(`${BASE}/healthz`).catch(() => {}); // wake the server while the user is still signing in

async function fetchRemote(url, init) {
  const t0 = Date.now();
  for (let n = 0; ; n++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ATTEMPT_MS);
    try {
      const res = await fetch(url, { ...init, signal: ctl.signal });
      if (![502, 503, 504].includes(res.status) || Date.now() - t0 > WAKE_MS) return res;
    } catch (e) {
      if (Date.now() - t0 > WAKE_MS) throw e;
    } finally { clearTimeout(timer); }
    await sleep(Math.min(1500 + n * 500, 5000));
  }
}

const KEY = "nabrah.session";
const TEACHER_KEY = "nabrah.teacher";
const CACHE_PREFIX = "nabrah.cache.v1.";
const memCache = new Map();
const inFlight = new Map();
let prefetchedScope = "";

function cacheScope() {
  const s = session.get();
  return s ? `${s.ws || "real"}:${s.email || s.student || "u"}:` : "anon:";
}

export function peekCache(path) {
  const k = cacheScope() + path;
  if (memCache.has(k)) return memCache.get(k);
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + k);
    if (!raw) return null;
    const val = JSON.parse(raw);
    memCache.set(k, val);
    return val;
  } catch { return null; }
}

function writeCache(path, val) {
  const k = cacheScope() + path;
  memCache.set(k, val);
  try { localStorage.setItem(CACHE_PREFIX + k, JSON.stringify(val)); } catch { /* quota */ }
}

export function clearApiCache() {
  memCache.clear();
  inFlight.clear();
  prefetchedScope = "";
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith(CACHE_PREFIX)) localStorage.removeItem(k);
    }
  } catch { /* ignore */ }
}

// Warm up small workspace JSON endpoints once in the background so every tab/profile opens in 0ms.
export function prefetchWorkspace() {
  const s = session.get();
  if (!s || s.role === "child") return;
  const sc = cacheScope();
  if (prefetchedScope === sc) return;
  prefetchedScope = sc;
  const warm = (p) => api(p).catch(() => null);
  Promise.all([warm("/api/students"), warm("/api/decisions"), warm("/api/texts"), warm("/api/disclosure")])
    .then(([stu, dec]) => {
      if (cacheScope() !== sc) return;
      const students = (stu && stu.students) ? stu.students.slice(0, 10) : [];
      const items = (dec && dec.items) ? dec.items.slice(0, 6) : [];
      const urls = [];
      students.forEach((r) => { urls.push(`/api/students/${r.code}/summary`); urls.push(`/api/student/${r.code}`); });
      items.forEach((it) => {
        if (it.type === "letters") urls.push(`/api/probes/letters/${it.session_id}`);
        else if (it.session_id) urls.push(`/api/sessions/${it.session_id}`);
      });
      // Stagger quietly in small batches of 3 so we never block user clicks.
      let idx = 0;
      const next = () => {
        if (cacheScope() !== sc || idx >= urls.length) return;
        const batch = urls.slice(idx, idx + 3);
        idx += 3;
        Promise.all(batch.map(warm)).then(() => setTimeout(next, 120));
      };
      setTimeout(next, 150);
    });
}

const DEMO_FLOW_KEY = "nabrah.demo.flow";
const emitSession = () => { if (typeof window !== "undefined") window.dispatchEvent(new Event("nabrah:session")); };

export const session = {
  get() {
    try { return JSON.parse(sessionStorage.getItem(KEY) || "null"); } catch { return null; }
  },
  teacher() {
    try { return JSON.parse(sessionStorage.getItem(TEACHER_KEY) || "null"); } catch { return null; }
  },
  set(v) { clearApiCache(); sessionStorage.setItem(KEY, JSON.stringify(v)); emitSession(); },
  clear() {
    clearApiCache();
    sessionStorage.removeItem(KEY);
    sessionStorage.removeItem(TEACHER_KEY);
    sessionStorage.removeItem(DEMO_FLOW_KEY);
    emitSession();
  },
  // Child mode swaps the token; the teacher's session is kept to come back to.
  enterChild(childSession) {
    sessionStorage.setItem(TEACHER_KEY, sessionStorage.getItem(KEY) || "");
    this.set(childSession);
  },
  exitChild() {
    const t = sessionStorage.getItem(TEACHER_KEY);
    if (t) sessionStorage.setItem(KEY, t);
    sessionStorage.removeItem(TEACHER_KEY);
    clearApiCache();
    emitSession();
  },
};

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

export async function api(path, { method = "GET", body, form, token } = {}) {
  const s = session.get();
  const headers = {};
  const bearer = token ?? (s && s.token);
  if (bearer) headers.Authorization = `Bearer ${bearer}`;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) { headers["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
  const init = { method, headers, body: payload };
  const isGet = method === "GET" && !form;
  const flightKey = isGet ? (cacheScope() + path) : null;
  if (flightKey && inFlight.has(flightKey)) return inFlight.get(flightKey);

  const run = (async () => {
    try {
      const res = BASE ? await fetchRemote(`${BASE}${path}`, init) : await fetch(path, init);
      if (res.status === 401) onUnauthorized();
      if (!res.ok) {
        let detail = "تعذّر تنفيذ الطلب";
        try { detail = (await res.json()).detail || detail; } catch { /* keep default */ }
        const err = new Error(typeof detail === "string" ? detail : "تعذّر تنفيذ الطلب");
        err.status = res.status;
        throw err;
      }
      const type = res.headers.get("content-type") || "";
      const out = type.includes("application/json") ? await res.json() : res;
      if (isGet && type.includes("application/json")) writeCache(path, out);
      if (!isGet) {
        // Keep stale cache for instant rendering; quietly refresh core lists in background.
        prefetchedScope = "";
      }
      return out;
    } catch (e) {
      if (isGet && !e.status) {
        const cached = peekCache(path);
        if (cached !== null) return cached;
      }
      throw e;
    } finally {
      if (flightKey) inFlight.delete(flightKey);
    }
  })();

  if (flightKey) inFlight.set(flightKey, run);
  return run;
}

export const audioUrl = (url) => {
  if (!url) return "";
  const s = session.get();
  const abs = url.startsWith("http") || url.startsWith("data:") ? url : `${BASE}${url}`;
  return url.includes("/api/sessions/") && s ? `${abs}?access_token=${encodeURIComponent(s.token)}` : abs;
};
