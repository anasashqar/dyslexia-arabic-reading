import { useRef, useState } from "preact/hooks";
import { api, session } from "./api.js";
import { Art, ErrorBox, Icon, Skeleton, fmtDate, toast, useLoad } from "./ui.jsx";

// «الدقة»: the teacher misreads letters on purpose, records in their own browser, and sees how much the system caught.
const MIMES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
const pct = (v) => (v == null ? "—" : `${Math.round(v * 100)}٪`);

function Recorder({ planned, onDone }) {
  const [state, setState] = useState("idle");
  const mr = useRef(null);
  const chunks = useRef([]);
  const begin = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MIMES.find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || "";
      mr.current = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunks.current = [];
      mr.current.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      mr.current.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const type = mr.current.mimeType || "audio/webm";
        const ext = type.includes("mp4") ? "mp4" : type.includes("ogg") ? "ogg" : "webm";
        const form = new FormData();
        form.append("audio", new Blob(chunks.current, { type }), `rec.${ext}`);
        form.append("selftest", "1");
        form.append("planned", JSON.stringify(planned));
        setState("busy");
        try { await onDone(await api("/api/probes/letters/new/audio", { method: "POST", form })); }
        catch (e) { toast(e.message, true); }
        setState("idle");
      };
      mr.current.start();
      setState("rec");
    } catch { toast("لم نتمكن من استخدام الميكروفون", true); }
  };
  const stop = () => mr.current && mr.current.state !== "inactive" && mr.current.stop();
  if (state === "busy") return <div class="row"><span class="spin" aria-hidden="true" /><span class="muted">لحظة…</span></div>;
  return state === "rec"
    ? <button class="btn g lg" onClick={stop}><span class="spin" aria-hidden="true" /> انتهيت</button>
    : <button class="btn p lg" onClick={begin} aria-label="سجّل"><Icon n="mic" s={26} /> سجّل</button>;
}

const Stat = ({ n, t, k }) => <div class="stat3" data-k={k}><b>{n}</b><span>{t}</span></div>;

// the two plain numbers
const Plain = ({ recall, precision, small }) => (
  <div class="grid2" data-sec="plain">
    <div class="card plain"><span>من أخطائك رصد</span><b data-k="recall">{pct(recall)}</b></div>
    <div class="card plain"><span>من إنذاراته صحّ</span><b data-k="precision">{pct(precision)}</b>{small && <span class="tag a" title="أقل من 20 خطأ متعمَّد: صورة تقريبية لا قياس">عينة صغيرة</span>}</div>
  </div>
);

const OUT = {
  caught: ["chk", "رصد", ""], missed: ["x", "فاته", "a"], false_alarm: ["warn", "أنذر خطأً", "a"], ok: ["chk", "سليم", "m"],
};

function Detail({ t }) {
  const c = t.comparison;
  const rows = c.rows.filter((r) => r.planned || r.flagged || r.unread);
  return (
    <div style="display:flex;flex-direction:column;gap:12px" data-sec="compare">
      <div class="card"><div class="stats3">
        <Stat k="planned" n={c.planned_n} t="أخطأتَ عمداً" /><Stat k="caught" n={c.caught} t="رصد النظام" />
        <Stat k="missed" n={c.missed} t="فاته" /><Stat k="false" n={c.false_alarms} t="أنذر خطأً" />
      </div></div>
      <Plain recall={c.recall} precision={c.precision} />
      {t.incomplete && <span class="tag a" style="align-self:flex-start" title="لم تُقرأ كل الحروف، فلا تدخل في المجموع">ناقصة</span>}
      <div class="card scroll"><table class="lrows"><thead><tr><th>الحرف</th><th>أخطأتَ عمداً</th><th>رصد النظام</th><th>النتيجة</th></tr></thead><tbody>
        {rows.length === 0 && <tr><td colspan="4" class="muted">لا حروف مميّزة</td></tr>}
        {rows.map((r) => {
          const [ic, lab, cls] = r.unread ? ["minus", "لم يُقرأ", "m"] : OUT[r.outcome];
          return (
            <tr key={r.index} data-o={r.unread ? "unread" : r.outcome}>
              <td><b class="item-big">{r.vocalized}</b></td>
              <td>{r.planned ? <span aria-label="نعم" title="نعم"><Icon n="x" s={18} /></span> : <span class="muted" aria-label="لا">—</span>}</td>
              <td>{r.flagged ? <span class="row" style="gap:6px;justify-content:center;flex-wrap:nowrap" aria-label="نعم" title={r.heard ? `سمع: ${r.heard}` : "نعم"}><Icon n="x" s={18} /><span class="muted">{r.heard}</span></span> : <span class="muted" aria-label="لا">—</span>}</td>
              <td><span class={`tag ${cls}`}><Icon n={ic} s={14} /> {lab}</span></td>
            </tr>
          );
        })}
      </tbody></table></div>
    </div>
  );
}

export function Accuracy() {
  const [cfg] = useLoad(() => api("/api/probes/letters/items"));
  const [tests, err, reload] = useLoad(() => api("/api/selftests"));
  const [sel, setSel] = useState([]);
  const [shown, setShown] = useState(null);
  const admin = (session.get() || {}).role === "admin";
  const list = tests ? tests.tests : null;
  const cur = list && list.length ? (list.find((t) => t.id === shown) || list[0]) : null;
  const toggle = (i) => setSel(sel.includes(i) ? sel.filter((x) => x !== i) : [...sel, i].sort((a, b) => a - b));
  const done = async (r) => { setShown(r.session_id); reload(); };

  return (
    <div class="body">
      <div class="row"><h2>الدقة</h2><span class="tag m">بالغ</span>
        {admin && <a class="btn sm sp" href="#/admin/eval"><Icon n="chk" s={16} /> التقييم</a>}</div>
      <ErrorBox msg={err} retry={reload} />
      <div class="row"><h3 class="sec">اختر</h3><span class="tag m" title="حروف ستخطئ فيها عمداً" data-sel>{sel.length}</span></div>
      <div class="lgrid" role="group" aria-label="الحروف التي ستخطئ فيها">
        {cfg ? cfg.items.map((x) => (
          <button class="lcell" data-s={sel.includes(x.index) ? "err" : "ok"} key={x.index} aria-pressed={sel.includes(x.index)} onClick={() => toggle(x.index)}>{x.vocalized}</button>
        )) : <Skeleton rows={2} />}
      </div>
      <div class="row" style="gap:14px">
        <Recorder planned={sel} onDone={done} />
      </div>

      {!tests && !err && <Skeleton rows={2} />}
      {tests && !cur && <div class="empty"><Art n="empty-data" w={160} /><b>لا اختبارات بعد</b></div>}
      {cur && (
        <>
          <div class="row"><h3 class="sec">المقارنة</h3><span class="muted">{fmtDate(cur.ts)}</span>{cur.data_origin === "demo" && <span class="tag p">بالغ / تجريبي</span>}</div>
          <Detail t={cur} />
          <h3 class="sec">السجل</h3>
          <div class="card" style="display:flex;flex-direction:column;gap:10px" data-sec="history">
            <div class="row"><span class="muted">اختبارات</span><b>{tests.totals.tests}</b><span class="muted">أخطأتَ عمداً</span><b>{tests.totals.planned_n}</b></div>
            <Plain recall={tests.totals.recall} precision={tests.totals.precision} small={tests.totals.small} />
            <div role="group" aria-label="الاختبارات" style="display:flex;flex-direction:column;gap:6px">
              {list.map((t) => (
                <button class={`btn srow-b ${cur.id === t.id ? "sel" : ""}`} key={t.id} aria-pressed={cur.id === t.id} onClick={() => setShown(t.id)}>
                  <span>{fmtDate(t.ts)}</span>
                  <span class="tag" title="رصد">{t.comparison.caught}/{t.comparison.planned_n}</span>
                  <span class="tag a" title="أنذر خطأً">{t.comparison.false_alarms}</span>
                  {t.incomplete && <span class="tag a">ناقصة</span>}
                  {t.data_origin === "demo" && <span class="tag p">بالغ / تجريبي</span>}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
