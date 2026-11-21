import { useEffect, useRef, useState } from "preact/hooks";
import { api, peekCache, session } from "./api.js";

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
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  warn: '<path d="M12 4 3 20h18L12 4Z"/><path d="M12 10v4M12 17h.01"/>',
  minus: '<path d="M5 12h14"/>',
  out: '<path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5M15 8l4 4-4 4M19 12H9"/>',
  shield: '<path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6l-7-3Z"/><path d="m9 12 2 2 4-4"/>',
  grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
  pencil: '<path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6"/>',
};
export const Icon = ({ n, s = 20 }) => (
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

// Toast: one short line, cancels any prior timer before auto-hiding.
let pushToast = () => {};
export const toast = (msg, err = false) => pushToast({ msg, err });
export const ok = (msg) => pushToast({ msg, err: false, check: true });
export function Toaster() {
  const [t, setT] = useState(null);
  const timer = useRef(null);
  useEffect(() => {
    pushToast = (v) => {
      setT(v);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setT(null), 2400);
    };
    return () => clearTimeout(timer.current);
  }, []);
  return t ? <div class={`toast ${t.err ? "err" : ""}`} role={t.err ? "alert" : "status"}>{t.check && <Icon n="chk" s={16} />} {t.msg}</div> : null;
}

export const fmtDate = (ts) => {
  if (!ts) return "—";
  const d = new Date(ts * 1000);
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
};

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

// Unified error codes (8): the label the teacher sees and can correct.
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

// Letter-sound grid: teacher verdict wins, otherwise system's (unread is not "correct").
export const letterUnread = (it) => it.status === "unread";
export const letterErr = (it) => (it.teacher && it.teacher.error != null ? it.teacher.error : !letterUnread(it) && it.ok !== true);
export const letterCode = (it) => (it.teacher && it.teacher.code) || it.code || "unclear";

export const SKILL = {
  phonetic_emphatics: "تمييز الأصوات", vowel_diacritics: "الحركات والمدود", visual_dots: "النقاط والرسم",
  morphological_structure: "الصرف", omission_tracking: "الحذف والإضافة", fluency_hesitation: "الطلاقة",
};
export const KIND = { reading: "قراءة نص", letters: "الحروف" };
export const DECISION = { continue: "استمر بالتدريب", change: "عدّل الخطة", refer: "إحالة لمختص" };

export const rowStatus = (r) => {
  if (r.type === "letters") {
    if (r.stage === "assigned") return ["بانتظار الطفل", "m"];
    if (r.incomplete) return ["ناقصة", "a"];
    return r.pending ? [`يحتاج مراجعتك ${r.pending}`, "a"] : ["راجعتها", ""];
  }
  if (r.stage === "analyzed" || r.pending) return [r.pending ? `يحتاج مراجعتك ${r.pending}` : "يحتاج مراجعتك", "a"];
  return r.stage === "reviewed" ? ["راجعتها", ""] : (STAGE[r.stage] || ["", "m"]);
};

// Consistent Latin numerals across the entire UI (matches dates, percentages, and scores cleanly).
export const num = (n) => String(Number(n));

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

// Destructive action: first press asks (with explicit × cancel + Escape), second press confirms.
export function ConfirmBtn({ onConfirm, children, confirmLabel = "تأكيد؟", class: cls = "link" }) {
  const [ask, setAsk] = useState(false);
  const label = String(confirmLabel).replace(/\?/g, "؟");
  useEffect(() => {
    if (!ask) return undefined;
    const t = setTimeout(() => setAsk(false), 5000);
    const onKey = (e) => { if (e.key === "Escape") setAsk(false); };
    window.addEventListener("keydown", onKey);
    return () => { clearTimeout(t); window.removeEventListener("keydown", onKey); };
  }, [ask]);
  if (!ask) {
    return <button type="button" class={cls} onClick={() => setAsk(true)}>{children}</button>;
  }
  return (
    <span class="confirm-pair">
      <button type="button" class={`${cls} confirm-go`} onClick={() => { setAsk(false); onConfirm(); }}>{label}</button>
      <button type="button" class="confirm-x" aria-label="إلغاء" title="إلغاء" onClick={() => setAsk(false)}>×</button>
    </span>
  );
}

export function useLoad(fnOrPath, deps = []) {
  const isPath = typeof fnOrPath === "string";
  const initial = isPath ? peekCache(fnOrPath) : null;
  const [data, setData] = useState(initial);
  const [err, setErr] = useState("");
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setErr("");
    if (isPath) {
      const cached = peekCache(fnOrPath);
      if (cached !== null) setData(cached);
    }
    const req = isPath ? api(fnOrPath) : fnOrPath();
    req.then((d) => live && setData(d)).catch((e) => {
      if (!live) return;
      if (!isPath || peekCache(fnOrPath) === null) setErr(e.message);
    });
    return () => { live = false; };
  }, [...deps, isPath ? fnOrPath : "", n]);
  return [data, err, () => setN((x) => x + 1)];
}

export const Skeleton = ({ rows = 3 }) => (
  <div style="display:flex;flex-direction:column;gap:10px" aria-hidden="true">{Array.from({ length: rows }).map(() => <div class="skel" />)}</div>
);

export const ErrorBox = ({ msg, retry }) => (msg ? (
  <div class="card row" style="color:var(--amber);border-color:var(--amber)" role="alert"><span>{msg}</span>{retry && <button class="link sp" onClick={retry}>إعادة المحاولة</button>}</div>
) : null);

// ---------- Student names ----------
let NAMES = {};
let OWNER = null;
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
