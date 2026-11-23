import { useEffect, useRef, useState } from "preact/hooks";
import { api, session } from "../../lib/api.js";
import { Art, Btn, Icon, toast } from "../../components/ui.jsx";
import { ReadingA11y } from "../../components/a11y.jsx";

const STAGES = [
  { id: "read", num: "01", label: "قراءة", img: "/static/art/landing/stage-read.webp", alt: "شاشة قراءة الطالب" },
  { id: "confirm", num: "02", label: "تأكيد", img: "/static/art/landing/stage-confirm.webp", alt: "شاشة مراجعة المعلم" },
  { id: "bridge", num: "03", label: "جسر نبرة", img: "/static/art/landing/stage-bridge.webp", alt: "لعبة جسر نبرة" },
  { id: "impact", num: "04", label: "الأثر", img: "/static/art/landing/stage-impact.webp", alt: "تقرير قياس الأثر" },
];

const NAV_SECTIONS = [
  ["nb-hero", "العرض"],
  ["nb-index", "المسار"],
  ["nb-science", "الأساس"],
];

const INDEX_ITEMS = [
  { num: "01", title: "تحليل صوتي", meta: "محاذاة · تردد · أصوات أطفال" },
  { num: "02", title: "جسر نبرة", meta: "10 ألواح · 201 مفردة ناطقة" },
  { num: "03", title: "مكتبة وأثر", meta: "18 نصاً · إعادة قراءة" },
];

const SCIENCE_ITEMS = [
  ["MTSS / RTI", "مجموعات الدعم"],
  ["BDA", "عرض هادئ"],
  ["BKT", "تتبع الإتقان"],
  ["EGRA", "قراءة وفهم"],
];

export default function Login({ onDone, signedIn = false }) {
  const slot = useRef(null);
  const rootRef = useRef(null);
  const navRef = useRef(null);
  const indRef = useRef(null);

  const [cfg, setCfg] = useState(null);
  const [stageIdx, setStageIdx] = useState(0);
  const [manual, setManual] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [scrollPct, setScrollPct] = useState(0);
  const [activeSec, setActiveSec] = useState("nb-hero");

  const finish = (r) => { session.set(r); onDone(); };
  const google = async (credential) => {
    try { finish(await api("/api/login/google", { method: "POST", body: { credential } })); }
    catch (e) { toast(e.message, true); }
  };
  const demo = async () => {
    try { finish(await api("/api/login/demo", { method: "POST", body: {} })); }
    catch (e) { toast(e.message, true); }
  };

  useEffect(() => { if (!signedIn) api("/api/config").then(setCfg).catch(() => setCfg({ login_enabled: false })); }, [signedIn]);
  useEffect(() => {
    if (signedIn || !cfg || !cfg.google_client_id) return;
    const init = () => {
      window.google.accounts.id.initialize({ client_id: cfg.google_client_id, callback: (r) => google(r.credential) });
      window.google.accounts.id.renderButton(slot.current, { theme: "outline", size: "large", text: "signin_with", locale: "ar", width: 260 });
    };
    if (window.google && window.google.accounts) return init();
    const sc = document.createElement("script");
    sc.src = "https://accounts.google.com/gsi/client"; sc.async = true; sc.onload = init;
    document.head.appendChild(sc);
  }, [cfg]);

  useEffect(() => {
    if (manual) return undefined;
    const id = setInterval(() => {
      if (document.documentElement.dataset.a11yMotion === "1") return;
      setStageIdx((n) => (n + 1) % STAGES.length);
    }, 4500);
    return () => clearInterval(id);
  }, [manual]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    const scroller = root.closest(".land-shell") || window;

    const getScroll = () => {
      if (scroller === window) {
        const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        return { y: window.scrollY, pct: Math.min(1, Math.max(0, window.scrollY / max)) };
      }
      const max = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
      return { y: scroller.scrollTop, pct: Math.min(1, Math.max(0, scroller.scrollTop / max)) };
    };

    const onScroll = () => {
      const { y, pct } = getScroll();
      setScrolled(y > 14);
      setScrollPct(pct);
      let current = "nb-hero";
      const vh = scroller === window ? window.innerHeight : scroller.clientHeight;
      for (const [id] of NAV_SECTIONS) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= vh * 0.45) current = id;
      }
      setActiveSec(current);
    };

    onScroll();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);

    const rvEls = [...root.querySelectorAll("[data-rv]")];
    let io;
    if ("IntersectionObserver" in window) {
      io = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) entry.target.classList.add("in");
          });
        },
        { root: scroller === window ? null : scroller, threshold: 0.12 }
      );
      rvEls.forEach((el) => io.observe(el));
    } else {
      rvEls.forEach((el) => el.classList.add("in"));
    }

    return () => {
      scroller.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (io) io.disconnect();
    };
  }, []);

  useEffect(() => {
    const nav = navRef.current;
    const ind = indRef.current;
    if (!nav || !ind) return undefined;

    const place = () => {
      const activeBtn = nav.querySelector(`[data-sec-btn="${activeSec}"]`);
      if (!activeBtn) { ind.style.opacity = "0"; return; }
      const nr = nav.getBoundingClientRect();
      const br = activeBtn.getBoundingClientRect();
      if (!br.width) return;
      ind.style.opacity = "1";
      ind.style.width = `${br.width}px`;
      ind.style.transform = `translateX(${br.left - nr.left}px)`;
    };

    place();
    const raf = requestAnimationFrame(place);
    let alive = true;
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => { if (alive) place(); });
    }
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(place) : null;
    if (ro) ro.observe(nav);
    window.addEventListener("resize", place);

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      if (ro) ro.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [activeSec, scrolled]);

  const scrollToId = (id) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const hasGoogle = !!(cfg && cfg.google_client_id);

  return (
    <div class="land" ref={rootRef}>
      <div class="nb-scroll-prog" style={`transform:scaleX(${scrollPct.toFixed(3)})`} aria-hidden="true" />

      <header class={`land-top ${scrolled ? "scrolled" : ""}`}>
        <div class="land-top-in">
          <a class="land-brand" href="#/landing" aria-label="نبرة">
            <Art n="logo-mark" w={36} cls="land-logo-img" />
            <span class="land-brand-txt">
              <b>نبرة</b>
              <small>القراءة العربية</small>
            </span>
          </a>

          <nav class="land-nav" ref={navRef} aria-label="أقسام البوابة">
            <span class="land-nav-ind" ref={indRef} aria-hidden="true" />
            {NAV_SECTIONS.map(([id, lbl]) => (
              <button
                key={id}
                type="button"
                data-sec-btn={id}
                class={`land-nav-link ${activeSec === id ? "on" : ""}`}
                onClick={() => scrollToId(id)}
              >
                {lbl}
              </button>
            ))}
            <a class="land-nav-link" href="#/disclosure">التقنيات والنماذج</a>
          </nav>

          <div class="land-top-acts">
            <ReadingA11y />
            {signedIn ? (
              <a class="btn g sm" href="#/home"><Icon n="home" s={16} /> لوحة المعلم</a>
            ) : (
              <Btn class="g sm" onClick={demo}>دخول</Btn>
            )}
          </div>
        </div>
      </header>

      <main class="land-wrap">
        {/* Open-Canvas Editorial Hero + Real App Showcase */}
        <section class="nb-ed-hero" id="nb-hero" aria-label="نبرة">
          <div class="nb-ed-top">
            <div class="nb-ed-eyebrow nb-enter" style="--d:0ms">
              مسابقة الابتكار · الجمعية الكويتية للدسلكسيا · ADC 2026
            </div>

            <h1 class="nb-enter" style="--d:70ms">
              من صوت الطالب إلى <em>تدريب مخصّص</em>
            </h1>

            <div class="nb-ed-acts nb-enter" style="--d:140ms">
              {signedIn ? (
                <a class="btn g lg nb-cta-main" href="#/home"><Icon n="home" s={20} /> لوحة المعلم</a>
              ) : (
                <>
                  <Btn class="g lg nb-cta-main" onClick={demo}>
                    <Icon n="play" s={20} /> ابدأ التجربة
                  </Btn>
                  {hasGoogle && <div class="land-google-slot" ref={slot} />}
                </>
              )}
              <a class="btn lg nb-cta-sec" href="#/disclosure">التقنيات والنماذج</a>
            </div>
          </div>

          {/* Real Live-App Showcase (Actual Nabrah Screens, Zero Fake Toy Cards) */}
          <div class="nb-showcase nb-enter" style="--d:210ms">
            <div class="nb-sc-tabs" role="tablist" aria-label="مراحل المنصة">
              {STAGES.map((st, idx) => (
                <button
                  key={st.id}
                  type="button"
                  role="tab"
                  aria-selected={stageIdx === idx}
                  class={`nb-sc-tab ${stageIdx === idx ? "on" : ""} ${!manual && stageIdx === idx ? "auto" : ""}`}
                  onClick={() => { setManual(true); setStageIdx(idx); }}
                >
                  <span class="nb-sc-num" dir="ltr">{st.num}</span>
                  <span>{st.label}</span>
                </button>
              ))}
            </div>

            <div class="nb-sc-stage">
              {STAGES.map((st, idx) => (
                <img
                  key={st.id}
                  src={st.img}
                  alt={st.alt}
                  width="1200"
                  height="675"
                  loading={idx === 0 ? "eager" : "lazy"}
                  decoding="async"
                  class={`nb-sc-img ${stageIdx === idx ? "on" : ""}`}
                />
              ))}
            </div>
          </div>
        </section>

        {/* Open Architectural Index — Zero Cards, Hairline Dividers Only */}
        <section class="nb-ledger" id="nb-index" aria-label="المسار" data-rv>
          <div class="nb-ledger-grid">
            {INDEX_ITEMS.map((item) => (
              <div class="nb-ledger-col" key={item.num}>
                <span class="nb-ledger-num" dir="ltr">{item.num}</span>
                <h2>{item.title}</h2>
                <span class="nb-ledger-meta">{item.meta}</span>
              </div>
            ))}
          </div>
        </section>

        {/* Scientific Basis Hairline Strip — Zero Cards */}
        <section class="nb-sci-band" id="nb-science" aria-label="الأساس العلمي" data-rv>
          <span class="nb-sci-label">الأساس العلمي</span>
          <div class="nb-sci-row">
            {SCIENCE_ITEMS.map(([code, lbl]) => (
              <div class="nb-sci-col" key={code}>
                <b dir="ltr">{code}</b>
                <span>{lbl}</span>
              </div>
            ))}
          </div>
        </section>

        {/* Open Hairline Footer — Zero Box */}
        <footer class="nb-ed-foot" data-rv>
          <div class="nb-ed-foot-id">
            <Art n="logo-mark" w={30} />
            <b>نبرة</b>
            <span class="nb-ed-sep" aria-hidden="true">·</span>
            <span>الجمعية الكويتية للدسلكسيا · ADC 2026</span>
          </div>
          <div class="nb-ed-foot-acts">
            <a class="link" href="#/disclosure">التقنيات والنماذج</a>
            {signedIn ? (
              <a class="btn g sm" href="#/home">لوحة المعلم</a>
            ) : (
              <Btn class="g sm" onClick={demo}>دخول</Btn>
            )}
          </div>
        </footer>
      </main>
    </div>
  );
}
