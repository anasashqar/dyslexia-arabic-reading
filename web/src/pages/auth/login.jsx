import { useEffect, useRef, useState } from "preact/hooks";
import { api, session } from "../../lib/api.js";
import { Art, Btn, Icon, toast } from "../../components/ui.jsx";
import { ReadingA11y } from "../../components/a11y.jsx";

const NAV_SECTIONS = [
  ["ch-read", "القراءة"],
  ["ch-confirm", "التأكيد"],
  ["ch-bridge", "جسر نبرة"],
  ["ch-impact", "الأثر"],
];

const CHAPTERS = [
  {
    id: "ch-read",
    num: "01",
    title: "قراءة هادئة",
    sub: "تركيز سطر وتشكيل تكيّفي بلا مؤقت",
    img: "/static/art/landing/stage-read.webp",
    alt: "شاشة قراءة الطالب",
    tone: "purple",
    fx: "grow-l",
  },
  {
    id: "ch-confirm",
    num: "02",
    title: "تأكيد بنقرة",
    sub: "استماع فوري للمقطع المشتبه به",
    img: "/static/art/landing/stage-confirm.webp",
    alt: "شاشة مراجعة المعلم",
    tone: "olive",
    fx: "grow-r",
  },
  {
    id: "ch-bridge",
    num: "03",
    title: "جسر نبرة",
    sub: "تدريب مولَّد من كلمات الطالب نفسه",
    img: "/static/art/landing/stage-bridge.webp",
    alt: "لعبة جسر نبرة العربية",
    tone: "plum",
    fx: "zoom",
  },
  {
    id: "ch-impact",
    num: "04",
    title: "قياس الأثر",
    sub: "إعادة القراءة وكلمات جديدة",
    img: "/static/art/landing/stage-impact.webp",
    alt: "تقرير قياس انتقال الأثر",
    tone: "forest",
    fx: "grow-r",
  },
];

const SCIENCE_ITEMS = [
  ["MTSS / RTI", "مجموعات الدعم"],
  ["BDA", "عرض هادئ"],
  ["BKT", "تتبع الإتقان"],
  ["BAREC · EGRA", "مقروئية وفهم"],
];

function SplitWords({ text, offset = 0, accent = false }) {
  const words = text.split(" ");
  return words.map((w, i) => (
    <span key={`${offset}-${i}`}>
      <span class={`nb-w ${accent ? "ac" : ""}`} style={`--i:${offset + i};--s:${(offset + i) % 2 ? -1 : 1}`}>
        {w}
      </span>
      {i < words.length - 1 ? " " : ""}
    </span>
  ));
}

export default function Login({ onDone, signedIn = false }) {
  const slot = useRef(null);
  const rootRef = useRef(null);
  const navRef = useRef(null);
  const indRef = useRef(null);
  const heroRef = useRef(null);
  const endRef = useRef(null);

  const [cfg, setCfg] = useState(null);
  const [scrolled, setScrolled] = useState(false);
  const [navHide, setNavHide] = useState(false);
  const [scrollPct, setScrollPct] = useState(0);
  const [activeSec, setActiveSec] = useState(null);

  const finish = (r) => { session.set(r); onDone(r); };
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

  // Scroll-driven choreography: progress bar, morphing/auto-hide header, parallax, panel motion & reveal observer
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    const scroller = root.closest(".land-shell") || window;
    const panels = [...root.querySelectorAll(".nb-ch-stage")];

    let lastY = 0;
    let rafId = 0;

    const getScroll = () => {
      if (scroller === window) {
        const vh = window.innerHeight;
        const max = Math.max(1, document.documentElement.scrollHeight - vh);
        return { y: window.scrollY, vh, pct: Math.min(1, Math.max(0, window.scrollY / max)) };
      }
      const vh = scroller.clientHeight;
      const max = Math.max(1, scroller.scrollHeight - vh);
      return { y: scroller.scrollTop, vh, pct: Math.min(1, Math.max(0, scroller.scrollTop / max)) };
    };

    const frame = () => {
      rafId = 0;
      const { y, vh, pct } = getScroll();
      const still = document.documentElement.dataset.a11yMotion === "1" || window.innerWidth <= 900;

      setScrolled(y > 12);
      setScrollPct(pct);
      if (y > 380 && y > lastY + 5) setNavHide(true);
      else if (y < lastY - 5 || y <= 380) setNavHide(false);
      lastY = y;

      // Active section tracking
      let cur = null;
      for (const [id] of NAV_SECTIONS) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top < vh * 0.45) cur = id;
      }
      const endEl = endRef.current;
      if (endEl && endEl.getBoundingClientRect().top < vh * 0.52) cur = null;
      setActiveSec(cur);

      // Subtle GPU parallax on hero, feature frames, and closing CTA
      const heroEl = heroRef.current;
      if (heroEl) {
        if (still) {
          heroEl.style.setProperty("--par", "0");
          heroEl.style.setProperty("--hs", "1");
        } else {
          const par = Math.min(1, Math.max(0, y / Math.max(1, heroEl.offsetHeight)));
          heroEl.style.setProperty("--par", par.toFixed(3));
          heroEl.style.setProperty("--hs", (1 - par * 0.045).toFixed(4));
        }
      }

      if (!still) {
        for (const p of panels) {
          const r = p.getBoundingClientRect();
          if (r.bottom < -120 || r.top > vh + 120) continue;
          const pp = Math.max(-1, Math.min(1, (r.top + r.height / 2 - vh / 2) / vh));
          p.style.setProperty("--pp", pp.toFixed(3));
        }
      }

      if (endEl) {
        if (still) {
          endEl.style.setProperty("--es", "1");
        } else {
          const er = endEl.getBoundingClientRect();
          const es = 0.94 + Math.min(1, Math.max(0, (vh - er.top) / (vh * 0.6))) * 0.06;
          endEl.style.setProperty("--es", es.toFixed(4));
        }
      }
    };

    const onScroll = () => { if (!rafId) rafId = requestAnimationFrame(frame); };
    frame();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);

    // IntersectionObserver for scroll-reveal (observed via stable parent so offset children always trigger)
    const fxEls = [...root.querySelectorAll("[data-rv], [data-fx]")];
    const groups = new Map();
    fxEls.forEach((el) => {
      const box = el.hasAttribute("data-fx") ? el.parentElement : el;
      if (!groups.has(box)) groups.set(box, []);
      groups.get(box).push(el);
    });

    let io;
    if ("IntersectionObserver" in window) {
      io = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            const list = groups.get(entry.target) || [];
            if (entry.isIntersecting) list.forEach((el) => el.classList.add("in"));
            else if (entry.boundingClientRect.top > window.innerHeight * 0.55) list.forEach((el) => el.classList.remove("in"));
          });
        },
        { root: scroller === window ? null : scroller, rootMargin: "0px 0px -12% 0px" }
      );
      groups.forEach((_, box) => io.observe(box));
    } else {
      fxEls.forEach((el) => el.classList.add("in"));
    }

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      scroller.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (io) io.disconnect();
    };
  }, []);

  // Pixel-exact RTL sliding indicator with font-ready + ResizeObserver
  useEffect(() => {
    const nav = navRef.current;
    const ind = indRef.current;
    if (!nav || !ind) return undefined;

    const place = () => {
      const activeBtn = activeSec ? nav.querySelector(`[data-sec-btn="${activeSec}"]`) : null;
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
  const curSess = signedIn ? session.get() : null;
  const appHref = curSess && curSess.ws === "demo" ? "#/demo" : "#/home";
  const appLabel = curSess && curSess.ws === "demo" ? "رحلة العرض" : "لوحة المعلم";

  return (
    <div class="land" ref={rootRef}>
      <div class="nb-scroll-prog" style={`transform:scaleX(${scrollPct.toFixed(3)})`} aria-hidden="true" />

      <header class={`land-top ${scrolled ? "scrolled" : ""} ${navHide ? "hide" : ""}`}>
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
              <a class="btn g sm" href={appHref}><Icon n="home" s={16} /> {appLabel}</a>
            ) : (
              <Btn class="g sm" onClick={demo}>دخول</Btn>
            )}
          </div>
        </div>
      </header>

      <main class="nb-main">
        {/* Cinematic Full-Width Forest-Olive Hero with Floating Real App Composition */}
        <section class="nb-hero-band" ref={heroRef} aria-label="نبرة">
          <div class="nb-hero-in">
            <div class="nb-hero-copy">
              <div class="nb-hero-kicker nb-in d1">
                مسابقة الابتكار · الجمعية الكويتية للدسلكسيا · ADC 2026
              </div>

              <h1 class="nb-hero-h1">
                <SplitWords text="من صوت الطالب إلى" offset={0} />{" "}
                <SplitWords text="تدريب مخصّص" offset={4} accent />
              </h1>

              <div class="nb-hero-btns nb-in d3">
                {signedIn ? (
                  <a class="btn lg nb-btn-bright" href={appHref}>
                    <Icon n="home" s={20} /> {appLabel}
                  </a>
                ) : (
                  <>
                    <Btn class="lg nb-btn-bright" onClick={demo}>
                      <Icon n="play" s={20} /> ابدأ التجربة
                    </Btn>
                    {hasGoogle && <div class="land-google-slot" ref={slot} />}
                  </>
                )}
                <a class="btn lg nb-btn-outline" href="#/disclosure">التقنيات والنماذج</a>
              </div>

              <div class="nb-hero-meta nb-in d4">
                <span>18 نصاً</span>
                <i aria-hidden="true" />
                <span>10 ألواح عربية</span>
                <i aria-hidden="true" />
                <span>201 مفردة ناطقة</span>
              </div>
            </div>

            {/* Layered Real Product Composition (Zero Fake CSS Widgets) */}
            <div class="nb-scene" aria-hidden="true">
              <figure class="nb-shot-main">
                <img
                  src="/static/art/landing/stage-confirm.webp"
                  alt=""
                  width="1200"
                  height="675"
                  loading="eager"
                  decoding="async"
                />
              </figure>
              <figure class="nb-shot-front">
                <img
                  src="/static/art/landing/stage-bridge.webp"
                  alt=""
                  width="1200"
                  height="675"
                  loading="eager"
                  decoding="async"
                />
              </figure>
            </div>
          </div>
          <button
            type="button"
            class="nb-cue"
            aria-label="التمرير للأسفل"
            onClick={() => scrollToId("ch-read")}
          />
        </section>

        {/* 4 Alternating Real-Product Storytelling Chapters (Zero Generic Card Grids) */}
        <div class="nb-chapters">
          {CHAPTERS.map((ch, idx) => (
            <section
              key={ch.id}
              id={ch.id}
              class={`nb-ch ${idx % 2 === 1 ? "alt" : ""}`}
              aria-labelledby={`${ch.id}-h`}
            >
              <div class="nb-ch-in">
                <div class="nb-ch-copy" data-fx={idx % 2 === 0 ? "right" : "left"}>
                  <span class="nb-ch-num" dir="ltr">{ch.num}</span>
                  <h2 id={`${ch.id}-h`}>{ch.title}</h2>
                  <span class="nb-ch-sub">{ch.sub}</span>
                </div>

                <div class={`nb-ch-stage tone-${ch.tone}`} data-fx={ch.fx}>
                  <img
                    src={ch.img}
                    alt={ch.alt}
                    width="1200"
                    height="675"
                    loading="lazy"
                    decoding="async"
                  />
                </div>
              </div>
            </section>
          ))}
        </div>

        {/* Clean Hairline Scientific Ledger (Zero Cards) */}
        <section class="nb-sci-wrap" aria-label="الأساس العلمي">
          <div class="nb-sci-band" data-rv>
            <span class="nb-sci-label">الأساس العلمي</span>
            <div class="nb-sci-row">
              {SCIENCE_ITEMS.map(([code, lbl]) => (
                <div class="nb-sci-col" key={code}>
                  <b dir="ltr">{code}</b>
                  <span>{lbl}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Bold Forest-Olive Closing Band + Official ADC 2026 Footer */}
        <footer class="nb-end" ref={endRef}>
          <div class="nb-end-cta" data-rv>
            <h2>جرّب المنصة مباشرة</h2>
            <div class="nb-hero-btns">
              {signedIn ? (
                <a class="btn lg nb-btn-bright" href={appHref}>
                  <Icon n="home" s={20} /> {appLabel}
                </a>
              ) : (
                <Btn class="lg nb-btn-bright" onClick={demo}>
                  <Icon n="play" s={20} /> دخول المنصة
                </Btn>
              )}
              <a class="btn lg nb-btn-outline" href="#/disclosure">التقنيات والنماذج</a>
            </div>
          </div>

          <div class="nb-end-bar">
            <div class="nb-end-id">
              <Art n="logo-mark" w={30} />
              <b>نبرة</b>
              <span aria-hidden="true">·</span>
              <span>الجمعية الكويتية للدسلكسيا · ADC 2026</span>
            </div>
            <a class="nb-end-link" href="#/disclosure">التقنيات والنماذج</a>
          </div>
        </footer>
      </main>
    </div>
  );
}
