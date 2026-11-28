import { useEffect, useState } from "preact/hooks";
import { api } from "../../lib/api.js";
import { DemoStepsBar } from "../../lib/demo_flow.jsx";
import { NextBar, refreshDecisions } from "../../components/decisions.jsx";
import { CODE, ErrorBox, Icon, Skeleton, Who, codeOf, num, speak, useLoad } from "../../components/ui.jsx";

// «التقرير»: ONE unified, flat, calm printable reading report (no nested cards, no teacher/parent split, no redundant decision buttons).
const AFTER = { ok: "سليمة", unmeasured: "غير مقيسة" };

export function Report({ sid }) {
  const [data, err] = useLoad(`/api/sessions/${sid}`, [sid]);
  const [sum, setSum] = useState(null);
  useEffect(() => {
    if (!data) return;
    api(`/api/students/${data.session.student_id}/summary`).then(setSum).catch(() => setSum({ student: {}, progress: { letters: [], reading: [], speed: [] } }));
    if ((data.rereads || []).some((r) => !r.seen)) {
      api(`/api/sessions/${sid}/seen`, { method: "POST", body: {} }).then(refreshDecisions).catch(() => {});
    }
  }, [data, sid]);
  if (err) return <div class="body"><ErrorBox msg={err} /></div>;
  if (!data || !sum) return <div class="body"><Skeleton rows={3} /></div>;

  const res = data.session, sm = data.summary;
  const confirmed = (res.diagnostics || []).filter((d) => d.confirmed === true);
  const re = data.rereads[0];
  const after = {};
  if (re) (re.comparisons || []).forEach((c) => { after[c.word] = c.after_status; });
  const date = new Date(sm.created_at * 1000).toLocaleDateString("ar-u-nu-latn");
  const total = re ? re.total_confirmed || 0 : 0;
  const left = re ? Math.max(total - (re.improved_count || 0), 0) : 0;
  const words = confirmed.map((d) => d.clean_word).join("، ");
  const refText = (res.events || []).map((e) => e.word).join(" ");

  const sessionAcc = sm.accuracy != null ? sm.accuracy : (sm.total_words ? Math.round(100 * Math.max(sm.total_words - confirmed.length, 0) / sm.total_words) : null);
  const sessionWpm = sm.speed_wpm;

  return (
    <div class="body">
      <DemoStepsBar active={4} />
      <div class="row no-print">
        <h2>التقرير</h2>
        <Who code={res.student_id} size="sm" href={`#/student/${res.student_id}`} />
        <button class="btn sm sp" onClick={() => window.print()}><Icon n="lines" s={15} /> طباعة</button>
      </div>

      <div class="paper" data-sec="paper">
        <div class="rp-head" data-sec="meta">
          <div class="row" style="gap:10px">
            <Who code={res.student_id} size="lg" />
            {sum.student.grade && <span class="muted">الصف {sum.student.grade}</span>}
            <span class="muted sp">{date}</span>
          </div>
        </div>

        <div class="rp-strip" data-sec="measures">
          <div class="rp-stat" data-m="reading">
            <span class="muted">القراءة</span>
            <div>
              <b data-c="last">{sessionAcc != null ? `${num(sessionAcc)}٪` : "—"}</b>
              {sessionWpm != null && <span class="muted" style="margin-inline-start:8px">{num(sessionWpm)} ك/د</span>}
            </div>
          </div>

          <div class="rp-stat" data-sec="reread">
            <span class="muted">بعد التدريب</span>
            {re ? (
              <div>
                <b>قبل {num(total)} متعثرة ← بعد {num(left)}</b>
                {re.wcpm_before != null && re.wcpm_after != null && (
                  <span class="muted" style="margin-inline-start:8px;font-size:0.8rem">({num(re.wcpm_before)} ← {num(re.wcpm_after)} ك/د)</span>
                )}
              </div>
            ) : <b class="muted">لم تُسجَّل بعد</b>}
          </div>

          <div class="rp-stat" data-sec="transfer">
            <span class="muted">كلمات جديدة</span>
            {res.transfer && res.transfer.total > 0 ? (
              <div class="row" style="gap:6px">
                <b>{num(res.transfer.correct_count)}/{num(res.transfer.total)}</b>
                {(res.transfer.items || []).map((w) => (
                  <span class={`tag ${w.correct ? "" : "a"}`} key={w.word_id || w.target}>
                    <Icon n={w.correct ? "chk" : "x"} s={11} /> {w.display || w.target}
                  </span>
                ))}
              </div>
            ) : <b class="muted">لم يُسجَّل بعد</b>}
          </div>
        </div>

        <div>
          <h4 style="margin-bottom:6px;font-weight:600">كلمات التدريب</h4>
          <table class="tbl" data-sec="words">
            <thead><tr><th>الكلمة</th><th>النمط</th><th>بعد التدريب</th></tr></thead>
            <tbody>
              {confirmed.length === 0 && <tr><td colspan={3} class="muted">لا أخطاء مؤكَّدة</td></tr>}
              {confirmed.map((d) => {
                const st = re ? (AFTER[after[d.clean_word]] || "متعثرة") : "لم تُسجَّل";
                return (
                  <tr key={d.diag_index}>
                    <td><b>{d.clean_word}</b></td>
                    <td class="muted">{CODE[codeOf(d)]}</td>
                    <td><span class={`tag ${st === "سليمة" ? "" : st === "متعثرة" ? "a" : "m"}`}>{st}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div class="rp-note-line" data-sec="parent-note">
          <span>
            <b>ملخص للمنزل:</b> قرأ الطالب اليوم نصاً قصيراً{confirmed.length ? ` وتدرّب على: ${words}.` : "."} يُنصح بقراءة هادئة قصيرة يومياً بلا استعجال.
          </span>
          {refText && (
            <button type="button" class="btn sm no-print" onClick={() => speak(refText)}>
              <Icon n="spk" s={14} /> اسمع الجملة
            </button>
          )}
        </div>

        <div class="muted" style="font-size:.8rem">تقرير تربوي مساند، ولا يُعدّ تشخيصاً طبياً.</div>
      </div>

      <div class="rp-foot no-print">
        <a class="btn sm" href={`#/student/${res.student_id}`}>ملف الطالب</a>
        <div class="sp"><NextBar sid={sid} /></div>
      </div>
    </div>
  );
}
