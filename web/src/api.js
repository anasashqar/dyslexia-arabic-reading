// API client: same origin locally, the Modal server when served from Cloudflare Pages.
const MODAL = "https://anasashqar--dyslexia-reading-aligner-alignerworker-endpoint.us-east.modal.run";
export const BASE = location.hostname.endsWith(".pages.dev") ? MODAL : "";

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
  const res = await fetch(`${BASE}${path}`, { method, headers, body: payload });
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
