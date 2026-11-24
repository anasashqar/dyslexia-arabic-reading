import { useEffect, useState } from "preact/hooks";
import { api } from "../../lib/api.js";
import { DemoStepsBar } from "../../lib/demo_flow.jsx";
import { NextBar } from "../../components/decisions.jsx";
import { DecisionBar } from "./result.jsx";
import { PriorityTag, dialectLabel } from "../../components/intake.jsx";
import { CODE, ErrorBox, Icon, Skeleton, Who, codeOf, num, speak, useLoad } from "../../components/ui.jsx";

// «التقرير»: clean 3-block printable Teacher & Parent report, strictly scoped to THIS session (no cross-date mixing).
const AFTER = { ok: "سليمة", unmeasured: "غير مقيسة" };

export function Report({ sid }) {
  const [data, err] = useLoad(`/api/sessions/${sid}`, [sid]);
  const [sum, setSum] = useState(null);
  const [tab, setTab] = useState("t");
  const [ack, setAck] = useState(false);
  useEffect(() => {
    if (data) api(`/api/students/${data.session.student_id}/summary`).then(setSum).catch(() => setSum({ student: {}, progress: { letters: [], reading: [], speed: [] } }));
  }, [data]);
  if (err) return <div class="body"><ErrorBox msg={err} /></div>;
  if (!data || !sum) return <div class="body"><Skeleton rows={3} /></div>;

  const res = data.session, sm = data.summary;
  const parent = tab === "p";
  const confirmed = (res.diagnostics || []).filter((d) => d.confirmed === true);
  const re = data.rereads[0];
  const after = {};
  if (re) (re.comparisons || []).forEach((c) => { after[c.word] = c.after_status; });
  const date = new Date(sm.created_at * 1000).toLocaleDateString("ar-u-nu-latn");
  const total = re ? re.total_confirmed || 0 : 0;
  const left = re ? Math.max(total - (re.improved_count || 0), 0) : 0;
  const words = confirmed.map((d) => d.clean_word).join("، ");
  const refText = (res.events || []).map((e) => e.word).join(" ");

  // Strictly session-scoped baseline: only compare against an EARLIER reading (never pull a newer session into an older report!)
  const priorReads = ((sum.progress && sum.progress.reading) || []).filter((p) => p.id !== sid && p.ts < sm.created_at);
  const baseRead = priorReads.length ? priorReads[0] : null;
  const sessionAcc = sm.accuracy != null ? sm.accuracy : (sm.total_words ? Math.round(100 * Math.max(sm.total_words - confirmed.length, 0) / sm.total_words) : null);
  const sessionWpm = sm.speed_wpm;
  const scr = sum.screening || null;

  return (
    <div class="body">
      <DemoStepsBar active={4} />
      <div class="row no-print">
        <h2>التقرير</h2>
        <Who code={res.student_id} size="sm" href={`#/student/${res.student_id}`} />
        <button class={`btn sm ${tab === "t" ? "sel" : ""}`} onClick={() => setTab("t")}>معلم</button>
        <button class={`btn sm ${tab === "p" ? "sel" : ""}`} onClick={() => setTab("p")}>أهل</button>
        {parent && <label class="chk sp"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /><span>راجعه المعلم</span></label>}
        <button class={`btn sm ${parent ? "" : "sp"}`} disabled={parent && !ack} onClick={() => window.print()}><Icon n="lines" s={15} /> طباعة</button>
      </div>

      <div class="paper" data-sec="paper" data-v={parent ? "parent" : "teacher"}>
        {/* Block 1: Clean Header */}
        <div class="rp-head" data-sec="meta">
          <div class="row" style="gap:10px">
            <Who code={res.student_id} size="lg" />
            {sum.student.grade && <span class="tag m">الصف {sum.student.grade}</span>}
            <span class="muted">{date}</span>
            <span class="muted sp" style="font-weight:700">تقرير القراءة · نبرة</span>
          </div>
          {!parent && scr && (
            <div class="row" style="gap:6px" data-sec="intake-summary">
              <PriorityTag screening={scr} />
              {sum.intake && sum.intake.home_dialect && <span class="tag m">اللهجة: {dialectLabel(sum.intake.home_dialect)}</span>}
              {scr.sensory_alert && <span class="tag a">تحقق من السمع والبصر</span>}
            </div>
          )}
        </div>

        {/* Block 2: Session-Scoped 3-Card Metrics Strip */}
        <div class="rp-kpis" data-sec="measures">
          <div class="rp-kpi" data-m="reading">
            <span class="muted">دقة القراءة والسرعة</span>
            <div class="row" style="gap:8px">
              <b data-c="last">{sessionAcc != null ? `${num(sessionAcc)}٪` : "—"}</b>
              {sessionWpm != null && <span class="tag m">{num(sessionWpm)} ك/د</span>}
            </div>
            {!parent && baseRead && baseRead.value != null && (
              <span class="muted" style="font-size:0.78rem">السابق: {num(baseRead.value)}٪</span>
            )}
          </div>

          <div class="rp-kpi" data-sec="reread">
            <span class="muted">أثر التدريب (إعادة الجملة)</span>
            {re ? (
              <>
                <b>قبل {num(total)} متعثرة ← بعد {num(left)}</b>
                {!parent && re.wcpm_before != null && re.wcpm_after != null && (
                  <span class="muted" style="font-size:0.78rem">السرعة: {num(re.wcpm_before)} ← {num(re.wcpm_after)} ك/د</span>
                )}
              </>
            ) : <b class="muted">لم تُسجَّل بعد</b>}
          </div>

          <div class="rp-kpi" data-sec="transfer">
            <span class="muted">انتقال الأثر (كلمات جديدة)</span>
            {res.transfer && res.transfer.total > 0 ? (
              <>
                <b>{num(res.transfer.correct_count)}/{num(res.transfer.total)} كلمات جديدة</b>
                <div class="row" style="gap:4px">
                  {(res.transfer.items || []).map((w) => (
                    <span class={`tag ${w.correct ? "" : parent ? "m" : "a"}`} key={w.word_id || w.target}>
                      <Icon n={w.correct ? "chk" : "x"} s={12} /> {w.display || w.target}
                    </span>
                  ))}
                </div>
              </>
            ) : <b class="muted">لم يُسجَّل بعد</b>}
          </div>
        </div>

        {parent && (
          <div class="parent-note" data-sec="parent-note">
            <div>قرأ الطفل اليوم جملة قصيرة.{confirmed.length ? ` اشتغلنا على ${confirmed.length === 1 ? "كلمة" : "كلمات"}: ${words}.` : " لم نحتج إلى تدريب خاص."} ننصح بقراءة قصيرة يومية معه، بلا استعجال.</div>
            {refText && <div class="row no-print"><button class="btn p sm" onClick={() => speak(refText)}><Icon n="spk" s={15} /> اسمع الجملة</button></div>}
          </div>
        )}

        {/* Block 3: Words Table */}
        <div>
          <h4 style="margin-bottom:6px">الكلمات التي تدرّب عليها الطالب</h4>
          <table class="tbl" data-sec="words">
            <thead><tr><th>الكلمة</th>{!parent && <th>نوع الخطأ</th>}<th>النتيجة بعد التدريب</th></tr></thead>
            <tbody>
              {confirmed.length === 0 && <tr><td colspan={parent ? 2 : 3} class="muted">لا أخطاء مؤكَّدة</td></tr>}
              {confirmed.map((d) => {
                const st = re ? (AFTER[after[d.clean_word]] || "متعثرة") : "لم تُسجَّل";
                return (
                  <tr key={d.diag_index}>
                    <td><b>{d.clean_word}</b></td>
                    {!parent && <td>{CODE[codeOf(d)]}</td>}
                    <td><span class={`tag ${st === "سليمة" ? "" : st === "متعثرة" ? "a" : "m"}`}>{st}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div class="muted" style="font-size:.82rem">تقرير تربوي مساند لقرار المعلم، ولا يُعدّ تشخيصاً طبياً.</div>
      </div>

      {/* Integrated Decision + Next Footer */}
      {data.rereads.length > 0 && (
        <div class="card rp-foot no-print" data-sec="decision">
          {!parent && (
            <div class="row" style="gap:10px">
              <b style="font-size:0.94rem">قرار المعلم:</b>
              <DecisionBar sid={sid} session={res} rereads={data.rereads} />
            </div>
          )}
          <div class="sp"><NextBar sid={sid} /></div>
        </div>
      )}
    </div>
  );
}
