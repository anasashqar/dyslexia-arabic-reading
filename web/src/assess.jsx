import { useEffect, useState } from "preact/hooks";
import { api, session } from "./api.js";
import { refreshDecisions } from "./decisions.jsx";
import { ConfirmBtn, ErrorBox, Icon, Skeleton, Btn, Who, go, num, ok, rememberNames, toast, useLoad } from "./ui.jsx";

// «تقييم جديد»: student -> type -> «سلّم للطفل». Shows text word counts & previews, and visible waiting tags for touch devices.
const CARDS = [["read", "قراءة نص", "lines"], ["letters", "الحروف", "grid"]];

export function Assess({ code }) {
  const [data, err, reload] = useLoad(() => api("/api/students"));
  const [texts] = useLoad(() => api("/api/texts"));
  const [stu, setStu] = useState(code || "");
  const [kind, setKind] = useState("");
  const [textId, setTextId] = useState("");
  const rows = data ? data.students : null;
  useEffect(() => { if (rows) rememberNames(rows); }, [data]);
  const me = rows && rows.find((r) => r.code === stu);

  const lettersWaiting = !!(me && me.letters && me.letters.stage === "assigned");
  const taskWaiting = !!(me && me.latest && ["assigned", "practiced"].includes(me.latest.stage));
  useEffect(() => { setKind(lettersWaiting ? "letters" : taskWaiting ? "task" : ""); setTextId(""); }, [stu, lettersWaiting, taskWaiting]);

  const ready = !!me && me.consent && (kind === "letters" || kind === "task" || (kind === "read" && textId));
  const cancelPending = async () => {
    try {
      await api(`/api/students/${stu}/cancel-pending`, { method: "POST", body: {} });
      ok("أُلغيت المهمة المعلّقة");
      refreshDecisions();
      reload();
    } catch (e) { toast(e.message, true); }
  };
  const deliver = async () => {
    try {
      if (kind === "letters") await api("/api/probes/letters/assign", { method: "POST", body: { student_id: stu } });
      const r = await api("/api/child-token", { method: "POST", body: { student_id: stu, text_id: kind === "read" ? +textId : null } });
      session.enterChild(r);
      go("child");
    } catch (e) { toast(e.message, true); }
  };
  const cards = [...(taskWaiting ? [["task", me.latest.stage === "practiced" ? "إعادة قراءة" : "تدريب", "play"]] : []), ...CARDS];

  return (
    <div class="body" style="max-width:780px">
      <h2>تقييم جديد</h2>
      <ErrorBox msg={err} />
      {!rows && !err && <Skeleton rows={2} />}
      {rows && (
        <div class="card" style="display:flex;flex-direction:column;gap:16px">
          <div>
            <h3 class="sec" style="margin-bottom:8px">الطالب</h3>
            {rows.length === 0 && <div class="empty"><b>لا طلاب بعد</b><a class="btn g" href="#/new"><Icon n="plus" s={18} /> طالب</a></div>}
            <div class="row pick" role="group" aria-label="الطالب">
              {rows.map((r) => (
                <button class={`btn ${stu === r.code ? "sel" : ""}`} key={r.code} disabled={!r.consent} aria-pressed={stu === r.code}
                  title={r.consent ? "" : "موافقة ولي الأمر مطلوبة"} onClick={() => setStu(r.code)}><Who code={r.code} name={r.name} size="sm" /></button>
              ))}
            </div>
          </div>

          {me && (
            <>
              <div>
                <div class="row" style="margin-bottom:8px">
                  <h3 class="sec">النوع</h3>
                  {(lettersWaiting || taskWaiting) && (
                    <ConfirmBtn class="link sp" confirmLabel="تأكيد الإلغاء؟" onConfirm={cancelPending}>إلغاء المهمة المعلّقة</ConfirmBtn>
                  )}
                </div>
                <div class="kinds" role="group" aria-label="النوع">
                  {cards.map(([k, t, ic]) => {
                    const off = (k === "read" && (lettersWaiting || taskWaiting));
                    return (
                      <button class={`kind ${kind === k ? "sel" : ""}`} key={k} data-k={k} aria-pressed={kind === k} disabled={off}
                        title={off ? "مهمة بانتظار الطفل" : ""} onClick={() => setKind(k)}>
                        <Icon n={ic} s={32} />
                        <b>{t}</b>
                        {k === "letters" && lettersWaiting && <span class="tag m">مسندة</span>}
                        {off && <span class="tag m">مهمة بانتظار الطفل</span>}
                      </button>
                    );
                  })}
                </div>
              </div>

              {kind === "read" && texts && (
                <div>
                  <div class="row" style="margin-bottom:8px">
                    <h3 class="sec">النص</h3>
                    <a class="link sp" href="#/texts">إدارة النصوص</a>
                  </div>
                  <div class="grid2" role="group" aria-label="النص">
                    {texts.texts.map((t) => {
                      const wc = (t.body || "").trim().split(/\s+/).filter(Boolean).length;
                      const preview = (t.tashkeel || t.body || "").slice(0, 62);
                      const picked = String(textId) === String(t.id);
                      return (
                        <button class={`text-card ${picked ? "sel" : ""}`} key={t.id} aria-pressed={picked} onClick={() => setTextId(String(t.id))}>
                          <div class="row">
                            <b>{t.title}</b>
                            <span class="tag m sp">{num(wc)} كلمة</span>
                          </div>
                          <span class="muted" style="font-size:0.86rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;width:100%">{preview}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div class="row" style="padding-top:6px">
                <Btn class="g lg" disabled={!ready} title={ready ? "" : "اختر النوع"} onClick={deliver}><Icon n="lock" s={22} /> سلّم للطفل</Btn>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
