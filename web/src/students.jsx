import { useEffect, useState } from "preact/hooks";
import { api } from "./api.js";
import { EMPTY_INTAKE, GRADES, IntakeFields, PriorityTag } from "./intake.jsx";
import { Art, Btn, ErrorBox, Fold, Icon, SKILL, Skeleton, Who, fmtDate, go, nameOf, num, ok, rememberNames, toast, useLoad } from "./ui.jsx";

// «الطلاب»: simple, familiar class table with early-attention filter and quick search.
export const FILTERS = [
  ["all", "الكل"],
  ["attention", "يحتاج متابعة"],
  ["week", "قُيّموا هذا الأسبوع"],
  ["training", "يتدربون"],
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
      {rows && rows.length === 0 && <div class="empty"><Art n="empty-class" w={180} /><b>لا طلاب بعد</b><a class="btn g" href="#/new"><Icon n="plus" s={18} /> طالب</a></div>}
      {rows && rows.length > 0 && (
        <>
          <div class="row" role="group" aria-label="تصفية">
            {FILTERS.map(([k, t]) => (
              <a class={`btn sm ${f === k ? "sel" : ""}`} href={`#/students/${k}`} aria-current={f === k ? "true" : undefined} data-f={k} key={k}>{t} <span class="tag m">{num(rows.filter((r) => pass(r, k)).length)}</span></a>
            ))}
            <input type="search" value={q} onInput={(e) => setQ(e.target.value)} placeholder="بحث..." aria-label="بحث عن طالب" style="width:170px;min-height:36px;padding:4px 12px;margin-inline-start:auto" />
          </div>
          {list.length === 0 ? (
            <div class="empty"><b>لا طلاب هنا</b><a class="btn sm" href="#/students/all" onClick={() => setQ("")}>الكل</a></div>
          ) : (
            <div class="card scroll" style="padding:6px 12px">
              <table class="stu">
                <thead><tr>
                  <th>الطالب</th><th>الصف</th><th>المتابعة</th><th>الحروف</th><th title="الكلمات الصحيحة بعد مراجعتك">دقة القراءة</th><th title="كلمة في الدقيقة">السرعة</th>
                  <th>المهارة</th><th>آخر تقييم</th><th><span class="sr">تقييم</span></th>
                </tr></thead>
                <tbody>
                  {list.map((r) => {
                    const lv = r.level || {};
                    const L = lv.letters, A = lv.accuracy;
                    const scr = r.screening;
                    return (
                      <tr key={r.code} data-code={r.code} onClick={(e) => { if (!e.target.closest("a,button")) go(`student/${r.code}`); }}>
                        <td><Who code={r.code} name={r.name} href={`#/student/${r.code}`} />{!r.consent && <span class="tag a" title="موافقة ولي الأمر ناقصة">موافقة</span>}</td>
                        <td>{r.grade || <span class="muted">—</span>}</td>
                        <td>
                          <PriorityTag screening={scr} />
                          {scr && scr.sensory_alert && <span class="tag a" title="تحقق من فحص السمع والبصر">سمع/بصر</span>}
                        </td>
                        <td>{!L ? <span class="muted">—</span> : L.stage === "assigned" ? <span class="tag m">بانتظار الطفل</span>
                          : <><b>{num(L.correct)}/{num(L.read)}</b>{L.incomplete && <span class="tag a" title="لم تُقرأ كل الحروف">ناقصة</span>}{L.auto && !L.incomplete && <span class="tag a" title="بلا مراجعتك">آلي</span>}</>}</td>
                        <td>{A ? <><b>{num(A.value)}٪</b>{A.auto && <span class="tag a" title="بلا مراجعتك">آلي</span>}</> : <span class="muted">—</span>}</td>
                        <td>{lv.wpm != null ? <b>{num(lv.wpm)}</b> : <span class="muted">—</span>}</td>
                        <td>{lv.skill_id ? <span class="tag p">{SKILL[lv.skill_id] || lv.skill_id}</span> : <span class="muted">—</span>}</td>
                        <td>{lv.last_ts ? fmtDate(lv.last_ts) : <span class="muted">—</span>}</td>
                        <td>{r.consent
                          ? <a class="btn sm ico" href={`#/assess/${r.code}`} aria-label={`تقييم ${nameOf(r.code, r.name)}`} title="تقييم جديد"><Icon n="play" s={16} /></a>
                          : <button class="btn sm ico" disabled aria-label={`تقييم ${nameOf(r.code, r.name)}`} title="موافقة ولي الأمر مطلوبة"><Icon n="play" s={16} /></button>}</td>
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
  const [touchedIntake, setTouchedIntake] = useState(false);
  const bad = age !== "" && (+age < 4 || +age > 16);

  const onIntake = (next) => { setIntake(next); setTouchedIntake(true); };

  const save = async () => {
    try {
      const body = {
        name: name.trim(),
        age: age ? +age : null,
        grade,
        consent: true,
        scopes: research ? ["record", "store", "research"] : ["record", "store"],
        ...(touchedIntake ? { intake } : {}),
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
        <Fold label="خيارات البحث"><label class="chk"><input type="checkbox" checked={research} onChange={(e) => setResearch(e.target.checked)} /><span>استخدام مجهول للبحث وتدريب النماذج</span></label></Fold>
      </div>

      <div class="card" style="display:flex;flex-direction:column;gap:12px">
        <div class="row">
          <h3 class="sec">2. بطاقة البداية (لأول مرة)</h3>
          <span class="muted" style="font-size:0.84rem">تساعد على تفسير التقييم والكشف المبكر</span>
        </div>
        <IntakeFields value={intake} onChange={onIntake} />
      </div>

      <div class="row">
        <Btn class="g" disabled={!agreed || bad} title={agreed ? "" : "تأكيد موافقة ولي الأمر مطلوب"} onClick={save}>حفظ</Btn>
        <a class="btn" href="#/students">إلغاء</a>
      </div>
    </div>
  );
}
