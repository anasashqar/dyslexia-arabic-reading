import { useEffect, useRef, useState } from "preact/hooks";
import { api, session } from "./api.js";
import { Art, Btn, Icon, toast } from "./ui.jsx";

// Platform entry portal: calm identity, clear 4-step reading loop, Google sign-in + direct demo workspace.
const STEPS = [
  ["1", "يقرأ الطفل", "نص أو حروف"],
  ["2", "يؤكد المعلم", "بنقرة واحدة"],
  ["3", "يتدرب من كلماته", "تدريب قصير"],
  ["4", "يُقاس التحسّن", "إعادة القراءة"],
];

export default function Login({ onDone }) {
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

  useEffect(() => { api("/api/config").then(setCfg).catch(() => setCfg({ login_enabled: false })); }, []);
  useEffect(() => {
    if (!cfg || !cfg.google_client_id) return;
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
      <header class="land-bar">
        <span class="brand"><Art n="logo-mark" w={22} cls="invert" /> نبرة</span>
        <span class="tag sp" style="background:rgba(255,255,255,0.18);color:#fff">منصة مساعدة لقراءة العربية</span>
      </header>
      <div class="curve" />

      <main class="land-main">
        <div class="land-hero">
          <Art n="mascot-hello" w={144} />
          <h1>من قراءة الطفل إلى <em>قرار المعلم</em></h1>
          <p>قراءة بصوت الطفل، مراجعة سريعة، تدريب من كلماته، وقياس للتحسّن.</p>
          <div class="row" style="justify-content:center;margin-top:6px">
            {hasGoogle && <div ref={slot} />}
            <Btn class={hasGoogle ? "lg" : "g lg"} onClick={demo} title="بيانات تجريبية فقط، منفصلة عن بيانات الأطفال">
              <Icon n="play" s={20} /> تجربة
            </Btn>
          </div>
        </div>

        <div class="loop-strip" aria-label="خطوات العمل">
          {STEPS.map(([n, t, sub]) => (
            <div class="loop-cell" key={n}>
              <span class="loop-n">{n}</span>
              <div><b>{t}</b><span>{sub}</span></div>
            </div>
          ))}
        </div>
      </main>

      <footer class="land-foot">
        أداة تعليمية مساعدة لقراءة العربية — المعلم صاحب القرار دائماً، بلا ادعاء تشخيصي.
        {" · "}
        <a href="#/disclosure" class="muted" style="text-decoration:underline;font-size:0.8rem">إفصاح تقني</a>
      </footer>
    </div>
  );
}
