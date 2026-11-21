import { useEffect } from "preact/hooks";
import { LABEL, HINT, ago, refreshDecisions } from "./decisions.jsx";
import { Art, ErrorBox, Icon, SKILL, Skeleton, Who, num, rememberNames, useLoad } from "./ui.jsx";

// «الرئيسية»: MTSS/RTI classroom tier breakdown (IDA) + teacher inbox + subskill small-group clustering.
const TIERS = [
  ["priority", "أولوية مختص", "مراجعة مكثّفة", "p"],
  ["watch", "دعم صفي", "تدريب موجَّه", "a"],
  ["normal", "متابعة عادية", "ضمن الصف", "g"],
  ["unmeasured", "لم يُقَس بعد", "بانتظار البداية", "m"],
];

export function Home() {
  const [dec, derr, reload] = useLoad("/api/decisions");
  const [stu] = useLoad("/api/students");
  useEffect(() => {
    const f = () => { if (!document.hidden) reload(); };
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, []);
  useEffect(() => { if (dec) refreshDecisions(); }, [dec]);

  const items = dec ? dec.items : null;
  const rows = stu ? stu.students : null;
  useEffect(() => { if (rows) rememberNames(rows); }, [stu]);

  const tierCount = (t) => (rows ? rows.filter((r) => (r.screening || {}).tier === t).length : null);

  // MTSS subskill small-group clustering: groups students sharing the same weak reading skill for targeted instruction.
  const groupsMap = {};
  (rows || []).forEach((r) => {
    const sk = r.level && r.level.skill_id;
    if (!sk) return;
    if (!groupsMap[sk]) groupsMap[sk] = [];
    groupsMap[sk].push(r);
  });
  const skillGroups = Object.entries(groupsMap).sort((a, b) => b[1].length - a[1].length);

  return (
    <div class="body">
      <div class="row">
        <h2>الرئيسية</h2>
        <div class="row sp" style="gap:8px">
          <a class="btn sm" href="#/classrooms"><Icon n="grid" s={15} /> الصفوف</a>
          <a class="btn g sm" href="#/new"><Icon n="plus" s={16} /> إضافة طالب</a>
        </div>
      </div>

      {(!rows || rows.length > 0) && (
        <div class="rti-tiles" aria-label="مستويات الدعم في الصف">
          {TIERS.map(([k, title, sub, tone]) => (
            <a class={`rti-tile ${tone}`} href={`#/students/${k}`} data-k={k} key={k}>
              <div class="rti-top">
                <span class="rti-n">{tierCount(k) == null ? "…" : num(tierCount(k))}</span>
                <span class={`rti-dot ${tone}`} aria-hidden="true" />
              </div>
              <b>{title}</b>
              <span class="muted">{sub}</span>
            </a>
          ))}
        </div>
      )}

      <div class="cols w">
        <div class="pane">
          <div class="card">
            <div class="row" style="margin-bottom:8px">
              <h3 class="sec">ينتظر قرارك</h3>
              {items && items.length > 0 && <span class="tag a">{num(items.length)}</span>}
            </div>
            <ErrorBox msg={derr} retry={reload} />
            {!items && !derr && <Skeleton rows={2} />}
            {items && items.length === 0 && (
              <div class="empty">
                <Art n="empty-data" w={120} />
                <b>لا قرارات معلّقة</b>
                <a class="btn g sm" href="#/students"><Icon n="user" s={16} /> اختر طالباً للتقييم</a>
              </div>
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
              <h3 class="sec">مجموعات الدعم الصغيرة</h3>
              <a class="link sp" href="#/students/all">كل الطلاب <Icon n="next" s={15} /></a>
            </div>
            {rows && rows.length === 0 && (
              <div class="empty">
                <Art n="empty-class" w={120} />
                <b>لا طلاب بعد</b>
                <a class="btn g sm" href="#/new"><Icon n="plus" s={16} /> إضافة طالب</a>
              </div>
            )}
            {rows && rows.length > 0 && skillGroups.length === 0 && (
              <div class="muted" style="padding:10px 0">
                تُجمَّع المجموعات تلقائياً بعد تأكيد أخطاء القراءة لمساعدتك في تدريب الطلاب ذوي الصعوبة المشتركة.
              </div>
            )}
            {rows && rows.length > 0 && skillGroups.length > 0 && (
              <div class="grp-list">
                {skillGroups.map(([sk, members]) => (
                  <div class="grp-item" key={sk}>
                    <div class="row" style="gap:8px">
                      <b>{SKILL[sk] || sk}</b>
                      <span class="tag m sp">{num(members.length)} {members.length === 1 ? "طالب" : "طلاب"}</span>
                    </div>
                    <div class="grp-chips">
                      {members.map((m) => (
                        <a class="grp-chip" href={`#/student/${m.code}`} key={m.code}>
                          <Who code={m.code} name={m.name} size="sm" />
                        </a>
                      ))}
                    </div>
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
