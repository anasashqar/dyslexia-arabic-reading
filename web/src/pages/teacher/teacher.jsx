import { useState } from "preact/hooks";
import { api, session } from "../../lib/api.js";
import { ACTIVITY_META, activityKindForItem } from "../../game/planner.js";
import { goNext } from "../../components/decisions.jsx";
import { Btn, CODE, ErrorBox, Icon, Skeleton, codeOf, go, ok, toast, useLoad } from "../../components/ui.jsx";

const Err = ErrorBox;

/* ---------- Assign ---------- */
export function Assign({ sid }) {
  const [data, err] = useLoad(`/api/practice/${sid}`, [sid]);
  const [pick, setPick] = useState(null);
  if (err) return <div class="body"><Err msg={err} /></div>;
  if (!data) return <div class="body"><Skeleton rows={3} /></div>;
  const items = data.items || [];
  const chosen = pick || items.map((i) => i.item_id);
  const toggle = (id) => setPick(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
  const send = async () => {
    try { await api(`/api/sessions/${sid}/assign`, { method: "POST", body: { item_ids: chosen } }); ok(`أُسند ${chosen.length} ${chosen.length === 1 ? "كلمة" : "كلمات"} للتدريب`); await goNext(sid); }
    catch (e) { toast(e.message, true); }
  };
  // one step from the result to the child: assign the chosen words and hand the device over
  const deliver = async () => {
    try {
      await api(`/api/sessions/${sid}/assign`, { method: "POST", body: { item_ids: chosen } });
      const stu = (await api(`/api/sessions/${sid}`)).session.student_id;
      session.enterChild(await api("/api/child-token", { method: "POST", body: { student_id: stu, text_id: null } }));
      go("child");
    } catch (e) { toast(e.message, true); }
  };
  return (
    <div class="body">
      <h2>التدريب</h2>
      {items.length === 0 && <div class="card muted">لا كلمات للتدريب</div>}
      <div class="card" style="display:flex;flex-direction:column;gap:8px">
        {items.map((it) => {
          const badge = (ACTIVITY_META[activityKindForItem(it)] || {}).badge || "";
          return (
            <label class="chk" key={it.item_id}>
              <input type="checkbox" checked={chosen.includes(it.item_id)} onChange={() => toggle(it.item_id)} />
              <b style="font-size:1.2rem">{it.target_display || it.target}</b>
              <span class="tag m">{CODE[codeOf(it)]}</span>
              {badge && <span class="tag p">{badge}</span>}
            </label>
          );
        })}
      </div>
      <div class="row"><a class="btn" href={`#/review/${sid}`}>رجوع</a><Btn class="sp" disabled={chosen.length === 0} title={chosen.length ? "إسناد للتسليم لاحقاً" : "اختر كلمة واحدة على الأقل"} onClick={send}>حفظ لوقت لاحق</Btn><Btn class="g" disabled={chosen.length === 0} title={chosen.length ? "" : "اختر كلمة واحدة على الأقل"} onClick={deliver}><Icon n="lock" s={20} /> سلّم للطفل</Btn></div>
    </div>
  );
}
