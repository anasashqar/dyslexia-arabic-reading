import { useEffect, useState } from "preact/hooks";
import { api, session } from "./api.js";
import { assignLocalStudentRoom, fetchClassrooms, mergeStudentsWithRooms, peekClassrooms } from "./classrooms_store.js";
import { EMPTY_INTAKE, GRADES, IntakeFields, PriorityTag } from "./intake.jsx";
import { Art, Btn, ErrorBox, Fold, Icon, SKILL, Skeleton, Who, go, nameOf, num, ok, rememberNames, toast, useLoad } from "./ui.jsx";

// «الطلاب»: full student table or filtered by classroom & MTSS tier, with instant search.
export const FILTERS = [
  ["all", "الكل"],
  ["priority", "أولوية مختص"],
  ["watch", "دعم صفي"],
  ["normal", "متابعة عادية"],
  ["unmeasured", "لم يُقَس بعد"],
];

export function Students({ filter = "all", classroomId = null }) {
  const [data, err, reload] = useLoad("/api/students");
  const [rooms, setRooms] = useState(peekClassrooms);
  const [q, setQ] = useState("");
  useEffect(() => {
    let live = true;
    fetchClassrooms().then((r) => live && setRooms(r)).catch(() => {});
    return () => { live = false; };
  }, []);
  const f = FILTERS.some(([k]) => k === filter) ? filter : "all";
  const cid = classroomId != null ? Number(classroomId) : null;
  const rowsAll = data ? mergeStudentsWithRooms(data.students, rooms) : null;
  const room = cid != null ? rooms.find((c) => Number(c.id) === cid) : null;
  const rows = rowsAll ? (cid != null ? rowsAll.filter((r) => Number(r.classroom_id) === cid) : rowsAll) : null;
  useEffect(() => { if (rowsAll) rememberNames(rowsAll); }, [data]);

  const pass = (r, k) => {
    if (k === "all") return true;
    const tier = (r.screening || {}).tier || "unmeasured";
    return tier === k;
  };
  const query = q.trim().toLowerCase();
  const list = rows
    ? rows.filter((r) =>
        pass(r, f) &&
        (!query ||
          nameOf(r.code, r.name).toLowerCase().includes(query) ||
          (r.grade || "").toLowerCase().includes(query) ||
          (r.classroom_name || "").toLowerCase().includes(query) ||
          (r.code || "").toLowerCase().includes(query))
      )
    : null;

  const newHref = cid != null ? `#/new/${cid}` : "#/new";

  return (
    <div class="body">
      <div class="row">
        {cid != null && <a class="btn sm" href="#/classrooms">الصفوف</a>}
        <h2>{room ? room.name : "الطلاب"}</h2>
        {room && <span class="tag m">{room.grade === "روضة" ? "روضة" : `الصف ${room.grade}`}</span>}
        <a class="btn g sm sp" href={newHref}><Icon n="plus" s={16} /> إضافة طالب</a>
      </div>
      <ErrorBox msg={err} retry={reload} />
      {!rows && !err && <Skeleton rows={3} />}
      {rows && rows.length === 0 && (
        <div class="card empty">
          <Art n="empty-class" w={140} />
          <b>{room ? `لا طلاب في ${room.name} بعد` : "لا طلاب بعد"}</b>
          <a class="btn g" href={newHref}><Icon n="plus" s={18} /> إضافة طالب</a>
        </div>
      )}
      {rows && rows.length > 0 && (
        <>
          <div class="row stu-bar">
            <div class="search-wrap">
              <Icon n="search" s={16} />
              <input type="search" value={q} onInput={(e) => setQ(e.target.value)} placeholder="ابحث سريعاً باسم الطالب أو الصف..." aria-label="بحث عن طالب" />
              {q && <button type="button" class="search-x" aria-label="مسح البحث" onClick={() => setQ("")}>×</button>}
            </div>
            {cid == null && (
              <div class="row" role="group" aria-label="تصفية">
                {FILTERS.map(([k, t]) => {
                  const cnt = rows.filter((r) => pass(r, k)).length;
                  if (k !== "all" && cnt === 0 && f !== k) return null;
                  return (
                    <a class={`btn sm ${f === k ? "sel" : ""}`} href={`#/students/${k}`} aria-current={f === k ? "true" : undefined} data-f={k} key={k}>
                      {t} <span class="tag m">{num(cnt)}</span>
                    </a>
                  );
                })}
              </div>
            )}
          </div>
          {list.length === 0 ? (
            <div class="card empty">
              <b>لا نتائج مطابقة</b>
              <a class="btn sm" href={cid != null ? `#/classroom/${cid}` : "#/students/all"} onClick={() => setQ("")}>عرض الكل</a>
            </div>
          ) : (
            <div class="card scroll" style="padding:4px 12px">
              <table class="stu">
                <thead><tr>
                  <th>الطالب</th><th>الحالة</th><th title="دقة القراءة والسرعة (كلمة في الدقيقة)">القراءة</th><th>المهارة</th><th><span class="sr">إجراء</span></th>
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
                            {(r.classroom_name || r.grade) && (
                              <span class="stu-sub">{r.classroom_name || (r.grade === "روضة" ? "روضة" : `الصف ${r.grade}`)}</span>
                            )}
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
                          ? <a class="btn sm" href={`#/assess/${r.code}`} aria-label={`تقييم ${nameOf(r.code, r.name)}`}><Icon n="play" s={14} /> تقييم</a>
                          : <button class="btn sm" disabled aria-label={`تقييم ${nameOf(r.code, r.name)}`} title="موافقة ولي الأمر مطلوبة"><Icon n="play" s={14} /> تقييم</button>}</td>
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

/* ---------- New student + controlled grade/classroom dropdowns ---------- */
export function NewStudent({ classroomId = null }) {
  const [rooms, setRooms] = useState(peekClassrooms);
  const initCid = classroomId != null ? String(classroomId) : "";

  const [name, setName] = useState("");
  const [age, setAge] = useState("");
  const [grade, setGrade] = useState("الثاني");
  const [cid, setCid] = useState(initCid);
  const [agreed, setOk] = useState(false);
  const [research, setResearch] = useState(false);
  const [intake, setIntake] = useState(EMPTY_INTAKE);
  const bad = age !== "" && (+age < 4 || +age > 16);
  const isDemo = (session.get() || {}).ws === "demo";

  useEffect(() => {
    let live = true;
    fetchClassrooms().then((r) => live && setRooms(r)).catch(() => {});
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!rooms.length) return;
    const chosen = rooms.find((r) => String(r.id) === cid) || (initCid ? null : rooms[0]);
    if (chosen) {
      if (!cid) setCid(String(chosen.id));
      if (GRADES.includes(chosen.grade)) setGrade(chosen.grade);
    }
  }, [rooms.length]);

  const onRoomChange = (val) => {
    setCid(val);
    const chosen = rooms.find((r) => String(r.id) === val);
    if (chosen && GRADES.includes(chosen.grade)) setGrade(chosen.grade);
  };

  const save = async () => {
    try {
      const body = {
        name: name.trim(),
        age: age ? +age : null,
        grade,
        classroom_id: cid ? Number(cid) : null,
        consent: true,
        scopes: research ? ["record", "store", "research"] : ["record", "store"],
        intake,
      };
      const r = await api("/api/students", { method: "POST", body });
      assignLocalStudentRoom(r.student.code, cid ? Number(cid) : null);
      rememberNames(r.students);
      ok(`حُفظ: ${nameOf(r.student.code, r.student.name)}`);
      go(`student/${r.student.code}`);
    } catch (e) { toast(e.message, true); }
  };

  return (
    <div class="body" style="max-width:640px">
      <div class="row">
        <h2>طالب جديد</h2>
        <span class="tag m sp">مرحلة الكشف المبكر (روضة – الرابع)</span>
      </div>

      <div class="card" style="display:flex;flex-direction:column;gap:14px">
        <label>اسم الطالب
          <input type="text" value={name} maxLength={30} autoComplete="off" placeholder="مثال: محمد" onInput={(e) => setName(e.target.value)} />
        </label>
        <div class="grid2">
          {rooms.length > 0 && (
            <label>الصف / الشعبة
              <select value={cid} onChange={(e) => onRoomChange(e.target.value)}>
                <option value="">بدون صف محدد</option>
                {rooms.map((c) => <option key={c.id} value={String(c.id)}>{c.name} ({c.grade === "روضة" ? "روضة" : `الصف ${c.grade}`})</option>)}
              </select>
            </label>
          )}
          <label>المرحلة الدراسية
            <select value={grade} onChange={(e) => setGrade(e.target.value)}>
              {GRADES.map((g) => <option key={g} value={g}>{g === "روضة" ? "روضة (تمهيدي)" : `الصف ${g} الابتدائي`}</option>)}
            </select>
          </label>
          <label>العمر (اختياري)
            <input type="number" min="4" max="16" value={age} onInput={(e) => setAge(e.target.value)} aria-invalid={bad} placeholder="6 – 9 سنوات" />
            {bad && <span style="color:var(--amber);font-size:.85rem">بين 4 و16</span>}
          </label>
        </div>
        <label class="chk"><input type="checkbox" checked={agreed} onChange={(e) => setOk(e.target.checked)} /><span>موافقة ولي الأمر على التسجيل والمتابعة</span></label>
        {!isDemo && <Fold label="خيارات البحث"><label class="chk"><input type="checkbox" checked={research} onChange={(e) => setResearch(e.target.checked)} /><span>استخدام مجهول للبحث وتدريب النماذج</span></label></Fold>}
      </div>

      <div class="card" style="padding:12px 16px">
        <Fold label="بطاقة البداية (اختياري — اللهجة وفحص السمع والبصر)">
          <div style="margin-top:10px">
            <IntakeFields value={intake} onChange={setIntake} />
          </div>
        </Fold>
      </div>

      <div class="row">
        <Btn class="g" disabled={!agreed || bad} title={agreed ? "" : "تأكيد موافقة ولي الأمر مطلوب"} onClick={save}>حفظ</Btn>
        <a class="btn" href={classroomId ? `#/classroom/${classroomId}` : "#/students"}>إلغاء</a>
      </div>
    </div>
  );
}
