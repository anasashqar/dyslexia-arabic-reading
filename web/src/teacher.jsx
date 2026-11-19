import { useState } from "preact/hooks";
import { api, session } from "./api.js";
import { goNext } from "./decisions.jsx";
import { Btn, ErrorBox, ERR, Icon, Skeleton, go, ok, toast, useLoad } from "./ui.jsx";

const Err = ErrorBox;

/* ---------- Assign ---------- */
export function Assign({ sid }) {
  const [data, err] = useLoad(() => api(`/api/practice/${sid}`), [sid]);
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
      <div class="row"><h2>التدريب</h2><span class="tag m">من الأخطاء المؤكَّدة فقط</span></div>
      {items.length === 0 && <div class="card muted">لا كلمات للتدريب. أكّد خطأً واحداً على الأقل.</div>}
      <div class="card" style="display:flex;flex-direction:column;gap:8px">
        {items.map((it) => (
          <label class="chk" key={it.item_id}><input type="checkbox" checked={chosen.includes(it.item_id)} onChange={() => toggle(it.item_id)} /><b style="font-size:1.2rem">{it.target_display || it.target}</b><span class="tag m">{ERR[it.error_type] || it.error_type}</span></label>
        ))}
      </div>
      <div class="row"><a class="btn" href={`#/review/${sid}`}>رجوع</a><Btn class="sp" disabled={chosen.length === 0} title={chosen.length ? "إسناد للتسليم لاحقاً" : "اختر كلمة واحدة على الأقل"} onClick={send}>إسناد</Btn><Btn class="g" disabled={chosen.length === 0} title={chosen.length ? "" : "اختر كلمة واحدة على الأقل"} onClick={deliver}><Icon n="lock" s={20} /> سلّم للطفل</Btn></div>
    </div>
  );
}
