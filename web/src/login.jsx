import { useEffect, useRef, useState } from "preact/hooks";
import { api, session } from "./api.js";
import { Art, Btn, Icon, toast } from "./ui.jsx";

// Teacher-first entry portal: calm professional board for Grade 2 homeroom teachers, live product preview, 4-step loop.
const STEPS = [
  ["1", "يقرأ الطالب", "نص أو حروف أمام المعلم"],
  ["2", "يؤكد مربي الصف", "بنقرة بعد سماع الثانية"],
  ["3", "يتدرب من كلماته", "تدريب قصير موجَّه"],
  ["4", "يُقاس التحسّن", "إعادة القراءة نفسها"],
];

export default function Login({ onDone, signedIn = false }) {
  const slot = useRef(null);
  const [cfg, setCfg] = useState(null);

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
      window.google.accounts.id.renderButton(slot.current, { theme: "outline", size: "large", text: "signin_with", locale: "ar", width: 280 });
    };
    if (window.google && window.google.accounts) return init();
    const sc = document.createElement("script");
    sc.src = "https://accounts.google.com/gsi/client"; sc.async = true; sc.onload = init;
    document.head.appendChild(sc);
  }, [cfg]);

  const hasGoogle = !!(cfg && cfg.google_client_id);

  return (
    <div class="land">
      <header class="land-top">
        <div class="land-top-in">
          <span class="land-brand">
            <span class="side-logo"><Art n="logo-mark" w={20} cls="invert" /></span>
            <span>نبرة</span>
          </span>
          <span class="tag m">الصف الثاني الابتدائي · بيد مربي الصف</span>
          <a href="#/disclosure" class="link sp" style="font-size:0.86rem">عن نبرة</a>
        </div>
      </header>

      <main class="land-main">
        <div class="land-grid">
          <section class="land-hero">
            <span class="land-eyebrow">أداة مساندة لمعلم مربي الصف</span>
            <h1>من قراءة الطفل إلى <em>قرار مربي الصف</em></h1>
            <p class="land-lead">
              رصد صوتي للكلمات المتعثَّر فيها في الصف الثاني الابتدائي، تأكيد بنقرة بعد سماع الثانية،
              تدريب قصير من كلمات الطالب نفسه، وإعادة قراءة لقياس التحسّن.
            </p>
            <div class="row" style="margin-top:4px;gap:10px">
              {signedIn ? (
                <a class="btn g lg" href="#/home"><Icon n="home" s={20} /> العودة إلى لوحة المعلم</a>
              ) : (
                <>
                  {hasGoogle && <div ref={slot} />}
                  <Btn class={hasGoogle ? "lg" : "g lg"} onClick={demo} title="مساحة تجريبية ببيانات افتراضية منفصلة عن بيانات الطلاب">
                    <Icon n="play" s={20} /> ابدأ تجربة المعلم
                  </Btn>
                </>
              )}
            </div>
            <span class="land-sub">الأداة بيد المعلم وحده؛ يشارك الشاشة مع الطفل وقت القراءة والتدريب فقط.</span>
          </section>

          <aside class="land-preview" aria-label="معاينة شاشة مراجعة المعلم">
            <div class="lp-head">
              <b>مراجعة سريعة · الصف الثاني</b>
              <span class="tag a">كلمة بانتظار تأكيدك</span>
            </div>
            <div class="lp-sent" aria-hidden="true">
              <span>ذَهَبَ</span>
              <span>رَاشِدٌ</span>
              <span>إِلَى</span>
              <span class="lp-word">الْمَدْرَسَةِ</span>
              <span>مُسْرِعاً</span>
            </div>
            <div class="lp-panel">
              <div class="row" style="gap:8px">
                <span class="tag p">إبدال صوتي</span>
                <span class="muted" style="font-size:0.84rem">سُمِع: «المدرصة» · 1.4 ث</span>
              </div>
              <div class="lp-acts" aria-hidden="true">
                <span class="lp-pill"><Icon n="spk" s={14} /> استمع للثانية</span>
                <span class="lp-pill err">تأكيد خطأ</span>
                <span class="lp-pill ok">سليم</span>
              </div>
            </div>
            <div class="lp-foot">
              <span class="muted">بعد التدريب وإعادة القراءة:</span>
              <b>قبل 3 متعثرة ← بعد 1 متعثرة</b>
            </div>
          </aside>
        </div>

        <div class="loop-strip" aria-label="خطوات العمل">
          {STEPS.map(([n, t, sub], i) => (
            <div class="loop-cell" key={n}>
              <span class="loop-n">{n}</span>
              <div><b>{t}</b><span>{sub}</span></div>
              {i < STEPS.length - 1 && <span class="loop-arr" aria-hidden="true">←</span>}
            </div>
          ))}
        </div>
      </main>

      <footer class="land-foot">
        أداة مساعدة لمربي الصف الثاني الابتدائي — المعلم صاحب القرار دائماً، بلا ادعاء تشخيصي أو علاجي.
      </footer>
    </div>
  );
}
