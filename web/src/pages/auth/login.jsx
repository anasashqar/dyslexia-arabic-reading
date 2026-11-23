import { useEffect, useRef, useState } from "preact/hooks";
import { api, session } from "../../lib/api.js";
import { Art, Btn, Icon, toast } from "../../components/ui.jsx";
import { ReadingA11y } from "../../components/a11y.jsx";

const STAGES = [
  { id: "read", num: "1", label: "قراءة" },
  { id: "confirm", num: "2", label: "تأكيد" },
  { id: "bridge", num: "3", label: "تدريب" },
  { id: "transfer", num: "4", label: "الأثر" },
];

const NAV_SECTIONS = [
  ["nb-hero", "المسار"],
  ["nb-pillars", "المنصة"],
  ["nb-science", "الأساس"],
];

function StageVisual({ stage }) {
  if (stage === "read") {
    return (
      <div class="nb-stage-body" key="read">
        <div class="nb-st-ruler">
          <div class="nb-st-line cur">
            ذَهَبَ <span class="m-f">سَالِمٌ</span> إِلَى <span class="m-k">الْمَدْرَسَةِ</span>
          </div>
        </div>
        <div class="nb-st-wave">
          <span class="nb-st-rec" aria-hidden="true"><Icon n="mic" s={15} /></span>
          <span class="nb-bars">
            <i style="--h:38%" /><i style="--h:78%" /><i style="--h:94%" /><i style="--h:56%" />
            <i style="--h:88%" /><i style="--h:44%" /><i style="--h:76%" /><i style="--h:62%" />
            <i style="--h:34%" /><i style="--h:84%" /><i style="--h:50%" /><i style="--h:32%" />
          </span>
        </div>
      </div>
    );
  }

  if (stage === "confirm") {
    return (
      <div class="nb-stage-body" key="confirm">
        <div class="nb-st-chips">
          <span class="sc">سالم</span>
          <span class="sc">إلى</span>
          <span class="sc flag sel">المدرسة</span>
          <span class="sc flag">كتاب</span>
        </div>
        <div class="nb-st-panel">
          <div class="nb-st-word">
            <b>الْمَدْرَسَة</b>
          </div>
          <div class="nb-st-acts">
            <span class="nb-st-play pulse-soft"><Icon n="play" s={13} /> اسمع</span>
            <span class="nb-st-v err tap-demo"><Icon n="x" s={13} /> خطأ</span>
            <span class="nb-st-v ok"><Icon n="chk" s={13} /> سليم</span>
          </div>
        </div>
      </div>
    );
  }

  if (stage === "bridge") {
    return (
      <div class="nb-stage-body" key="bridge">
        <div class="nb-mini-b solo">
          <small>جسر نبرة</small>
          <b>كِ<i class="slot pop-in">ت</i>اب</b>
          <div class="nb-mini-o">
            <span>ب</span>
            <span class="hit pop-in">ت</span>
            <span>ث</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div class="nb-stage-body" key="transfer">
      <div class="nb-st-metrics two">
        <div class="nb-st-m pop-in" style="--dl:0ms">
          <small>الأخطاء</small>
          <b>2 ← 0</b>
        </div>
        <div class="nb-st-m pop-in" style="--dl:100ms">
          <small>السرعة</small>
          <b>54 ← 62</b>
        </div>
      </div>
      <div class="nb-st-tr-words">
        <span class="tw ok pop-in" style="--dl:180ms"><Icon n="chk" s={12} /> شَجَرَةٌ</span>
        <span class="tw ok pop-in" style="--dl:260ms"><Icon n="chk" s={12} /> مَلْعَبٌ</span>
        <span class="tw pop-in" style="--dl:340ms"><Icon n="x" s={12} /> مَطْبَخٌ</span>
      </div>
    </div>
  );
}

export default function Login({ onDone, signedIn = false }) {
  const slot = useRef(null);
  const rootRef = useRef(null);
  const navRef = useRef(null);
  const indRef = useRef(null);

  const [cfg, setCfg] = useState(null);
  const [stageIdx, setStageIdx] = useState(1);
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

  // Auto-cycle the 4-stage interactive Nabrah loop unless paused by user or «إيقاف الحركة»
  useEffect(() => {
    if (manual) return undefined;
    const id = setInterval(() => {
      if (document.documentElement.dataset.a11yMotion === "1") return;
      setStageIdx((n) => (n + 1) % STAGES.length);
    }, 4200);
    return () => clearInterval(id);
  }, [manual]);

  // Scroll-reactive morphing header, top progress bar, active nav tracking & scroll-reveal observer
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
        if (el && el.getBoundingClientRect().top <= vh * 0.42) current = id;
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

  // Pixel-exact RTL-safe sliding indicator using getBoundingClientRect + font-ready + ResizeObserver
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
            <Art n="logo-mark" w={38} cls="land-logo-img" />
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
        <section class="nb-hero" id="nb-hero" aria-label="نبرة">
          <div class="nb-hero-grid">
            <div class="nb-hero-copy">
              <div class="nb-award-chip nb-enter" style="--d:0ms">
                <i aria-hidden="true" />
                <span>مسابقة الابتكار · ADC 2026</span>
              </div>

              <h1 class="nb-enter" style="--d:80ms">
                من صوت الطالب إلى <em>تدريب مخصّص</em>
              </h1>

              <div class="nb-hero-acts nb-enter" style="--d:160ms">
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

              <div class="nb-hero-stats nb-enter" style="--d:240ms">
                <div><b>18</b><span>نصاً</span></div>
                <div><b>10</b><span>ألواح</span></div>
                <div><b>201</b><span>مفردة</span></div>
              </div>
            </div>

            <div class="nb-stage-card nb-enter" style="--d:140ms" aria-label="مسار نبرة">
              <div class="nb-stage-tabs" role="tablist" aria-label="المراحل">
                {STAGES.map((st, idx) => (
                  <button
                    key={st.id}
                    type="button"
                    role="tab"
                    aria-selected={stageIdx === idx}
                    class={`nb-st-tab ${stageIdx === idx ? "on" : ""} ${!manual && stageIdx === idx ? "auto" : ""}`}
                    onClick={() => { setManual(true); setStageIdx(idx); }}
                  >
                    <i>{st.num}</i>
                    <span>{st.label}</span>
                  </button>
                ))}
              </div>
              <StageVisual stage={STAGES[stageIdx].id} />
            </div>
          </div>
        </section>

        <section class="nb-sec" id="nb-pillars" aria-labelledby="nb-pillars-h">
          <div class="nb-sec-head" data-rv>
            <h2 id="nb-pillars-h">المنصة</h2>
          </div>

          <div class="nb-pillars-grid">
            <article class="nb-pillar" data-rv style="--rd:0ms">
              <div class="nb-pillar-vis v-ai" aria-hidden="true">
                <div class="pv-row">
                  <span class="pv-pill g">محاذاة</span>
                  <span class="pv-pill p">تردد</span>
                </div>
                <div class="pv-meter">
                  <span dir="ltr">gop</span>
                  <b dir="ltr">-3.2</b>
                </div>
                <div class="pv-track"><i /></div>
              </div>
              <h3>تحليل صوتي</h3>
            </article>

            <article class="nb-pillar" data-rv style="--rd:100ms">
              <div class="nb-pillar-vis v-bridge" aria-hidden="true">
                <div class="pv-tags">
                  <span>الشمس والقمر</span>
                  <span>النقاط</span>
                  <span>الشدّة</span>
                </div>
              </div>
              <h3>جسر نبرة</h3>
            </article>

            <article class="nb-pillar" data-rv style="--rd:200ms">
              <div class="nb-pillar-vis v-cur" aria-hidden="true">
                <div class="pv-grades">
                  <span>1</span>
                  <span class="on">2</span>
                  <span>3</span>
                  <span>4</span>
                </div>
                <div class="pv-transfer">
                  <span dir="ltr">EGRA</span>
                  <b>قبل ← بعد</b>
                </div>
              </div>
              <h3>نصوص وأثر</h3>
            </article>
          </div>
        </section>

        <section class="nb-sec" id="nb-science" aria-labelledby="nb-science-h">
          <div class="nb-sec-head" data-rv>
            <h2 id="nb-science-h">الأساس العلمي</h2>
          </div>

          <div class="nb-sci-grid">
            <div class="nb-sci-item" data-rv style="--rd:0ms">
              <b dir="ltr">MTSS / RTI</b>
              <span>مجموعات الدعم</span>
            </div>
            <div class="nb-sci-item" data-rv style="--rd:80ms">
              <b dir="ltr">BDA</b>
              <span>عرض هادئ</span>
            </div>
            <div class="nb-sci-item" data-rv style="--rd:160ms">
              <b dir="ltr">BKT</b>
              <span>تتبع الإتقان</span>
            </div>
            <div class="nb-sci-item" data-rv style="--rd:240ms">
              <b dir="ltr">EGRA</b>
              <span>قراءة وفهم</span>
            </div>
          </div>
        </section>

        <footer class="nb-foot" data-rv>
          <div class="nb-foot-in">
            <div class="nb-foot-id">
              <Art n="logo-mark" w={34} />
              <div>
                <b>نبرة</b>
                <span>الجمعية الكويتية للدسلكسيا · ADC 2026</span>
              </div>
            </div>
            <div class="nb-foot-acts">
              <a class="btn sm" href="#/disclosure">التقنيات والنماذج</a>
              {signedIn ? (
                <a class="btn g sm" href="#/home">لوحة المعلم</a>
              ) : (
                <Btn class="g sm" onClick={demo}>دخول</Btn>
              )}
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
}
