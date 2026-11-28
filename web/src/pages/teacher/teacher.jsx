import { useState } from "preact/hooks";
import { api, session } from "../../lib/api.js";
import { DemoStepsBar, setDemoFlow } from "../../lib/demo_flow.jsx";
import { ACTIVITY_META, activityKindForItem } from "../../game/planner.js";
import { goNext, refreshDecisions } from "../../components/decisions.jsx";
import { Btn, CODE, ErrorBox, Icon, Skeleton, Who, codeOf, go, ok, toast, useLoad } from "../../components/ui.jsx";

/* ---------- Assign («إسناد التدريب»): single source of truth for picking training words & handing off to child ---------- */
export function Assign({ sid }) {
  const [data, err] = useLoad(`/api/practice/${sid}`, [sid]);
  const [sess] = useLoad(`/api/sessions/${sid}`, [sid]);
  const [pick, setPick] = useState(null);
  const isDemo = (session.get() || {}).ws === "demo";

  if (err) {
    return (
      <div class="body" style="max-width:720px">
        <h2>إسناد التدريب</h2>
        <ErrorBox msg={err} />
        <div class="row"><a class="btn" href={`#/review/${sid}`}>رجوع للمراجعة</a></div>
      </div>
    );
  }
  if (!data) return <div class="body" style="max-width:720px"><Skeleton rows={3} /></div>;

  const items = data.items || [];
  const studentId = (sess && sess.session && sess.session.student_id) || data.student_id || "";
  const chosen = pick || items.map((i) => i.item_id);
  const toggle = (id) => setPick(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);

  const send = async () => {
    try {
      await api(`/api/sessions/${sid}/assign`, { method: "POST", body: { item_ids: chosen } });
      ok(`أُسند ${chosen.length} ${chosen.length === 1 ? "كلمة" : "كلمات"} للتدريب`);
      refreshDecisions();
      await goNext(sid);
    } catch (e) { toast(e.message, true); }
  };

  const deliver = async () => {
    try {
      await api(`/api/sessions/${sid}/assign`, { method: "POST", body: { item_ids: chosen } });
      const stu = studentId || (await api(`/api/sessions/${sid}`)).session.student_id;
      if (isDemo) setDemoFlow({ sid, student: stu });
      const tok = await api("/api/child-token", { method: "POST", body: { student_id: stu, text_id: null } });
      session.enterChild(isDemo ? { ...tok, direct: true } : tok);
      refreshDecisions();
      go("child");
    } catch (e) { toast(e.message, true); }
  };

  return (
    <div class="body" style="max-width:720px">
      <DemoStepsBar active={2} />
      <div class="row">
        <h2>إسناد التدريب</h2>
        {studentId && <Who code={studentId} size="sm" href={`#/student/${studentId}`} />}
      </div>

      {items.length === 0 ? (
        <div class="card muted">لا كلمات مؤكَّدة للتدريب في هذه الجلسة</div>
      ) : (
        <div class="card" style="display:flex;flex-direction:column;gap:10px" data-sec="assign-items">
          {items.map((it) => {
            const badge = (ACTIVITY_META[activityKindForItem(it)] || {}).badge || "";
            return (
              <label class="chk" key={it.item_id} style="padding:6px 4px;border-bottom:1px solid var(--line)">
                <input type="checkbox" checked={chosen.includes(it.item_id)} onChange={() => toggle(it.item_id)} />
                <b style="font-size:1.18rem">{it.target_display || it.target}</b>
                <span class="tag m">{CODE[codeOf(it)]}</span>
                {badge && <span class="tag p sp">{badge}</span>}
              </label>
            );
          })}
        </div>
      )}

      <div class="row">
        <a class="btn" href={`#/review/${sid}`}>رجوع</a>
        <Btn class="sp" disabled={chosen.length === 0} title={chosen.length ? "حفظ للتسليم لاحقاً" : "اختر كلمة واحدة على الأقل"} onClick={send}>
          حفظ لوقت لاحق
        </Btn>
        <Btn class="g" disabled={chosen.length === 0} title={chosen.length ? "" : "اختر كلمة واحدة على الأقل"} onClick={deliver}>
          <Icon n="lock" s={18} /> سلّم للطفل
        </Btn>
      </div>
    </div>
  );
}
