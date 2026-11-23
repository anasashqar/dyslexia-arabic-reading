import { useEffect, useRef, useState } from "preact/hooks";
import { api, session } from "../../lib/api.js";
import { Art, Btn, Icon, toast } from "../../components/ui.jsx";
import { ReadingA11y } from "../../components/a11y.jsx";

// Original Nabrah landing portal:
// Built from first principles for Arabic reading & dyslexia AI intervention (ADC 2026):
// Calm BDA warm-paper canvas + morphing floating header + scroll reveals + interactive animated 4-stage live loop
// + 3 Arabic innovation pillars + scientific foundations strip.
const STAGES = [
  { id: "read", num: "1", label: "يقرأ" },
  { id: "confirm", num: "2", label: "يؤكّد" },
  { id: "bridge", num: "3", label: "يتدرّب" },
  { id: "transfer", num: "4", label: "يقيس الأثر" },
];

const NAV_SECTIONS = [
  ["nb-hero", "المسار"],
  ["nb-pillars", "مكوّنات المنصة"],
  ["nb-science", "الأساس العلمي"],
];

function StageVisual({ stage }) {
  if (stage === "read") {
    return (
      <div class="nb-stage-body" key="read">
        <div class="nb-st-top">
          <span class="nb-st-tag p">قراءة الطالب · الصف الثالث</span>
          <span class="nb-st-meta">تركيز السطر · تشكيل تكيّفي</span>
        </div>
        <div class="nb-st-ruler">
          <div class="nb-st-line cur">
            ذَهَبَ <span class="m-f">سَالِمٌ</span> إِلَى <span class="m-k">الْمَدْرَسَةِ</span> <span class="m-f">صَبَاحًا</span>
          </div>
          <div class="nb-st-line dim">وَحَمَلَ مَعَهُ كِتَابَ الْعُلُومِ وَقَلَمًا أَزْرَقَ</div>
        </div>
        <div class="nb-st-wave">
          <span class="nb-st-rec"><Icon n="mic" s={14} /> تحليل صوتي</span>
          <span class="nb-bars">
            <i style="--h:38%;--d:0s" /><i style="--h:78%;--d:.12s" /><i style="--h:94%;--d:.24s" /><i style="--h:56%;--d:.08s" />
            <i style="--h:88%;--d:.32s" /><i style="--h:44%;--d:.18s" /><i style="--h:76%;--d:.4s" /><i style="--h:62%;--d:.14s" />
            <i style="--h:34%;--d:.28s" /><i style="--h:84%;--d:.06s" /><i style="--h:50%;--d:.22s" /><i style="--h:32%;--d:.36s" />
          </span>
          <span class="nb-st-tech" dir="ltr">MMS · VAD · ph-kids</span>
        </div>
      </div>
    );
  }

  if (stage === "confirm") {
    return (
      <div class="nb-stage-body" key="confirm">
        <div class="nb-st-top">
          <span class="nb-st-tag g">مراجعة المعلم · 54 ك/د</span>
          <span class="nb-st-meta">حماية BKT من الإنذار الكاذب</span>
        </div>
        <div class="nb-st-chips">
          <span class="sc">ذهب</span>
          <span class="sc">سالم</span>
          <span class="sc">إلى</span>
          <span class="sc flag sel">المدرسة</span>
          <span class="sc flag">صباحاً</span>
          <span class="sc">وحمل</span>
          <span class="sc flag">كتاب</span>
        </div>
        <div class="nb-st-panel">
          <div class="nb-st-word">
            <b>الْمَدْرَسَة</b>
            <span class="nb-st-tag a">إبدال صوتي</span>
            <span class="nb-st-heard">سمع النظام: <b>لمضر</b></span>
          </div>
          <div class="nb-st-acts">
            <span class="nb-st-play pulse-soft"><Icon n="play" s={13} /> اسمع · 0.42s</span>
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
        <div class="nb-st-top">
          <span class="nb-st-tag p">جسر نبرة · من كلمات الطالب</span>
          <span class="nb-st-meta">بلا مؤقت · صوت مرجعي</span>
        </div>
        <div class="nb-st-boards">
          <div class="nb-mini-b">
            <small>الشمس والقمر</small>
            <b>الشَّمْسُ</b>
            <div class="nb-mini-o"><span class="hit pop-in">شمسية</span><span>قمرية</span></div>
          </div>
          <div class="nb-mini-b">
            <small>ضع النقاط</small>
            <b>كِ<i class="slot pop-in">ت</i>اب</b>
            <div class="nb-mini-o"><span>ب</span><span class="hit pop-in">ت</span><span>ث</span></div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div class="nb-stage-body" key="transfer">
      <div class="nb-st-top">
        <span class="nb-st-tag g">قياس انتقال الأثر</span>
        <span class="nb-st-meta">إعادة القراءة + كلمات جديدة</span>
      </div>
      <div class="nb-st-metrics">
        <div class="nb-st-m pop-in" style="--dl:0ms">
          <small>إعادة الجملة</small>
          <b>قبل 2 ← بعد 0</b>
        </div>
        <div class="nb-st-m pop-in" style="--dl:100ms">
          <small>السرعة</small>
          <b>54 ← 62 ك/د</b>
        </div>
        <div class="nb-st-m pop-in" style="--dl:200ms">
          <small>كلمات جديدة</small>
          <b>2/3 سليمة</b>
        </div>
      </div>
      <div class="nb-st-tr-words">
        <span class="tw ok pop-in" style="--dl:260ms"><Icon n="chk" s={12} /> شَجَرَةٌ</span>
        <span class="tw ok pop-in" style="--dl:360ms"><Icon n="chk" s={12} /> مَلْعَبٌ</span>
        <span class="tw pop-in" style="--dl:460ms"><Icon n="x" s={12} /> مَطْبَخٌ</span>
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

  // Scroll-reactive morphing header, top progress bar, active nav section tracking & scroll-reveal observer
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

    // IntersectionObserver for smooth scroll-reveal on sections/cards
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

  // Move the sliding pill indicator under the active top-nav button
  useEffect(() => {
    const nav = navRef.current;
    const ind = indRef.current;
    if (!nav || !ind) return;
    const activeBtn = nav.querySelector(`[data-sec-btn="${activeSec}"]`);
    if (!activeBtn) { ind.style.opacity = "0"; return; }
    ind.style.opacity = "1";
    ind.style.width = `${activeBtn.offsetWidth}px`;
    ind.style.transform = `translateX(${activeBtn.offsetLeft}px)`;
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
          <a class="land-brand" href="#/landing" aria-label="نبرة — دعم القراءة العربية والدسلكسيا">
            <Art n="logo-mark" w={38} cls="land-logo-img" />
            <span class="land-brand-txt">
              <b>نبرة</b>
              <small>دعم القراءة العربية</small>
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
              <Btn class="g sm" onClick={demo}>دخول المنصة</Btn>
            )}
          </div>
        </div>
      </header>

      <main class="land-wrap">
        {/* Authentic Nabrah Hero: Calm Paper Surface + Interactive 4-Stage Reading Loop */}
        <section class="nb-hero" id="nb-hero" aria-label="تعريف منصة نبرة">
          <div class="nb-hero-grid">
            <div class="nb-hero-copy">
              <div class="nb-award-chip nb-enter" style="--d:0ms">
                <i aria-hidden="true" />
                <span>جائزة الابتكار لخدمة ذوي الدسلكسيا · ADC 2026</span>
              </div>

              <h1 class="nb-enter" style="--d:80ms">
                يقرأ الطفل، فيؤكّد المعلم، <em>ويتدرّب من كلماته</em>
              </h1>

              <p class="nb-hero-lead nb-enter" style="--d:160ms">
                تحليل صوتي عربي بالذكاء الاصطناعي وتدريب تكيّفي يقيس انتقال الأثر.
              </p>

              <div class="nb-hero-acts nb-enter" style="--d:240ms">
                {signedIn ? (
                  <a class="btn g lg nb-cta-main" href="#/home"><Icon n="home" s={20} /> لوحة المعلم</a>
                ) : (
                  <>
                    <Btn class="g lg nb-cta-main" onClick={demo}>
                      <Icon n="play" s={20} /> ابدأ تجربة المعلم
                    </Btn>
                    {hasGoogle && <div class="land-google-slot" ref={slot} />}
                  </>
                )}
                <a class="btn lg nb-cta-sec" href="#/disclosure">التقنيات والنماذج</a>
              </div>

              <div class="nb-hero-stats nb-enter" style="--d:320ms">
                <div><b>18</b><span>نصاً متدرجاً + EGRA</span></div>
                <div><b>10</b><span>ألواح عربية متخصصة</span></div>
                <div><b>201</b><span>مفردة مصوَّرة وناطقة</span></div>
              </div>
            </div>

            {/* Interactive 4-Stage Nabrah Loop Board */}
            <div class="nb-stage-card nb-enter" style="--d:180ms" aria-label="معاينة حلقة نبرة التعليمية">
              <div class="nb-stage-tabs" role="tablist" aria-label="مراحل الحلقة">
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

        {/* 3 Core Arabic Innovation Pillars */}
        <section class="nb-sec" id="nb-pillars" aria-labelledby="nb-pillars-h">
          <div class="nb-sec-head" data-rv>
            <h2 id="nb-pillars-h">مكوّنات المنصة</h2>
          </div>

          <div class="nb-pillars-grid">
            <article class="nb-pillar" data-rv style="--rd:0ms">
              <div class="nb-pillar-vis v-ai" aria-hidden="true">
                <div class="pv-row">
                  <span class="pv-pill g">محاذاة زمنية</span>
                  <span class="pv-pill p">عزل التردد</span>
                  <span class="pv-pill a">حارس اللهجة</span>
                </div>
                <div class="pv-meter">
                  <span>عتبة دقة الأصوات (<span dir="ltr">gop</span>)</span>
                  <b dir="ltr">-3.2</b>
                </div>
                <div class="pv-track"><i /></div>
              </div>
              <h3>تحليل صوتي لأصوات الأطفال</h3>
              <p>محاذاة قسرية على النص، كشف التردد، ومعايرة للعتبات من تأكيدات المعلم.</p>
            </article>

            <article class="nb-pillar" data-rv style="--rd:110ms">
              <div class="nb-pillar-vis v-bridge" aria-hidden="true">
                <div class="pv-tags">
                  <span>الشمس والقمر</span>
                  <span>التنوين والنون</span>
                  <span>فكّ الشدّة</span>
                  <span>تبديل المواضع</span>
                  <span>النقاط</span>
                  <span>كرسي الهمزة</span>
                  <span>ة · ت · ه</span>
                  <span>تتبع بالإصبع</span>
                </div>
              </div>
              <h3>لعبة «جسر نبرة» العربية</h3>
              <p>ألواح تفاعلية مولَّدة من أخطاء الطفل مع نطق مرجعي كويتي وتتبّع حسي.</p>
            </article>

            <article class="nb-pillar" data-rv style="--rd:220ms">
              <div class="nb-pillar-vis v-cur" aria-hidden="true">
                <div class="pv-grades">
                  <span>الأول</span>
                  <span class="on">الثاني</span>
                  <span>الثالث</span>
                  <span>الرابع</span>
                  <span>مخترعة</span>
                </div>
                <div class="pv-transfer">
                  <span>فهم حرفي (EGRA)</span>
                  <b>قبل ← بعد</b>
                </div>
              </div>
              <h3>مكتبة متدرجة وقياس أثر</h3>
              <p>18 نصاً مشكولاً، تشكيل تكيّفي، وتقارير للمعلم وولي الأمر بقياس انتقال الأثر.</p>
            </article>
          </div>
        </section>

        {/* Scientific Foundations Strip */}
        <section class="nb-sec" id="nb-science" aria-labelledby="nb-science-h">
          <div class="nb-sec-head" data-rv>
            <h2 id="nb-science-h">الأساس العلمي</h2>
          </div>

          <div class="nb-sci-grid">
            <div class="nb-sci-item" data-rv style="--rd:0ms">
              <b dir="ltr">MTSS / RTI</b>
              <span>فرز صفّي ومجموعات دعم</span>
            </div>
            <div class="nb-sci-item" data-rv style="--rd:80ms">
              <b dir="ltr">BDA</b>
              <span>عرض هادئ بلا مؤقت</span>
            </div>
            <div class="nb-sci-item" data-rv style="--rd:160ms">
              <b dir="ltr">BKT</b>
              <span>تتبع 6 مهارات بالمؤكَّد</span>
            </div>
            <div class="nb-sci-item" data-rv style="--rd:240ms">
              <b dir="ltr">EGRA</b>
              <span>كلمات مخترعة وفهم نص</span>
            </div>
          </div>
        </section>

        {/* Calm Official Footer */}
        <footer class="nb-foot" data-rv>
          <div class="nb-foot-in">
            <div class="nb-foot-id">
              <Art n="logo-mark" w={34} />
              <div>
                <b>نبرة · دعم القراءة العربية والدسلكسيا</b>
                <span>جائزة الابتكار بالذكاء الاصطناعي · الجمعية الكويتية للدسلكسيا (ADC 2026)</span>
              </div>
            </div>
            <div class="nb-foot-acts">
              <a class="btn sm" href="#/disclosure">التقنيات والنماذج</a>
              {signedIn ? (
                <a class="btn g sm" href="#/home">لوحة المعلم</a>
              ) : (
                <Btn class="g sm" onClick={demo}>دخول المنصة</Btn>
              )}
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
}
