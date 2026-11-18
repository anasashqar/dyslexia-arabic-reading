import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import "@fontsource/ibm-plex-sans-arabic/400.css";
import "@fontsource/ibm-plex-sans-arabic/600.css";
import "@fontsource/ibm-plex-sans-arabic/700.css";
import "@fontsource/baloo-bhaijaan-2/800.css";
import "./styles.css";
import { api, session, setUnauthorizedHandler } from "./api.js";
import { Art, Icon, Toaster, go, toast } from "./ui.jsx";
import Login from "./login.jsx";
import { Home } from "./home.jsx";
import { Students, NewStudent } from "./students.jsx";
import { Profile } from "./profile.jsx";
import { Assess } from "./assess.jsx";
import { Review, Letters, Reports, Report } from "./result.jsx";
import { Accuracy } from "./accuracy.jsx";
import { Assign, Library } from "./teacher.jsx";
import Child from "./child.jsx";
import { AdminUsers, AdminConsent, AdminData, AdminDisclosure } from "./admin.jsx";
import { AdminEval, AdminSettings, AdminQueue, AdminUpload } from "./admin2.jsx";

const useRoute = () => {
  const [h, setH] = useState(location.hash || "#/");
  useEffect(() => {
    const f = () => { setH(location.hash || "#/"); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", f);
    return () => window.removeEventListener("hashchange", f);
  }, []);
  return h.replace(/^#\/?/, "").split("/");
};

function Bar({ s, here, sub, rk }) {
  const [menu, setMenu] = useState(false);
  const [pending, setPending] = useState(0);
  const admin = here === "admin";
  // the badge: decisions waiting for the teacher (refreshed on every screen change and after each decision)
  useEffect(() => {
    if (admin) return;
    let live = true;
    const load = () => api("/api/decisions").then((d) => live && setPending(d.items.length)).catch(() => {});
    load();
    const f = () => { if (!document.hidden) load(); };
    window.addEventListener("nabrah:decisions", load);
    document.addEventListener("visibilitychange", f);
    return () => { live = false; window.removeEventListener("nabrah:decisions", load); document.removeEventListener("visibilitychange", f); };
  }, [rk, admin]);
  const nav = admin ? [["admin/upload", "رفع"], ["admin/queue", "الوسم"], ["admin/eval", "التقييم"]] : [["home", "الرئيسية"], ["students", "الطلاب"], ["assess", "تقييم جديد"], ["reports", "التقارير"]];
  const navKey = { student: "students", new: "students", report: "reports" }[here] || here;
  const out = () => { session.clear(); go("login"); };
  return (
    <div class={`bar ${admin ? "pu" : ""}`}>
      <a class="brand" href="#/home"><Art n="logo-mark" w={22} cls="invert" />{admin ? "نبرة · إدارة" : "نبرة"}</a>
      {s.ws === "demo" && <span class="tag a">تجريبي</span>}
      <nav>
        {nav.map(([k, t]) => <a href={`#/${k}`} class={(admin ? `admin/${sub}` : navKey) === k ? "on" : ""}>{t}{k === "home" && pending > 0 && <span class="badge" aria-label={`${pending} قرارات`}>{pending.toLocaleString("ar")}</span>}</a>)}
        <button onClick={() => setMenu(!menu)} aria-expanded={menu}><Icon n="dots" s={18} /> المزيد</button>
      </nav>
      {menu && (
        <div class="menu" onClick={() => setMenu(false)}>
          {s.role === "admin" && !admin && <a href="#/admin/eval">الإدارة والبحث</a>}
          {s.role === "admin" && <a href="#/admin/users">الحسابات</a>}
          {s.role === "admin" && <a href="#/admin/consent">الموافقات</a>}
          {s.role === "admin" && <a href="#/admin/settings">الإعدادات</a>}
          {s.role === "admin" && <a href="#/admin/data">التصدير والحذف</a>}
          {!admin && <a href="#/texts">النصوص</a>}
          {!admin && <a href="#/accuracy">الدقة</a>}
          {admin && <a href="#/home">المعلم</a>}
          <a href="#/admin/disclosure">الإفصاح</a>
          <button onClick={out}>خروج</button>
        </div>
      )}
    </div>
  );
}

function App() {
  const parts = useRoute();
  const [, force] = useState(0);
  useEffect(() => { setUnauthorizedHandler(() => { session.clear(); toast("انتهت الجلسة، سجّل الدخول", true); go("login"); force((x) => x + 1); }); }, []);
  const s = session.get();
  const [page, a] = [parts[0] || "home", parts[1]];
  const TITLES = { home: "الرئيسية", students: "الطلاب", new: "طالب جديد", student: "ملف الطالب", assess: "تقييم جديد", review: "النتيجة", letters: "النتيجة", assign: "التدريب", texts: "النصوص", accuracy: "الدقة", reports: "التقارير", report: "التقرير", admin: "الإدارة", child: "نبرة" };
  useEffect(() => {
    document.title = TITLES[page] ? `${TITLES[page]} · نبرة` : "نبرة";
    const h = document.querySelector("h2");
    if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } // screen readers announce the new page
  }, [parts.join("/")]);

  if (!s) return <Shell><Login onDone={() => { go("home"); force((x) => x + 1); }} /></Shell>;
  if (s.role === "child") return <Shell bare><Child key={s.student} s={s} onExit={(to) => { session.exitChild(); go(to || "home"); force((x) => x + 1); }} /></Shell>;
  if (page === "login" || page === "decisions") { go("home"); return null; }
  if (page === "class") { go("students"); return null; }

  let view;
  if (page === "home") view = <Home />;
  else if (page === "students" || page === "child") view = <Students filter={a || "all"} />;  // «child»: the moment right after leaving child mode
  else if (page === "new") view = <NewStudent />;
  else if (page === "student") view = <Profile code={a} />;
  else if (page === "assess") view = <Assess code={a} />;
  else if (page === "accuracy") view = <Accuracy />;
  else if (page === "review") view = <Review sid={a} />;
  else if (page === "letters") view = <Letters sid={a} />;
  else if (page === "assign") view = <Assign sid={a} />;
  else if (page === "texts") view = <Library />;
  else if (page === "reports") view = <Reports />;
  else if (page === "report") view = <Report sid={a} />;
  else if (page === "admin") {
    if (s.role !== "admin" && a !== "disclosure") view = <div class="body">غير مسموح</div>;
    else view = a === "consent" ? <AdminConsent /> : a === "data" ? <AdminData /> : a === "disclosure" ? <AdminDisclosure /> : a === "eval" ? <AdminEval /> : a === "settings" ? <AdminSettings /> : a === "queue" ? <AdminQueue /> : a === "upload" ? <AdminUpload /> : <AdminUsers />;
  } else view = <Home />;

  return <Shell><Bar s={s} here={page} sub={a} rk={parts.join("/")} /><div class="view" key={parts.join("/")} style="display:flex;flex-direction:column;flex:1">{view}</div></Shell>;
}

const Shell = ({ children }) => <div class="shell">{children}<Toaster /></div>;

render(<App />, document.getElementById("app"));
