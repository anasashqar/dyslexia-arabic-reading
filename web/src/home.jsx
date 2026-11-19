import { useEffect } from "preact/hooks";
import { api } from "./api.js";
import { LABEL, HINT, ago, refreshDecisions } from "./decisions.jsx";
import { Art, ErrorBox, Icon, SKILL, Skeleton, Who, num, rememberNames, useLoad } from "./ui.jsx";

// «الرئيسية»: one unified metrics strip + two calm panels (decisions inbox & class skill summary).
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

  // Real class-level skill distribution derived solely from stored student summaries.
  const skillCounts = {};
  (rows || []).forEach((r) => {
    const sk = r.level && r.level.skill_id;
    if (sk) skillCounts[sk] = (skillCounts[sk] || 0) + 1;
  });
  const skillList = Object.entries(skillCounts).sort((a, b) => b[1] - a[1]);
  const measuredAcc = (rows || []).map((r) => r.level && r.level.accuracy && r.level.accuracy.value).filter((v) => v != null);
  const avgAcc = measuredAcc.length ? Math.round(measuredAcc.reduce((a, b) => a + b, 0) / measuredAcc.length) : null;

  return (
    <div class="body">
      <div class="row">
        <h2>الرئيسية</h2>
        <div class="row sp">
          <a class="btn sm" href="#/new"><Icon n="plus" s={16} /> طالب</a>
          <a class="btn p sm" href="#/assess"><Icon n="play" s={16} /> سلّم للطفل</a>
        </div>
      </div>

      {(!rows || rows.length > 0) && (
        <div class="tiles">
          {TILES.map(([k, t, ic]) => (
            <a class="tile" href={`#/students/${k}`} data-k={k} key={k}>
              <span class="tile-n">{count(k) == null ? "…" : num(count(k))}</span>
              <span class="tile-t"><Icon n={ic} s={15} /> {t}</span>
            </a>
          ))}
        </div>
      )}

      <div class="cols w">
        <div class="pane">
          <div class="card">
            <div class="row" style="margin-bottom:8px">
              <h3 class="sec">ينتظرك</h3>
              {items && items.length > 0 && <span class="tag a">{num(items.length)}</span>}
            </div>
            <ErrorBox msg={derr} retry={reload} />
            {!items && !derr && <Skeleton rows={2} />}
            {items && items.length === 0 && (
              <div class="empty"><Art n="empty-data" w={140} /><b>لا قرارات</b><a class="btn g sm" href="#/assess"><Icon n="plus" s={16} /> تقييم جديد</a></div>
            )}
            {items && items.length > 0 && (
              <div class="dec-list">
                {items.map((it) => (
                  <a class="dec" href={it.target} key={`${it.type}:${it.session_id}`} data-type={it.type}>
                    <Who code={it.student_id} name={it.name} />
                    <span class={`tag ${it.type === "result" ? "" : "a"}`}>{LABEL[it.type]}</span>
                    {(it.count > 0 || it.type === "result") && <span class="tag m" title={HINT[it.type]}>{it.type === "result" ? `${num(it.count)}/${num(it.total)}` : num(it.count)}</span>}
                    {it.data_origin === "demo" && <span class="tag p">بالغ / تجريبي</span>}
                    <span class="muted sp" style="font-size:0.85rem">{ago(it.ts)}</span>
                    <Icon n="next" s={18} />
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>

        <div class="pane">
          <div class="card">
            <div class="row" style="margin-bottom:10px">
              <h3 class="sec">الصف</h3>
              {avgAcc != null && <span class="tag">متوسط الدقة {num(avgAcc)}٪</span>}
              <a class="link sp" href="#/students/all">الكل <Icon n="next" s={15} /></a>
            </div>
            {rows && rows.length === 0 && (
              <div class="empty"><Art n="empty-class" w={140} /><b>لا طلاب بعد</b><a class="btn g sm" href="#/new"><Icon n="plus" s={16} /> طالب</a></div>
            )}
            {rows && rows.length > 0 && skillList.length === 0 && (
              <div class="muted" style="padding:10px 0">تظهر المهارات المستهدفة بعد أول مراجعة.</div>
            )}
            {rows && rows.length > 0 && skillList.length > 0 && (
              <div>
                {skillList.map(([sk, n]) => (
                  <div class="sbar" key={sk}>
                    <span>{SKILL[sk] || sk}</span>
                    <div class="sbar-t"><i class={n >= 2 ? "low" : ""} style={`width:${Math.round((n / rows.length) * 100)}%`} /></div>
                    <b>{num(n)}</b>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
