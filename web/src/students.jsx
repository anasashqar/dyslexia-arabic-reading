import { useEffect, useState } from "preact/hooks";
import { api, session } from "./api.js";
import { EMPTY_INTAKE, GRADES, IntakeFields, PriorityTag } from "./intake.jsx";
import { Art, Btn, ErrorBox, Fold, Icon, SKILL, Skeleton, Who, go, nameOf, num, ok, rememberNames, toast, useLoad } from "./ui.jsx";

// «الطلاب»: clean 5-column overview table with 3 focused filters and quick search.
export const FILTERS = [
  ["all", "الكل"],
  ["attention", "يحتاج متابعة"],
  ["waiting", "بانتظار الطفل"],
];

export function Students({ filter = "all" }) {
  const [data, err, reload] = useLoad(() => api("/api/students"));
  const [q, setQ] = useState("");
  const f = FILTERS.some(([k]) => k === filter) ? filter : "all";
  const rows = data ? data.students : null;
  useEffect(() => { if (rows) rememberNames(rows); }, [data]);
  const pass = (r, k) => (k === "all" ? true : !!(r.flags && r.flags[k]));
  const query = q.trim();
  const list = rows ? rows.filter((r) => pass(r, f) && (!query || nameOf(r.code, r.name).includes(query) || (r.grade || "").includes(query))) : null;

  return (
    <div class="body">
      <div class="row">
        <h2>الطلاب</h2>
        <a class="btn g sm sp" href="#/new"><Icon n="plus" s={16} /> طالب</a>
      </div>
      <ErrorBox msg={err} retry={reload} />
      {!rows && !err && <Skeleton rows={3} />}
      {rows && rows.length === 0 && <div class="empty"><Art n="empty-class" w={160} /><b>لا طلاب بعد</b><a class="btn g" href="#/new"><Icon n="plus" s={18} /> طالب</a></div>}
      {rows && rows.length > 0 && (
        <>
          <div class="row" role="group" aria-label="تصفية">
            {FILTERS.map(([k, t]) => (
              <a class={`btn sm ${f === k ? "sel" : ""}`} href={`#/students/${k}`} aria-current={f === k ? "true" : undefined} data-f={k} key={k}>{t} <span class="tag m">{num(rows.filter((r) => pass(r, k)).length)}</span></a>
            ))}
            <input type="search" value={q} onInput={(e) => setQ(e.target.value)} placeholder="بحث..." aria-label="بحث عن طالب" style="width:170px;min-height:34px;padding:4px 12px;margin-inline-start:auto" />
          </div>
          {list.length === 0 ? (
            <div class="empty"><b>لا طلاب هنا</b><a class="btn sm" href="#/students/all" onClick={() => setQ("")}>الكل</a></div>
          ) : (
            <div class="card scroll" style="padding:4px 12px">
              <table class="stu">
                <thead><tr>
                  <th>الطالب</th><th>الحالة</th><th title="دقة القراءة والسرعة (كلمة في الدقيقة)">القراءة</th><th>المهارة</th><th><span class="sr">تقييم</span></th>
                </tr></thead>
                <tbody>
                  {list.map((r) => {
                    const lv = r.level || {};
                    const A = lv.accuracy;
                    const scr = r.screening;
                    return (
                      <tr key={r.code} data-code={r.code} onClick={(e) => { if (!e.target.closest("a,button")) go(`student/${r.code}`); }}>
                        <td>
                          <div class="stu-id">
                            <Who code={r.code} name={r.name} href={`#/student/${r.code}`} />
                            {r.grade && <span class="stu-sub">الصف {r.grade}</span>}
                            {!r.consent && <span class="tag a" title="موافقة ولي الأمر ناقصة">موافقة</span>}
                          </div>
                        </td>
                        <td><PriorityTag screening={scr} /></td>
                        <td>
                          {A || lv.wpm != null ? (
                            <span class="read-metric">
                              {A && <b>{num(A.value)}٪</b>}
                              {A && A.auto && <span class="tag a" title="بلا مراجعتك">آلي</span>}
                              {lv.wpm != null && <span class="muted">{num(lv.wpm)} ك/د</span>}
                            </span>
                          ) : <span class="muted">—</span>}
                        </td>
                        <td>{lv.skill_id ? <span class="tag p">{SKILL[lv.skill_id] || lv.skill_id}</span> : <span class="muted">—</span>}</td>
                        <td style="text-align:end">{r.consent
                          ? <a class="btn sm ico" href={`#/assess/${r.code}`} aria-label={`تقييم ${nameOf(r.code, r.name)}`} title="تقييم جديد"><Icon n="play" s={15} /></a>
                          : <button class="btn sm ico" disabled aria-label={`تقييم ${nameOf(r.code, r.name)}`} title="موافقة ولي الأمر مطلوبة"><Icon n="play" s={15} /></button>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* ---------- New student + first-time baseline intake ---------- */
export function NewStudent() {
  const [name, setName] = useState("");
  const [age, setAge] = useState("");
  const [grade, setGrade] = useState("");
  const [agreed, setOk] = useState(false);
  const [research, setResearch] = useState(false);
  const [intake, setIntake] = useState(EMPTY_INTAKE);
  const bad = age !== "" && (+age < 4 || +age > 16);
  const isDemo = (session.get() || {}).ws === "demo";

  const save = async () => {
    try {
      const body = {
        name: name.trim(),
        age: age ? +age : null,
        grade,
        consent: true,
        scopes: research ? ["record", "store", "research"] : ["record", "store"],
        intake,
      };
      const r = await api("/api/students", { method: "POST", body });
      rememberNames(r.students);
      ok(`حُفظ: ${nameOf(r.student.code, r.student.name)}`);
      go(`student/${r.student.code}`);
    } catch (e) { toast(e.message, true); }
  };

  return (
    <div class="body" style="max-width:720px">
      <h2>طالب جديد</h2>

      <div class="card" style="display:flex;flex-direction:column;gap:14px">
        <h3 class="sec">1. البيانات الأساسية والموافقة</h3>
        <label>الاسم<input type="text" value={name} maxLength={30} autoComplete="off" onInput={(e) => setName(e.target.value)} /></label>
        <div class="grid2">
          <label>العمر<input type="number" min="4" max="16" value={age} onInput={(e) => setAge(e.target.value)} aria-invalid={bad} />{bad && <span style="color:var(--amber);font-size:.85rem">بين 4 و16</span>}</label>
          <label>الصف
            <input type="text" list="nabrah-grades" value={grade} maxLength={20} onInput={(e) => setGrade(e.target.value)} placeholder="اختر أو اكتب" />
            <datalist id="nabrah-grades">{GRADES.map((g) => <option key={g} value={g} />)}</datalist>
          </label>
        </div>
        <label class="chk"><input type="checkbox" checked={agreed} onChange={(e) => setOk(e.target.checked)} /><span>موافقة ولي الأمر</span></label>
        {!isDemo && <Fold label="خيارات البحث"><label class="chk"><input type="checkbox" checked={research} onChange={(e) => setResearch(e.target.checked)} /><span>استخدام مجهول للبحث وتدريب النماذج</span></label></Fold>}
      </div>

      <div class="card" style="display:flex;flex-direction:column;gap:12px">
        <div class="row">
          <h3 class="sec">2. بطاقة البداية (لأول مرة)</h3>
          <span class="muted" style="font-size:0.84rem">تساعد على تفسير التقييم والكشف المبكر</span>
        </div>
        <IntakeFields value={intake} onChange={setIntake} />
      </div>

      <div class="row">
        <Btn class="g" disabled={!agreed || bad} title={agreed ? "" : "تأكيد موافقة ولي الأمر مطلوب"} onClick={save}>حفظ</Btn>
        <a class="btn" href="#/students">إلغاء</a>
      </div>
    </div>
  );
}
