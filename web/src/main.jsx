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
import { Review, Letters, Reports } from "./result.jsx";
import { Report } from "./report.jsx";
import { Accuracy } from "./accuracy.jsx";
import { Assign } from "./teacher.jsx";
import Child from "./child.jsx";
import { AdminUsers, AdminConsent, AdminData, AdminDisclosure, Library } from "./admin.jsx";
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

const out = () => { session.clear(); go("login"); };

// Teacher: four items, nothing else. The account control is the only extra (admin accounts see one link to the admin side).
function Bar({ s, here, rk }) {
  const [pending, setPending] = useState(0);
  // the badge: decisions waiting for the teacher (refreshed on every screen change and after each decision)
  useEffect(() => {
    let live = true;
    const load = () => api("/api/decisions").then((d) => live && setPending(d.items.length)).catch(() => {});
    load();
    const f = () => { if (!document.hidden) load(); };
    window.addEventListener("nabrah:decisions", load);
    document.addEventListener("visibilitychange", f);
    return () => { live = false; window.removeEventListener("nabrah:decisions", load); document.removeEventListener("visibilitychange", f); };
  }, [rk]);
  const nav = [["home", "الرئيسية"], ["students", "الطلاب"], ["assess", "تقييم جديد"], ["reports", "التقارير"]];
  const navKey = { student: "students", new: "students", report: "reports" }[here] || here;
  return (
    <div class="bar">
      <a class="brand" href="#/home"><Art n="logo-mark" w={22} cls="invert" />نبرة</a>
      {s.ws === "demo" && <span class="tag a">تجريبي</span>}
      <nav aria-label="القائمة">
        {nav.map(([k, t]) => <a href={`#/${k}`} class={navKey === k ? "on" : ""}>{t}{k === "home" && pending > 0 && <span class="badge" aria-label={`${pending} قرارات`}>{pending.toLocaleString("ar")}</span>}</a>)}
      </nav>
      <div class="acct">
        {s.role === "admin" && <a href="#/admin/eval" class="acct-b" title="الإدارة" data-to="admin"><Icon n="shield" s={18} /> الإدارة</a>}
        <button class="acct-b" onClick={out} title="خروج" aria-label="خروج"><Icon n="out" s={18} /></button>
      </div>
    </div>
  );
}

// Admin / research: its own header (slate), side menu (a scroller on phones), same data and server.
const ADMIN_NAV = [
  ["eval", "التقييم"], ["accuracy", "الدقة"], ["queue", "الوسم"], ["upload", "رفع"], ["settings", "الإعدادات"], null,
  ["texts", "النصوص"], ["users", "الحسابات"], ["consent", "الموافقات"], ["data", "التصدير والحذف"], ["disclosure", "الإفصاح"],
];
const ADMIN_VIEWS = { eval: AdminEval, accuracy: Accuracy, queue: AdminQueue, upload: AdminUpload, settings: AdminSettings, texts: Library, users: AdminUsers, consent: AdminConsent, data: AdminData, disclosure: AdminDisclosure };

function AdminShell({ s, sub, rk }) {
  const demo = s.ws === "demo";
  const View = ADMIN_VIEWS[sub] || AdminEval;
  return (
    <div class="shell adm">
      <div class="bar">
        <a class="brand" href="#/admin/eval"><Art n="logo-mark" w={22} cls="invert" />نبرة · إدارة</a>
        {demo && <span class="tag a">تجريبي</span>}
        <div class="acct">
          <a href="#/home" class="acct-b" title="المعلم" data-to="teacher"><Icon n="user" s={18} /> المعلم</a>
          <button class="acct-b" onClick={out} title="خروج" aria-label="خروج"><Icon n="out" s={18} /></button>
        </div>
      </div>
      <div class="adm-main">
        <nav class="amenu" aria-label="الإدارة">
          {ADMIN_NAV.map((x) => (x ? (demo && x[0] === "users" ? null : <a href={`#/admin/${x[0]}`} class={sub === x[0] ? "on" : ""} aria-current={sub === x[0] ? "page" : undefined}>{x[1]}</a>) : <i class="sep" aria-hidden="true" />))}
        </nav>
        <div class="view" key={rk}><View /></div>
      </div>
      <Toaster />
    </div>
  );
}

function App() {
  const parts = useRoute();
  const [, force] = useState(0);
  useEffect(() => { setUnauthorizedHandler(() => { session.clear(); toast("انتهت الجلسة، سجّل الدخول", true); go("login"); force((x) => x + 1); }); }, []);
  const s = session.get();
  const [page, a] = [parts[0] || "home", parts[1]];
  const TITLES = { home: "الرئيسية", students: "الطلاب", new: "طالب جديد", student: "ملف الطالب", assess: "تقييم جديد", review: "النتيجة", letters: "النتيجة", assign: "التدريب", reports: "التقارير", report: "التقرير", admin: "إدارة", child: "نبرة" };
  useEffect(() => {
    document.title = TITLES[page] ? `${TITLES[page]} · نبرة` : "نبرة";
    const h = document.querySelector("h2");
    if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } // screen readers announce the new page
  }, [parts.join("/")]);

  if (!s) return <Shell><Login onDone={() => { go("home"); force((x) => x + 1); }} /></Shell>;
  if (s.role === "child") return <Shell bare><Child key={s.student} s={s} onExit={(to) => { session.exitChild(); go(to || "home"); force((x) => x + 1); }} /></Shell>;
  if (page === "login" || page === "decisions") { go("home"); return null; }
  if (page === "class") { go("students"); return null; }
  // old teacher routes that now live on the admin side
  if (page === "accuracy" || page === "texts") { go(`admin/${page}`); return null; }

  if (page === "admin") {
    if (s.role !== "admin") { go("home"); return null; }                       // teachers never see the admin side
    if (!a || !ADMIN_VIEWS[a] || (s.ws === "demo" && a === "users")) { go("admin/eval"); return null; }
    return <AdminShell s={s} sub={a} rk={parts.join("/")} />;
  }

  let view;
  if (page === "home") view = <Home />;
  else if (page === "students" || page === "child") view = <Students filter={a || "all"} />;  // «child»: the moment right after leaving child mode
  else if (page === "new") view = <NewStudent />;
  else if (page === "student") view = <Profile code={a} />;
  else if (page === "assess") view = <Assess code={a} />;
  else if (page === "review") view = <Review sid={a} />;
  else if (page === "letters") view = <Letters sid={a} />;
  else if (page === "assign") view = <Assign sid={a} />;
  else if (page === "reports") view = <Reports />;
  else if (page === "report") view = <Report sid={a} />;
  else view = <Home />;

  return <Shell><Bar s={s} here={page} rk={parts.join("/")} /><div class="view" key={parts.join("/")}>{view}</div></Shell>;
}

const Shell = ({ children }) => <div class="shell">{children}<Toaster /></div>;

render(<App />, document.getElementById("app"));
