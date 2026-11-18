import { useEffect, useState } from "preact/hooks";

const PATHS = {
  mic: '<path d="M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v4"/>',
  spk: '<path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  chk: '<path d="m5 12 5 5 9-10"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  play: '<path d="M8 5v14l11-7L8 5Z"/>', lines: '<path d="M4 7h16M4 12h16M4 17h10"/>', next: '<path d="m15 6-6 6 6 6"/>',
  dots: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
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
export function Toaster() {
  const [t, setT] = useState(null);
  useEffect(() => { pushToast = (v) => { setT(v); setTimeout(() => setT(null), 2400); }; }, []);
  return t ? <div class={`toast ${t.err ? "err" : ""}`} role="status">{t.msg}</div> : null;
}

export const fmtDate = (ts) => new Date(ts * 1000).toLocaleDateString("ar", { day: "numeric", month: "numeric" });

export function Spark({ values }) {
  const v = values.filter((x) => x != null);
  if (v.length < 2) return <div class="muted" style="min-height:60px;display:flex;align-items:center">جلسة واحدة فقط</div>;
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
  const pts = v.map((x, i) => `${(i / (v.length - 1)) * 200},${52 - ((x - lo) / span) * 44}`).join(" ");
  return (
    <svg class="spark" viewBox="0 0 200 60" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 52H200M0 30H200M0 8H200" stroke="var(--line)" stroke-width="1" fill="none" />
      <polyline points={pts} stroke="var(--green)" stroke-width="3" fill="none" stroke-linejoin="round" />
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
};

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
