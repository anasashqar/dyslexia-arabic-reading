import { useEffect, useRef, useState } from "preact/hooks";

// «وضع سهولة القراءة»: persistent dyslexia-friendly reading comfort controls across the entire platform.
const STORE_KEY = "nabrah.a11y.v1";
const DEFAULTS = { font: false, space: false, warm: false, motion: false };

function loadPrefs() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return { ...DEFAULTS };
    const p = JSON.parse(raw);
    return { font: !!p.font, space: !!p.space, warm: !!p.warm, motion: !!p.motion };
  } catch {
    return { ...DEFAULTS };
  }
}

function applyPrefs(p) {
  if (typeof document === "undefined") return;
  const el = document.documentElement;
  el.dataset.a11yFont = p.font ? "1" : "0";
  el.dataset.a11ySpace = p.space ? "1" : "0";
  el.dataset.a11yWarm = p.warm ? "1" : "0";
  el.dataset.a11yMotion = p.motion ? "1" : "0";
}

export function initReadingA11y() {
  applyPrefs(loadPrefs());
}

const ITEMS = [
  {
    key: "font",
    label: "تكبير الخط",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M5 6h14M12 6v13M9 19h6" />
      </svg>
    ),
  },
  {
    key: "space",
    label: "تباعد الأسطر",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M4 6h16M4 12h16M4 18h16" />
      </svg>
    ),
  },
  {
    key: "warm",
    label: "خلفية مريحة",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.3h6c0-1 .4-1.8 1-2.3A7 7 0 0 0 12 2Z" />
      </svg>
    ),
  },
  {
    key: "motion",
    label: "إيقاف الحركة",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M4 8h7M15 8h5M4 16h5M13 16h7" />
        <circle cx="13" cy="8" r="2.2" />
        <circle cx="11" cy="16" r="2.2" />
      </svg>
    ),
  },
];

export function ReadingA11y({ compact = false }) {
  const [open, setOpen] = useState(false);
  const [prefs, setPrefs] = useState(loadPrefs);
  const [pos, setPos] = useState(null);
  const wrapRef = useRef(null);
  const btnRef = useRef(null);

  useEffect(() => {
    applyPrefs(prefs);
    try { localStorage.setItem(STORE_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
  }, [prefs]);

  const place = () => {
    if (!btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const popW = Math.min(336, window.innerWidth - 24);
    const left = Math.max(12, Math.min(window.innerWidth - popW - 12, r.left + r.width / 2 - popW / 2));
    const top = Math.min(window.innerHeight - 310, r.bottom + 10);
    setPos({ top: Math.max(12, top), left, width: popW });
  };

  useEffect(() => {
    if (!open) return undefined;
    place();
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
    const onResize = () => place();
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  const activeCount = Object.values(prefs).filter(Boolean).length;
  const toggle = (key) => setPrefs((cur) => ({ ...cur, [key]: !cur[key] }));
  const reset = () => setPrefs({ ...DEFAULTS });

  return (
    <div class="a11y-wrap" ref={wrapRef}>
      <button
        ref={btnRef}
        type="button"
        class={`a11y-btn ${compact ? "sm" : ""} ${open || activeCount > 0 ? "on" : ""}`}
        aria-label="وضع سهولة القراءة"
        aria-expanded={open}
        aria-haspopup="dialog"
        title="وضع سهولة القراءة"
        onClick={() => setOpen((v) => !v)}
      >
        <span class="a11y-t" aria-hidden="true">T</span>
        {activeCount > 0 && <span class="a11y-dot" aria-hidden="true" />}
      </button>

      {open && pos && (
        <div
          class="a11y-pop"
          role="dialog"
          aria-label="وضع سهولة القراءة"
          style={`top:${pos.top}px;left:${pos.left}px;width:${pos.width}px`}
        >
          <div class="a11y-head">
            <h3>وضع سهولة القراءة</h3>
            <button type="button" class="a11y-x" aria-label="إغلاق" onClick={() => setOpen(false)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </div>

          <div class="a11y-list">
            {ITEMS.map((item) => {
              const on = !!prefs[item.key];
              return (
                <button
                  type="button"
                  key={item.key}
                  role="switch"
                  aria-checked={on}
                  class={`a11y-row ${on ? "on" : ""}`}
                  onClick={() => toggle(item.key)}
                >
                  <span class="a11y-ic">{item.icon}</span>
                  <span class="a11y-lbl">{item.label}</span>
                  <span class={`a11y-sw ${on ? "on" : ""}`} aria-hidden="true"><i /></span>
                </button>
              );
            })}
          </div>

          {activeCount > 0 && (
            <div class="a11y-foot">
              <button type="button" class="link" onClick={reset}>افتراضي</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
