import { useEffect, useRef, useState } from "preact/hooks";
import { api, session } from "../../lib/api.js";
import { Art, Btn, Icon, toast } from "../../components/ui.jsx";
import { ReadingA11y } from "../../components/a11y.jsx";

const CHAPTERS = [
  {
    id: "ch-read",
    num: "01",
    title: "قراءة هادئة",
    sub: "لوح ورقي مريح مع تركيز السطر وتشكيل تكيّفي بلا مؤقت",
    img: "/static/art/landing/stage-read.webp?v=2",
    alt: "شاشة قراءة الطالب",
  },
  {
    id: "ch-confirm",
    num: "02",
    title: "تأكيد المعلم بنقرة",
    sub: "سماع فوري للمقطع المشتبه به وتصنيف نمط الصعوبة المرجّح",
    img: "/static/art/landing/stage-confirm.webp?v=2",
    alt: "شاشة مراجعة المعلم",
  },
  {
    id: "ch-bridge",
    num: "03",
    title: "تدريب من كلمات الطفل",
    sub: "تمارين موجّهة تُبنى تلقائياً من الكلمات التي تعثّر فيها الطالب نفسه",
    img: "/static/art/landing/stage-bridge.webp?v=2",
    alt: "تدريب الكلمات الموجّه",
  },
  {
    id: "ch-impact",
    num: "04",
    title: "قياس انتقال الأثر",
    sub: "إعادة قراءة الجملة الأصلية واختبار انتقال المهارة لمفردات جديدة",
    img: "/static/art/landing/stage-impact.webp?v=2",
    alt: "تقرير قياس انتقال الأثر",
  },
];

const PRINCIPLES = [
  ["لوح هادئ", "تباين مريح بلا مؤقت ولا تسطير أحمر"],
  ["قرار المعلم أولاً", "لا يُحدَّث تتبع الإتقان إلا بتأكيد المعلم"],
  ["كلمات الطفل نفسه", "تدريب مخصّص بدل محتوى عام منفصل"],
  ["إعادة القراءة", "التحقق من انتقال الأثر إلى النص المتصل"],
];

export default function Login({ onDone, signedIn = false }) {
  const slot = useRef(null);
  const [cfg, setCfg] = useState(null);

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

  const scrollToId = (id) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const hasGoogle = !!(cfg && cfg.google_client_id);
  const curSess = signedIn ? session.get() : null;
  const appHref = curSess && curSess.ws === "demo" ? "#/demo" : "#/home";
  const appLabel = curSess && curSess.ws === "demo" ? "رحلة العرض" : "لوحة المعلم";

  return (
    <div class="land">
      <header class="land-top">
        <div class="land-top-in">
          <a class="land-brand" href="#/landing" aria-label="نبرة">
            <Art n="logo-mark" w={34} cls="land-logo-img" />
            <span class="land-brand-txt">
              <b>نبرة</b>
              <small>القراءة العربية</small>
            </span>
          </a>

          <nav class="land-nav" aria-label="أقسام البوابة">
            <button type="button" class="land-nav-link" onClick={() => scrollToId("ch-read")}>الخطوات الأربع</button>
            <button type="button" class="land-nav-link" onClick={() => scrollToId("sci-principles")}>المنهجية</button>
            <a class="land-nav-link" href="#/disclosure">التقنيات والنماذج</a>
          </nav>

          <div class="land-top-acts">
            <ReadingA11y />
            {signedIn ? (
              <a class="btn g sm" href={appHref}><Icon n="home" s={16} /> {appLabel}</a>
            ) : (
              <Btn class="g sm" onClick={demo}>دخول العرض</Btn>
            )}
          </div>
        </div>
      </header>

      <main class="nb-main">
        <section class="nb-hero-calm" aria-label="نبرة">
          <div class="nb-hero-calm-in">
            <div class="nb-hero-calm-copy">
              <span class="nb-kicker-calm">جائزة الابتكار · الجمعية الكويتية للدسلكسيا · ADC 2026</span>
              <h1>من قراءة الطفل إلى تدريب مخصّص وقياس الأثر</h1>
              <p class="nb-lead-calm">
                أداة مساندة للمعلم ترصد مواضع التعثّر في القراءة الجهرية العربية، وتبني تدريباً موجّهاً من كلمات الطالب نفسه، ثم تقيس التحسّن بإعادة القراءة — دون ادعاء تشخيصي أو علاجي.
              </p>
              <div class="nb-hero-btns">
                {signedIn ? (
                  <a class="btn g lg" href={appHref}>
                    <Icon n="home" s={19} /> {appLabel}
                  </a>
                ) : (
                  <>
                    <Btn class="g lg" onClick={demo}>
                      <Icon n="play" s={19} /> ابدأ التجربة الحية
                    </Btn>
                    {hasGoogle && <div class="land-google-slot" ref={slot} />}
                  </>
                )}
                <a class="btn lg" href="#/disclosure">التقنيات والنماذج</a>
              </div>
            </div>

            <figure class="nb-hero-calm-shot">
              <img
                src="/static/art/landing/stage-confirm.webp?v=2"
                alt="مراجعة القراءة وتأكيد المعلم في منصة نبرة"
                width="1200"
                height="675"
                loading="eager"
                decoding="async"
              />
            </figure>
          </div>
        </section>

        <section class="nb-sci-wrap" id="sci-principles" aria-label="المرتكزات العلمية">
          <div class="nb-sci-band">
            {PRINCIPLES.map(([title, desc]) => (
              <div class="nb-sci-col" key={title}>
                <b>{title}</b>
                <span>{desc}</span>
              </div>
            ))}
          </div>
        </section>

        <div class="nb-chapters">
          {CHAPTERS.map((ch, idx) => (
            <section
              key={ch.id}
              id={ch.id}
              class={`nb-ch ${idx % 2 === 1 ? "alt" : ""}`}
              aria-labelledby={`${ch.id}-h`}
            >
              <div class="nb-ch-in">
                <div class="nb-ch-copy">
                  <span class="nb-ch-num" dir="ltr">{ch.num}</span>
                  <h2 id={`${ch.id}-h`}>{ch.title}</h2>
                  <span class="nb-ch-sub">{ch.sub}</span>
                </div>

                <div class="nb-ch-frame">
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

        <footer class="nb-end-calm">
          <div class="nb-end-calm-in">
            <div class="nb-end-id">
              <Art n="logo-mark" w={28} />
              <b>نبرة</b>
              <span aria-hidden="true">·</span>
              <span>الجمعية الكويتية للدسلكسيا · ADC 2026</span>
            </div>
            <div class="row" style="gap:10px">
              {signedIn ? (
                <a class="btn g sm" href={appHref}>{appLabel}</a>
              ) : (
                <Btn class="g sm" onClick={demo}>رحلة العرض</Btn>
              )}
              <a class="btn sm" href="#/disclosure">التقنيات والنماذج</a>
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
}
