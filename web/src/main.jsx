import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import "@fontsource/ibm-plex-sans-arabic/400.css";
import "@fontsource/ibm-plex-sans-arabic/600.css";
import "@fontsource/ibm-plex-sans-arabic/700.css";
import "@fontsource/baloo-bhaijaan-2/800.css";
import "./styles.css";
import { api, session, setUnauthorizedHandler } from "./api.js";
import { refreshDecisions } from "./decisions.jsx";
import { Art, ConfirmBtn, Icon, Toaster, go, num, ok, toast } from "./ui.jsx";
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

// Teacher platform shell: full-screen workspace with a calm 3-item side navigation.
function TeacherShell({ s, here, rk, onReset, children }) {
  const [pending, setPending] = useState(0);
  const demo = s.ws === "demo";
  useEffect(() => {
    let live = true;
    const load = () => api("/api/decisions").then((d) => live && setPending(d.items.length)).catch(() => {});
    load();
    const f = () => { if (!document.hidden) load(); };
    window.addEventListener("nabrah:decisions", load);
    document.addEventListener("visibilitychange", f);
    return () => { live = false; window.removeEventListener("nabrah:decisions", load); document.removeEventListener("visibilitychange", f); };
  }, [rk]);

  const nav = [
    ["home", "الرئيسية", "home"],
    ["students", "الطلاب", "user"],
    ["assess", "تقييم جديد", "play"],
  ];
  const navKey = { student: "students", new: "students", report: "students", reports: "students", review: "home", letters: "home", assign: "home", texts: "assess" }[here] || here;

  const resetDemo = async () => {
    try {
      await api("/api/reset", { method: "POST", body: {} });
      ok("أُعيد ضبط العرض");
      refreshDecisions();
      go("home");
      onReset();
    } catch (e) { toast(e.message, true); }
  };

  return (
    <div class="app-shell">
      <aside class="side">
        <div class="side-head">
          <a class="side-brand" href="#/home">
            <span class="side-logo"><Art n="logo-mark" w={20} cls="invert" /></span>
            <span>نبرة</span>
          </a>
          {demo && <span class="tag a sp">تجريبي</span>}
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
          {demo && (
            <ConfirmBtn class="snav" confirmLabel="تأكيد إعادة الضبط؟" onConfirm={resetDemo}>
              <Icon n="next" s={18} /><span>إعادة ضبط العرض</span>
            </ConfirmBtn>
          )}
          {!demo && s.role === "admin" && (
            <a href="#/admin/eval" class="snav" data-to="admin" title="الإدارة والبحث">
              <Icon n="shield" s={18} /><span>الإدارة</span>
            </a>
          )}
          <button class="snav" onClick={out} title="خروج" aria-label="خروج">
            <Icon n="out" s={18} /><span>خروج</span>
          </button>
          <a href="#/disclosure" class={`side-meta ${here === "disclosure" ? "on" : ""}`} aria-current={here === "disclosure" ? "page" : undefined}>
            إفصاح تقني
          </a>
        </div>
      </aside>
      <main class="main-col">
        <div class="view" key={rk}>{children}</div>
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
  ["data", "التصدير والحذف"], ["disclosure", "الإفصاح"],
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
            <span class="side-logo"><Art n="logo-mark" w={20} cls="invert" /></span>
            <span>نبرة · إدارة</span>
          </a>
          {demo && <span class="tag a sp">تجريبي</span>}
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
  useEffect(() => { setUnauthorizedHandler(() => { session.clear(); toast("انتهت الجلسة، سجّل الدخول", true); go("login"); force((x) => x + 1); }); }, []);
  const s = session.get();
  const [page, a] = [parts[0] || "home", parts[1]];
  const TITLES = { home: "الرئيسية", students: "الطلاب", new: "طالب جديد", student: "ملف الطالب", assess: "تقييم جديد", texts: "النصوص", review: "النتيجة", letters: "النتيجة", assign: "التدريب", reports: "التقارير", report: "التقرير", disclosure: "إفصاح النماذج", admin: "إدارة", child: "نبرة" };
  useEffect(() => {
    document.title = TITLES[page] ? `${TITLES[page]} · نبرة` : "نبرة";
    const h = document.querySelector("h2");
    if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
  }, [parts.join("/")]);

  if (!s) {
    if (page === "disclosure") {
      return (
        <div class="shell">
          <div class="body" style="max-width:860px">
            <div class="row"><a class="btn sm" href="#/login">رجوع</a></div>
            <AdminDisclosure />
          </div>
          <Toaster />
        </div>
      );
    }
    return <div class="shell"><Login onDone={() => { go("home"); force((x) => x + 1); }} /><Toaster /></div>;
  }
  if (s.role === "child") return <div class="shell"><Child key={s.student} s={s} onExit={(to) => { session.exitChild(); go(to || "home"); force((x) => x + 1); }} /><Toaster /></div>;
  if (page === "login" || page === "decisions") { go("home"); return null; }
  if (page === "class") { go("students"); return null; }
  if (page === "accuracy") { go(s.role === "admin" && s.ws !== "demo" ? "admin/accuracy" : "home"); return null; }

  if (page === "admin") {
    if (s.role !== "admin" || s.ws === "demo") { go("home"); return null; }
    if (!a || !ADMIN_VIEWS[a]) { go("admin/eval"); return null; }
    return <AdminShell s={s} sub={a} rk={parts.join("/")} />;
  }

  let view;
  if (page === "home") view = <Home />;
  else if (page === "students" || page === "child") view = <Students filter={a || "all"} />;
  else if (page === "new") view = <NewStudent />;
  else if (page === "student") view = <Profile code={a} />;
  else if (page === "assess") view = <Assess code={a} />;
  else if (page === "texts") view = <Library />;
  else if (page === "review") view = <Review sid={a} />;
  else if (page === "letters") view = <Letters sid={a} />;
  else if (page === "assign") view = <Assign sid={a} />;
  else if (page === "reports") view = <Reports />;
  else if (page === "report") view = <Report sid={a} />;
  else if (page === "disclosure") view = <AdminDisclosure />;
  else view = <Home />;

  return <TeacherShell s={s} here={page} rk={`${parts.join("/")}:${rev}`} onReset={() => force((x) => x + 1)}>{view}</TeacherShell>;
}

render(<App />, document.getElementById("app"));
