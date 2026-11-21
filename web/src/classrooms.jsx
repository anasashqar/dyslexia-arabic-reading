import { useEffect, useState } from "preact/hooks";
import { addClassroom, fetchClassrooms, mergeStudentsWithRooms, peekClassrooms, removeClassroom } from "./classrooms_store.js";
import { GRADES } from "./intake.jsx";
import { Btn, ConfirmBtn, Icon, go, num, ok, toast, useLoad } from "./ui.jsx";

// «الصفوف»: multi-classroom hub (hybrid backend + instant local fallback so it always works immediately).
export function Classrooms() {
  const [rooms, setRooms] = useState(peekClassrooms);
  const [stuData] = useLoad("/api/students");
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [grade, setGrade] = useState("الثاني");

  useEffect(() => {
    let live = true;
    fetchClassrooms().then((r) => live && setRooms(r)).catch(() => {});
    return () => { live = false; };
  }, []);

  const students = mergeStudentsWithRooms(stuData ? stuData.students : [], rooms);

  const create = async () => {
    try {
      const next = await addClassroom(name, grade);
      setRooms(next);
      setName("");
      setGrade("الثاني");
      setAdding(false);
      ok("أُضيف الصف");
    } catch (e) { toast(e.message, true); }
  };

  const remove = async (id) => {
    try {
      const next = await removeClassroom(id);
      setRooms(next);
      ok("حُذف الصف وبقي الطلاب في القائمة العامة");
    } catch (e) { toast(e.message, true); }
  };

  const statsOf = (cid) => {
    const mine = students.filter((s) => Number(s.classroom_id) === Number(cid));
    const tier = (t) => mine.filter((s) => (s.screening || {}).tier === t).length;
    return { total: mine.length, priority: tier("priority"), watch: tier("watch"), unmeasured: tier("unmeasured") };
  };

  const unassigned = students.filter((s) => s.classroom_id == null).length;

  return (
    <div class="body">
      <div class="row">
        <h2>الصفوف</h2>
        <button type="button" class="btn g sm sp" onClick={() => setAdding(!adding)}>
          <Icon n="plus" s={16} /> صف جديد
        </button>
      </div>

      {adding && (
        <div class="card" style="display:flex;flex-direction:column;gap:12px;max-width:560px">
          <h3 class="sec">إضافة صف جديد</h3>
          <div class="grid2">
            <label>اسم الصف أو الشعبة
              <input type="text" value={name} maxLength={30} placeholder="مثال: الثاني ب" autoFocus onInput={(e) => setName(e.target.value)} />
            </label>
            <label>المرحلة الدراسية
              <select value={grade} onChange={(e) => setGrade(e.target.value)}>
                {GRADES.map((g) => <option key={g} value={g}>{g === "روضة" ? "روضة (تمهيدي)" : `الصف ${g} الابتدائي`}</option>)}
              </select>
            </label>
          </div>
          <div class="row">
            <Btn class="g sm" disabled={!name.trim()} onClick={create}>حفظ الصف</Btn>
            <button type="button" class="btn sm" onClick={() => setAdding(false)}>إلغاء</button>
          </div>
        </div>
      )}

      {rooms.length === 0 && !adding && (
        <div class="card empty">
          <b>لا صفوف مضافة بعد</b>
          <span class="muted">أضف صفك الأول (مثل: الثاني أ) لتنظيم طلابك.</span>
          <button type="button" class="btn g" onClick={() => setAdding(true)}><Icon n="plus" s={18} /> صف جديد</button>
        </div>
      )}

      {rooms.length > 0 && (
        <div class="class-grid">
          {rooms.map((c) => {
            const st = statsOf(c.id);
            return (
              <div class="card class-card" key={c.id} role="button" tabIndex={0}
                onClick={(e) => { if (!e.target.closest("button,a")) go(`classroom/${c.id}`); }}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.target.closest("button,a")) go(`classroom/${c.id}`); }}>
                <div class="row">
                  <h3 class="sec" style="font-size:1.12rem">{c.name}</h3>
                  <span class="tag m sp">{c.grade === "روضة" ? "روضة" : `الصف ${c.grade}`}</span>
                </div>
                <div class="class-count">
                  <b>{num(st.total)}</b>
                  <span class="muted">{st.total === 1 ? "طالب" : "طلاب"}</span>
                </div>
                <div class="row" style="gap:6px;flex-wrap:wrap">
                  {st.priority > 0 && <span class="tag p">أولوية {num(st.priority)}</span>}
                  {st.watch > 0 && <span class="tag a">دعم صفي {num(st.watch)}</span>}
                  {st.unmeasured > 0 && <span class="tag m">لم يُقَس {num(st.unmeasured)}</span>}
                  {st.total > 0 && st.priority === 0 && st.watch === 0 && st.unmeasured === 0 && <span class="tag">متابعة مستقرة</span>}
                </div>
                <div class="row class-foot">
                  <a class="link" href={`#/classroom/${c.id}`}>فتح الطلاب <Icon n="next" s={14} /></a>
                  <span class="sp" onClick={(e) => e.stopPropagation()}>
                    <ConfirmBtn class="link muted" confirmLabel="تأكيد الحذف؟" onConfirm={() => remove(c.id)}>حذف</ConfirmBtn>
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {unassigned > 0 && (
        <div class="card row" style="padding:10px 14px">
          <span class="muted">يوجد {num(unassigned)} {unassigned === 1 ? "طالب" : "طلاب"} غير مرتبطين بصف محدد.</span>
          <a class="link sp" href="#/students/all">عرض كل الطلاب</a>
        </div>
      )}
    </div>
  );
}
