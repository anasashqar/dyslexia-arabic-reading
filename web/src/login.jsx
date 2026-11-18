import { useEffect, useRef, useState } from "preact/hooks";
import { api, session } from "./api.js";
import { Art, toast } from "./ui.jsx";

// Sign in with Google (allow-listed emails), or open the demo workspace (sample data, no account).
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

  return (
    <div class="pat" style="flex:1;display:flex;flex-direction:column">
      <div style="background:var(--green);height:36px" />
      <div class="curve" />
      <div class="body center" style="margin-top:6px;max-width:360px;margin-inline:auto;width:100%;gap:14px;justify-content:center">
        <Art n="mascot-hello" w={150} />
        <h2>نبرة</h2>
        {cfg && cfg.google_client_id ? <div ref={slot} /> : cfg && <div class="muted">الدخول بحساب Google غير مفعّل بعد</div>}
        <button class="link" onClick={demo} title="بيانات تجريبية فقط، منفصلة عن بيانات الأطفال">تجربة</button>
      </div>
    </div>
  );
}
