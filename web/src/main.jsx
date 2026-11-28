import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import "@fontsource/ibm-plex-sans-arabic/400.css";
import "@fontsource/ibm-plex-sans-arabic/600.css";
import "@fontsource/ibm-plex-sans-arabic/700.css";
import "@fontsource/baloo-bhaijaan-2/800.css";
import "./styles/styles.css";
import { api, prefetchWorkspace, session, setUnauthorizedHandler } from "./lib/api.js";
import { Art, Icon, Toaster, go, num, toast } from "./components/ui.jsx";
import { dedupeDecisions } from "./components/decisions.jsx";
import { ReadingA11y, initReadingA11y } from "./components/a11y.jsx";
import Login from "./pages/auth/login.jsx";
import { DemoHub } from "./pages/teacher/demo.jsx";
import { Home } from "./pages/teacher/home.jsx";
import { Classrooms } from "./pages/teacher/classrooms.jsx";
import { Students, NewStudent } from "./pages/teacher/students.jsx";
import { Profile } from "./pages/teacher/profile.jsx";
import { Assess } from "./pages/teacher/assess.jsx";
import { Review, Letters, Reports } from "./pages/teacher/result.jsx";
import { Report } from "./pages/teacher/report.jsx";
import { Accuracy } from "./pages/admin/accuracy.jsx";
import { Assign } from "./pages/teacher/teacher.jsx";
import Child from "./pages/child/child.jsx";
import { AdminUsers, AdminConsent, AdminData, AdminDisclosure, Library } from "./pages/admin/admin.jsx";
import { AdminEval, AdminSettings, AdminQueue, AdminUpload } from "./pages/admin/admin2.jsx";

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

// Teacher platform shell: full-screen workspace with a calm 3-item side navigation (الرئيسية، الطلاب، النصوص).
function TeacherShell({ s, here, rk, children }) {
  const [pending, setPending] = useState(0);
  const [offline, setOffline] = useState(typeof navigator !== "undefined" && navigator.onLine === false);
  const demo = s.ws === "demo";
  useEffect(() => {
    let live = true;
    prefetchWorkspace();
    const load = () => api("/api/decisions").then((d) => live && setPending(dedupeDecisions(d.items).length)).catch(() => {});
    load();
    const f = () => { if (!document.hidden) load(); };
    const onOff = () => setOffline(true);
    const onOn = () => { setOffline(false); load(); };
    window.addEventListener("nabrah:decisions", load);
    document.addEventListener("visibilitychange", f);
    window.addEventListener("offline", onOff);
    window.addEventListener("online", onOn);
    return () => {
      live = false;
      window.removeEventListener("nabrah:decisions", load);
      document.removeEventListener("visibilitychange", f);
      window.removeEventListener("offline", onOff);
      window.removeEventListener("online", onOn);
    };
  }, [rk]);

  const nav = [
    ...(demo ? [["demo", "رحلة العرض", "play"]] : []),
    ["home", "الرئيسية", "home"],
    ["students", "الطلاب", "user"],
    ["texts", "النصوص", "book"],
  ];
  const navKey = {
    classrooms: "students",
    classroom: "students",
    student: "students",
    new: "students",
    assess: "students",
    reports: "students",
    report: demo ? "demo" : "students",
    review: demo ? "demo" : "home",
    letters: "home",
    assign: demo ? "demo" : "home",
  }[here] || here;

  return (
    <div class="app-shell">
      <aside class="side">
        <div class="side-head">
          <a class="side-brand" href="#/landing" title="الصفحة الرئيسية لنبرة">
            <span class="side-logo"><Art n="logo-mark" w={32} /></span>
            <span>نبرة</span>
          </a>
          <div class="side-head-tools">
            {demo && <span class="tag a">تجريبي</span>}
            <ReadingA11y compact />
          </div>
        </div>
        <nav aria-label="القائمة">
          {nav.map(([k, t, ic]) => (
            <a key={k} href={`#/${k}`} class={`snav ${navKey === k ? "on" : ""}`} aria-current={navKey === k ? "page" : undefined}>
              <Icon n={ic} s={18} />
              <span>{t}</span>
              {k === "home" && pending > 0 && <span class="badge" aria-label={`${pending} قرارات`}>{num(pending)}</span>}
            </a>
          ))}
        </nav>
        <div class="side-foot">
          {!demo && s.role === "admin" && (
            <a href="#/admin/eval" class="snav" data-to="admin" title="الإدارة والبحث">
              <Icon n="shield" s={18} /><span>الإدارة</span>
            </a>
          )}
          <a href="#/disclosure" class={`snav ${here === "disclosure" ? "on" : ""}`} aria-current={here === "disclosure" ? "page" : undefined}>
            <Icon n="info" s={18} /><span>التقنيات والنماذج</span>
          </a>
          <button class="snav" onClick={out} title="خروج" aria-label="خروج">
            <Icon n="out" s={18} /><span>خروج</span>
          </button>
        </div>
      </aside>
      <main class="main-col">
        {offline && (
          <div class="offline-bar" role="status">
            <Icon n="warn" s={15} />
            <span>بلا اتصال — آخر نسخة محفوظة</span>
          </div>
        )}
        <div class="view">{children}</div>
      </main>
      <Toaster />
    </div>
  );
}

// Admin / research platform shell: slate theme, clearly grouped side menu.
const ADMIN_NAV = [
  { group: "جودة النموذج" },
  ["eval", "التقييم"], ["accuracy", "الدقة"], ["settings", "الإعدادات"],
  { group: "البيانات" },
  ["queue", "الوسم"], ["upload", "رفع"],
  { group: "المدرسة" },
  ["texts", "النصوص"], ["users", "الحسابات"], ["consent", "الموافقات"],
  { group: "الحوكمة" },
  ["data", "التصدير والحذف"], ["disclosure", "التقنيات والنماذج"],
];
const ADMIN_VIEWS = { eval: AdminEval, accuracy: Accuracy, queue: AdminQueue, upload: AdminUpload, settings: AdminSettings, texts: Library, users: AdminUsers, consent: AdminConsent, data: AdminData, disclosure: AdminDisclosure };

function AdminShell({ s, sub, rk }) {
  const demo = s.ws === "demo";
  const View = ADMIN_VIEWS[sub] || AdminEval;
  return (
    <div class="app-shell adm">
      <aside class="side amenu">
        <div class="side-head">
          <a class="side-brand brand" href="#/admin/eval">
            <span class="side-logo"><Art n="logo-mark" w={30} /></span>
            <span>نبرة · إدارة</span>
          </a>
          <div class="side-head-tools">
            {demo && <span class="tag a">تجريبي</span>}
            <ReadingA11y compact align="start" />
          </div>
        </div>
        <nav aria-label="الإدارة">
          {ADMIN_NAV.map((x, idx) => (Array.isArray(x)
            ? (demo && x[0] === "users" ? null : (
              <a key={x[0]} href={`#/admin/${x[0]}`} class={`snav ${sub === x[0] ? "on" : ""}`} aria-current={sub === x[0] ? "page" : undefined}>{x[1]}</a>
            ))
            : <div key={`grp-${idx}`} class="side-grp">{x.group}</div>))}
        </nav>
        <div class="side-foot">
          <a href="#/home" class="snav" data-to="teacher" title="المعلم"><Icon n="user" s={18} /><span>المعلم</span></a>
          <button class="snav" onClick={out} title="خروج" aria-label="خروج"><Icon n="out" s={18} /><span>خروج</span></button>
        </div>
      </aside>
      <main class="main-col">
        <div class="view" key={rk}><View /></div>
      </main>
      <Toaster />
    </div>
  );
}

function App() {
  const parts = useRoute();
  const [rev, force] = useState(0);
  useEffect(() => {
    setUnauthorizedHandler(() => { session.clear(); toast("انتهت الجلسة، سجّل الدخول", true); go("login"); force((x) => x + 1); });
    const onSess = () => force((x) => x + 1);
    window.addEventListener("nabrah:session", onSess);
    return () => window.removeEventListener("nabrah:session", onSess);
  }, []);
  const s = session.get();
  const defaultPage = s && s.ws === "demo" ? "demo" : "home";
  const [page, a] = [parts[0] || defaultPage, parts[1]];
  const TITLES = { landing: "نبرة · منصة ذكاء اصطناعي لدعم القراءة العربية والدسلكسيا", demo: "رحلة العرض", home: "الرئيسية", classrooms: "الصفوف", classroom: "الصف", students: "الطلاب", new: "طالب جديد", student: "ملف الطالب", assess: "تقييم", texts: "النصوص", review: "النتيجة", letters: "النتيجة", assign: "التدريب", reports: "التقارير", report: "التقرير", disclosure: "التقنيات والنماذج", admin: "إدارة", child: "نبرة" };
  useEffect(() => {
    if (!s || page === "landing") document.title = TITLES.landing;
    else document.title = TITLES[page] ? `${TITLES[page]} · نبرة` : TITLES.landing;
    const h = document.querySelector("h2");
    if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
  }, [parts.join("/"), !!s]);

  if (!s) {
    if (page === "disclosure") {
      return (
        <div class="shell land-shell">
          <div class="body" style="max-width:860px">
            <div class="row"><a class="btn sm" href="#/login">رجوع</a><div class="sp"><ReadingA11y compact align="end" /></div></div>
            <AdminDisclosure />
          </div>
          <Toaster />
        </div>
      );
    }
    return <div class="shell land-shell"><Login onDone={(r) => { go(r && r.ws === "demo" ? "demo" : "home"); force((x) => x + 1); }} /><Toaster /></div>;
  }
  if (s.role === "child") return <div class="shell"><Child key={`${s.student}:${s.direct ? 1 : 0}`} s={s} onExit={(to) => { const back = to || (s.direct ? "demo" : "home"); session.exitChild(); go(back); force((x) => x + 1); }} /><Toaster /></div>;
  if (page === "landing") return <div class="shell land-shell"><Login signedIn onDone={() => go(s.ws === "demo" ? "demo" : "home")} /><Toaster /></div>;
  if (page === "demo") {
    if (s.ws !== "demo") { go("home"); return null; }
    return <div class="shell demo-wrap"><DemoHub onSignOut={out} onReset={() => force((x) => x + 1)} /><Toaster /></div>;
  }
  if (page === "login" || page === "decisions") { go("home"); return null; }
  if (page === "class") { go("classrooms"); return null; }
  if (page === "accuracy") { go(s.role === "admin" && s.ws !== "demo" ? "admin/accuracy" : "home"); return null; }

  if (page === "admin") {
    if (s.role !== "admin" || s.ws === "demo") { go("home"); return null; }
    if (!a || !ADMIN_VIEWS[a]) { go("admin/eval"); return null; }
    return <AdminShell s={s} sub={a} rk={parts.join("/")} />;
  }

  let view;
  if (page === "home") view = <Home />;
  else if (page === "classrooms") view = <Classrooms />;
  else if (page === "classroom") view = <Students classroomId={a} />;
  else if (page === "students" || page === "child") view = <Students filter={a || "all"} />;
  else if (page === "new") view = <NewStudent classroomId={a || null} />;
  else if (page === "student") view = <Profile code={a} />;
  else if (page === "assess") view = <Assess code={a} />;
  else if (page === "texts") view = <Library />;
  else if (page === "review") view = <Review sid={a} />;
  else if (page === "letters") view = <Letters sid={a} />;
  else if (page === "assign") view = <Assign sid={a} />;
  else if (page === "reports") view = <Reports />;
  else if (page === "report") view = <Report sid={a} />;
  else if (page === "disclosure") view = <AdminDisclosure onReset={() => force((x) => x + 1)} />;
  else view = <Home />;

  return <TeacherShell s={s} here={page} rk={`${parts.join("/")}:${rev}`}>{view}</TeacherShell>;
}

initReadingA11y();
render(<App />, document.getElementById("app"));
