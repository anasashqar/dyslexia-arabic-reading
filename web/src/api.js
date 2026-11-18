// API client: same origin locally, the Hugging Face Space when served from Cloudflare Pages.
const API_HOST = "https://anasashqar--nabrah-v2-alignerworker-endpoint.us-east.modal.run";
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

export const session = {
  get() {
    try { return JSON.parse(sessionStorage.getItem(KEY) || "null"); } catch { return null; }
  },
  set(v) { sessionStorage.setItem(KEY, JSON.stringify(v)); },
  clear() { sessionStorage.removeItem(KEY); sessionStorage.removeItem(TEACHER_KEY); },
  // Child mode swaps the token; the teacher's session is kept to come back to.
  enterChild(childSession) {
    sessionStorage.setItem(TEACHER_KEY, sessionStorage.getItem(KEY) || "");
    this.set(childSession);
  },
  exitChild() {
    const t = sessionStorage.getItem(TEACHER_KEY);
    if (t) sessionStorage.setItem(KEY, t);
    sessionStorage.removeItem(TEACHER_KEY);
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
  return type.includes("application/json") ? res.json() : res;
}

export const audioUrl = (url) => {
  if (!url) return "";
  const s = session.get();
  const abs = url.startsWith("http") || url.startsWith("data:") ? url : `${BASE}${url}`;
  return url.includes("/api/sessions/") && s ? `${abs}?access_token=${encodeURIComponent(s.token)}` : abs;
};
