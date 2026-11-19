import { useEffect, useState } from "preact/hooks";
import { api, session } from "./api.js";

const PATHS = {
  mic: '<path d="M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v4"/>',
  spk: '<path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  chk: '<path d="m5 12 5 5 9-10"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  play: '<path d="M8 5v14l11-7L8 5Z"/>', lines: '<path d="M4 7h16M4 12h16M4 17h10"/>', next: '<path d="m15 6-6 6 6 6"/>',
  dots: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  home: '<path d="M4 11 12 4l8 7v9H4v-9Z"/><path d="M10 20v-6h4v6"/>',
  user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  warn: '<path d="M12 4 3 20h18L12 4Z"/><path d="M12 10v4M12 17h.01"/>',
  minus: '<path d="M5 12h14"/>',
  grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
};
export const Icon = ({ n, s = 22 }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: PATHS[n] }} />
);

export const Art = ({ n, w, cls = "" }) => <img src={`/static/art/${n}.svg`} width={w} alt="" class={cls} />;

export function Fold({ label, children }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button class="link" onClick={() => setOpen(!open)} aria-expanded={open}>{label} <Icon n="down" s={16} /></button>
      {open && <div style="margin-top:6px">{children}</div>}
    </div>
  );
}

// Toast: one short line, auto-hides.
let pushToast = () => {};
export const toast = (msg, err = false) => pushToast({ msg, err });
export const ok = (msg) => pushToast({ msg, err: false, check: true });
export function Toaster() {
  const [t, setT] = useState(null);
  useEffect(() => { pushToast = (v) => { setT(v); setTimeout(() => setT(null), 2400); }; }, []);
  return t ? <div class={`toast ${t.err ? "err" : ""}`} role={t.err ? "alert" : "status"}>{t.check && <Icon n="chk" s={16} />} {t.msg}</div> : null;
}

export const fmtDate = (ts) => new Date(ts * 1000).toLocaleDateString("ar", { day: "numeric", month: "numeric" });

export function Spark({ values }) {
  const v = values.filter((x) => x != null);
  if (v.length === 0) return <div class="spark" aria-hidden="true" />;
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
  const X = (i) => (v.length === 1 ? 100 : 200 - (i / (v.length - 1)) * 200);  // RTL: the oldest session is on the right
  const Y = (x) => (v.length === 1 || hi === lo ? 30 : 52 - ((x - lo) / span) * 44);
  const pts = v.map((x, i) => `${X(i)},${Y(x)}`).join(" ");
  return (
    <svg class="spark" viewBox="0 0 200 60" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 52H200M0 8H200" stroke="var(--line)" stroke-width="1" fill="none" vector-effect="non-scaling-stroke" />
      {v.length > 1 && <polyline points={pts} stroke="var(--green)" stroke-width="3" fill="none" stroke-linejoin="round" vector-effect="non-scaling-stroke" />}
      {v.length === 1 && <line x1="92" x2="108" y1="30" y2="30" stroke="var(--green)" stroke-width="5" stroke-linecap="round" vector-effect="non-scaling-stroke" />}
    </svg>
  );
}

export const STAGE = {
  analyzed: ["يحتاج قرارك", "a"], reviewed: ["بانتظار الإسناد", "m"], assigned: ["تدريب مسند", "p"],
  practiced: ["بانتظار إعادة القراءة", "m"], done: ["مكتملة", ""],
};

export const ERR = {
  phonetic_substitution: "إبدال صوتي", visual_dot_substitution: "نقاط متشابهة", letter_transposition: "تبديل مواضع",
  vowel_length_or_diacritic: "حركات ومدود", vowel_migration: "حركات ومدود", morphological_substitution: "صرفي",
  omission: "حذف", intra_word_omission: "حذف", hesitation_or_self_correction: "تردد", hesitation_pause: "تردد",
  lexical_or_guessing_substitution: "استبدال كلمة", decoding_substitution: "فك الترميز",
  intra_word_addition: "إضافة", unclear_pronunciation: "غير واضح",
};

// Unified error codes (8): the label the teacher sees and can correct. Older sessions fall back to their error type.
export const CODE = {
  hesitation: "تردد", omission: "حذف", self_correction: "تصحيح ذاتي", substitution: "إبدال",
  repetition: "تكرار", insertion: "إضافة", reversal: "تبديل مواضع", unclear: "غير واضح",
};
export const CODES = Object.keys(CODE);
const TYPE_CODE = {
  omission: "omission", intra_word_omission: "omission", intra_word_addition: "insertion", hesitation_pause: "hesitation",
  hesitation_or_self_correction: "self_correction", letter_transposition: "reversal", vowel_migration: "reversal",
  unclear_pronunciation: "unclear",
};
export const codeOf = (d) => d.code || TYPE_CODE[d.error_type] || "substitution";

// Letter-sound grid: the teacher's verdict wins, otherwise the system's (an unmeasured letter is not "correct").
export const letterUnread = (it) => it.status === "unread";
export const letterErr = (it) => (it.teacher && it.teacher.error != null ? it.teacher.error : !letterUnread(it) && it.ok !== true);
export const letterCode = (it) => (it.teacher && it.teacher.code) || it.code || "unclear";

// Short names for the six skills (the long titles are in the plan card's tooltip)
export const SKILL = {
  phonetic_emphatics: "تمييز الأصوات", vowel_diacritics: "الحركات والمدود", visual_dots: "النقاط والرسم",
  morphological_structure: "الصرف", omission_tracking: "الحذف والإضافة", fluency_hesitation: "الطلاقة",
};
export const KIND = { reading: "قراءة نص", letters: "الحروف" };
export const DECISION = { continue: "استمر", change: "غيّر", refer: "أحِل لمختص" };
// Status tag of a session row (profile list): the same words as the result page
export const rowStatus = (r) => {
  if (r.type === "letters") {
    if (r.stage === "assigned") return ["بانتظار الطفل", "m"];
    if (r.incomplete) return ["ناقصة", "a"];
    return r.pending ? [`يحتاج مراجعتك ${r.pending}`, "a"] : ["راجعتها", ""];
  }
  if (r.stage === "analyzed" || r.pending) return [r.pending ? `يحتاج مراجعتك ${r.pending}` : "يحتاج مراجعتك", "a"];
  return r.stage === "reviewed" ? ["راجعتها", ""] : (STAGE[r.stage] || ["", "m"]);
};
export const num = (n) => Number(n).toLocaleString("ar");

export const BAND = { high: "ثقة عالية", medium: "ثقة متوسطة", low: "ثقة منخفضة" };

export const opsText = (ops) => (ops || []).map((o) => o.op === "del" ? `حذف ${o.exp}` : o.op === "ins" ? `إضافة ${o.obs}` : `${o.exp} ← ${o.obs}`).join("، ");

export function speak(text) {
  try {
    if (!("speechSynthesis" in window)) return false;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "ar-SA"; u.rate = 0.85;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
    return true;
  } catch { return false; }
}

export const go = (path) => { location.hash = `#/${path}`; };

// Button for async actions: shows a spinner, blocks double submit.
export function Btn({ onClick, children, class: cls = "", disabled, ...rest }) {
  const [busy, setBusy] = useState(false);
  const click = async (e) => {
    if (busy) return;
    setBusy(true);
    try { await onClick(e); } finally { setBusy(false); }
  };
  return <button {...rest} class={`btn ${cls}`} disabled={disabled || busy} aria-busy={busy} onClick={click}>{busy && <span class="spin" aria-hidden="true" />}{children}</button>;
}

// Destructive action: first press asks, second press (within 3s) does it.
export function ConfirmBtn({ onConfirm, children, confirmLabel = "تأكيد؟", class: cls = "link" }) {
  const [ask, setAsk] = useState(false);
  useEffect(() => { if (!ask) return; const t = setTimeout(() => setAsk(false), 3000); return () => clearTimeout(t); }, [ask]);
  return <button class={cls} style={ask ? "color:var(--amber);font-weight:700" : ""} onClick={() => (ask ? (setAsk(false), onConfirm()) : setAsk(true))}>{ask ? confirmLabel : children}</button>;
}

export function useLoad(fn, deps = []) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setErr("");
    fn().then((d) => live && setData(d)).catch((e) => live && setErr(e.message));
    return () => { live = false; };
  }, [...deps, n]);
  return [data, err, () => setN(n + 1)];
}

export const Skeleton = ({ rows = 3 }) => (
  <div style="display:flex;flex-direction:column;gap:10px" aria-hidden="true">{Array.from({ length: rows }).map(() => <div class="skel" />)}</div>
);

export const ErrorBox = ({ msg, retry }) => (msg ? (
  <div class="card row" style="color:var(--amber);border-color:var(--amber)" role="alert"><span>{msg}</span>{retry && <button class="link sp" onClick={retry}>إعادة المحاولة</button>}</div>
) : null);

// ---------- Student names: the name (with a coloured initial) is what the teacher sees; the code is only a tooltip ----------
let NAMES = {};
let OWNER = null;  // the login the cache belongs to: another login (teacher, demo) starts empty
const subs = new Set();
let namesReq = null;
const owner = () => { const t = (session.get() || {}).token || null; if (t !== OWNER) { OWNER = t; NAMES = {}; namesReq = null; } };
export function rememberNames(rows) {
  owner();
  let changed = false;
  (rows || []).forEach((r) => { const n = r.name || ""; if (NAMES[r.code] !== n) { NAMES[r.code] = n; changed = true; } });
  if (changed) subs.forEach((f) => f());
}
const loadNames = () => {
  owner();
  if (!namesReq) namesReq = api("/api/students").then((d) => rememberNames(d.students)).catch(() => { namesReq = null; });
  return namesReq;
};
export function useNames() {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force((x) => x + 1); subs.add(f); return () => subs.delete(f); }, []);
  return NAMES;
}
const codeNo = (code) => { const m = /(\d+)/.exec(code || ""); return m ? Number(m[1]) : null; };
// the name, or «طالب N» (N from the code) when none was given
export const nameOf = (code, name) => { owner(); return name || NAMES[code] || (codeNo(code) != null ? `طالب ${num(codeNo(code))}` : code || ""); };

export function Who({ code, name, size = "", href }) {
  useNames();
  useEffect(() => {
    const s = session.get();
    if (!(code in NAMES) && name === undefined && s && s.role !== "child") loadNames();
  }, [code]);
  const label = nameOf(code, name);
  const named = !!(name || NAMES[code]);
  const ini = named ? [...label][0] : (codeNo(code) != null ? num(codeNo(code)) : "؟");
  const hue = (codeNo(code) != null ? codeNo(code) : [...(code || "")].reduce((a, c) => a + c.charCodeAt(0), 0)) % 6;
  const inner = <><i class="av" data-c={hue} aria-hidden="true">{ini}</i><span class="wn">{label}</span></>;
  return href
    ? <a class={`who ${size}`} href={href} title={`الرمز ${code}`}>{inner}</a>
    : <span class={`who ${size}`} title={`الرمز ${code}`}>{inner}</span>;
}
