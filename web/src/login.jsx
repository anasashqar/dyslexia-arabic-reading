import { useEffect, useRef, useState } from "preact/hooks";
import { api, session } from "./api.js";
import { Art, Btn, Icon, toast } from "./ui.jsx";

// Calm, minimal teacher-first landing page (no clutter, no cartoon mascot, fits cleanly on 1366x768).
const STEPS = [
  ["1", "قراءة"],
  ["2", "تأكيد المعلم"],
  ["3", "تدريب قصير"],
  ["4", "إعادة قراءة"],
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
          <a href="#/disclosure" class="link sp" style="font-size:0.86rem">عن نبرة</a>
        </div>
      </header>

      <main class="land-main">
        <section class="land-center">
          <h1>من قراءة الطالب إلى <em>قرار مربي الصف</em></h1>
          <p class="land-lead">رصد صوتي للأخطاء، تأكيد بنقرة، تدريب من كلمات الطالب، وقياس للتحسّن.</p>
          <div class="row" style="justify-content:center;gap:10px;margin-top:6px">
            {signedIn ? (
              <a class="btn g lg" href="#/home"><Icon n="home" s={20} /> العودة إلى لوحة المعلم</a>
            ) : (
              <>
                {hasGoogle && <div ref={slot} />}
                <Btn class={hasGoogle ? "lg" : "g lg"} onClick={demo} title="مساحة تجريبية منفصلة عن بيانات الطلاب">
                  <Icon n="play" s={20} /> ابدأ تجربة المعلم
                </Btn>
              </>
            )}
          </div>
        </section>

        <div class="loop-strip" aria-label="خطوات العمل">
          {STEPS.map(([n, t], i) => (
            <div class="loop-cell" key={n}>
              <span class="loop-n">{n}</span>
              <b>{t}</b>
              {i < STEPS.length - 1 && <span class="loop-arr" aria-hidden="true">←</span>}
            </div>
          ))}
        </div>
      </main>

      <footer class="land-foot">
        أداة مساعدة بيد مربي الصف — بلا ادعاء تشخيصي أو علاجي.
      </footer>
    </div>
  );
}
