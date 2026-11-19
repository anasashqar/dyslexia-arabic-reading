import { useEffect } from "preact/hooks";
import { api } from "./api.js";
import { LABEL, HINT, ago, refreshDecisions } from "./decisions.jsx";
import { Art, ErrorBox, Icon, Skeleton, Who, num, rememberNames, useLoad } from "./ui.jsx";

// «الرئيسية»: what waits for the teacher (the decisions inbox) and the class in four numbers. Every number opens the filtered list.
const TILES = [["all", "الطلاب", "user"], ["week", "قُيّموا هذا الأسبوع", "chk"], ["training", "يتدربون", "grid"], ["waiting", "بانتظار الطفل", "lock"]];

export function Home() {
  const [dec, derr, reload] = useLoad(() => api("/api/decisions"));
  const [stu] = useLoad(() => api("/api/students"));
  useEffect(() => {
    const f = () => { if (!document.hidden) reload(); };
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, []);
  useEffect(() => { if (dec) refreshDecisions(); }, [dec]);
  const items = dec ? dec.items : null;
  const rows = stu ? stu.students : null;
  useEffect(() => { if (rows) rememberNames(rows); }, [stu]);
  const count = (k) => (rows ? (k === "all" ? rows.length : rows.filter((r) => r.flags && r.flags[k]).length) : null);

  return (
    <div class="body">
      <h2>الرئيسية</h2>
      <div class="cols w">
        <div class="pane">
          <h3 class="sec">ينتظرك</h3>
          <ErrorBox msg={derr} retry={reload} />
          {!items && !derr && <Skeleton rows={2} />}
          {items && items.length === 0 && (
            <div class="empty"><Art n="empty-data" w={160} /><b>لا قرارات</b><a class="btn g" href="#/assess"><Icon n="plus" s={18} /> تقييم جديد</a></div>
          )}
          <div style="display:flex;flex-direction:column;gap:10px">
            {items && items.map((it) => (
              <a class="card row dec" href={it.target} key={`${it.type}:${it.session_id}`} data-type={it.type}>
                <Who code={it.student_id} name={it.name} />
                <span class={`tag ${it.type === "result" ? "" : "a"}`}>{LABEL[it.type]}</span>
                {(it.count > 0 || it.type === "result") && <span class="tag m" title={HINT[it.type]}>{it.type === "result" ? `${it.count}/${it.total}` : it.count}</span>}
                {it.data_origin === "demo" && <span class="tag p">بالغ / تجريبي</span>}
                <span class="muted sp">{ago(it.ts)}</span>
                <Icon n="next" s={20} />
              </a>
            ))}
          </div>
        </div>
        <div class="pane">
          <h3 class="sec">الصف</h3>
          {rows && rows.length === 0 && <div class="empty"><Art n="empty-class" w={160} /><b>لا طلاب بعد</b><a class="btn g" href="#/new"><Icon n="plus" s={18} /> طالب</a></div>}
          {(!rows || rows.length > 0) && (
            <div class="tiles">
              {TILES.map(([k, t, ic]) => (
                <a class="tile" href={`#/students/${k}`} data-k={k} key={k}>
                  <span class="tile-n">{count(k) == null ? "…" : num(count(k))}</span>
                  <span class="tile-t"><Icon n={ic} s={16} /> {t}</span>
                </a>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
