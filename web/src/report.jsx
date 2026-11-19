import { useEffect, useState } from "preact/hooks";
import { api, session } from "./api.js";
import { NextBar } from "./decisions.jsx";
import { DecisionBar } from "./result.jsx";
import { measureRows, AUTO_TIP } from "./measures.jsx";
import { dialectLabel, sensoryLabel } from "./intake.jsx";
import { CODE, ErrorBox, Icon, Skeleton, Who, codeOf, num, speak, useLoad } from "./ui.jsx";

// «التقرير»: printable teacher & parent report. Parent view drops technical columns and adds calm home practice audio.
const AFTER = { ok: "سليمة", unmeasured: "غير مقيسة" };

export function Report({ sid }) {
  const [data, err] = useLoad(() => api(`/api/sessions/${sid}`), [sid]);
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
  const rows = measureRows(sum.progress, "first");
  const anyAuto = rows.some((r) => r.last.endsWith("*") || r.from.endsWith("*"));
  const teacher = (session.get() || {}).email || "—";
  const demo = data.meta.data_origin === "demo";
  const total = re ? re.total_confirmed || 0 : 0, left = re ? Math.max(total - (re.improved_count || 0), 0) : 0;
  const words = confirmed.map((d) => d.clean_word).join("، ");
  const refText = (res.events || []).map((e) => e.word).join(" ");

  return (
    <div class="body">
      <div class="row no-print"><h2>التقرير</h2>
        <Who code={res.student_id} size="sm" href={`#/student/${res.student_id}`} />
        <button class={`btn sm ${tab === "t" ? "sel" : ""}`} onClick={() => setTab("t")}>معلم</button>
        <button class={`btn sm ${tab === "p" ? "sel" : ""}`} onClick={() => setTab("p")}>أهل</button>
        {parent && <label class="chk sp"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /><span>راجعه المعلم</span></label>}
        <button class={`btn sm ${parent ? "" : "sp"}`} disabled={parent && !ack} onClick={() => window.print()}><Icon n="lines" s={16} /> طباعة</button></div>

      <div class="paper" data-sec="paper" data-v={parent ? "parent" : "teacher"}>
        <div class="row"><b class="rp-title">تقرير القراءة</b><span class="muted sp">نبرة</span></div>
        <table class="tbl meta" data-sec="meta"><tbody>
          <tr><th>الطالب</th><td><Who code={res.student_id} /></td><th>الصف</th><td>{sum.student.grade || "—"}</td></tr>
          <tr><th>التاريخ</th><td>{date}</td><th>المعلم</th><td>{teacher === "—" ? teacher : <bdi dir="ltr">{teacher}</bdi>}</td></tr>
        </tbody></table>

        {!parent && sum.screening && (
          <div class="row" style="gap:8px;font-size:0.9rem" data-sec="intake-summary">
            <b>المتابعة المبكرة:</b>
            <span>{sum.screening.label}</span>
            {sum.intake && sum.intake.home_dialect && <span class="muted">· اللهجة: {dialectLabel(sum.intake.home_dialect)}</span>}
            {sum.intake && <span class="muted">· السمع/البصر: {sensoryLabel(sum.intake.vision_hearing)}</span>}
            {(sum.screening.reasons || []).length > 0 && <span class="muted">· {sum.screening.reasons.join("، ")}</span>}
          </div>
        )}

        <h4>المقاييس</h4>
        <table class="tbl" data-sec="measures">
          <thead><tr><th>المقياس</th><th>الأول</th><th>الأحدث</th>{!parent && <th>التغيّر</th>}</tr></thead>
          <tbody>
            {rows.map((r) => <tr key={r.id} data-m={r.id}><td><b>{r.label}</b></td><td>{r.from === "—" ? r.last : r.from}</td><td data-c="last">{r.last}</td>{!parent && <td><bdi dir="ltr">{r.change}</bdi></td>}</tr>)}
          </tbody>
        </table>
        {anyAuto && !parent && <div class="muted" style="font-size:.85rem">{AUTO_TIP}</div>}

        {parent ? (
          <div class="parent-note" data-sec="parent-note">
            <div>قرأ الطفل اليوم جملة قصيرة.{confirmed.length ? ` اشتغلنا على ${confirmed.length === 1 ? "كلمة" : "كلمات"}: ${words}.` : " لم نحتج إلى تدريب خاص."} ننصح بقراءة قصيرة يومية معه، بلا استعجال.</div>
            {refText && <div class="row no-print"><button class="btn p sm" onClick={() => speak(refText)}><Icon n="spk" s={16} /> اسمع الجملة</button></div>}
          </div>
        ) : null}

        <h4>الكلمات</h4>
        <table class="tbl" data-sec="words">
          <thead><tr><th>الكلمة</th>{!parent && <th>النوع</th>}<th>إعادة الجملة</th></tr></thead>
          <tbody>
            {confirmed.length === 0 && <tr><td colspan={parent ? 2 : 3} class="muted">لا أخطاء مؤكَّدة</td></tr>}
            {confirmed.map((d) => <tr key={d.diag_index}><td><b>{d.clean_word}</b></td>{!parent && <td>{CODE[codeOf(d)]}</td>}<td>{re ? (AFTER[after[d.clean_word]] || "متعثرة") : "لم تُسجَّل"}</td></tr>)}
          </tbody>
        </table>

        <div class="row" data-sec="reread" style="gap:8px">
          <b>إعادة الجملة:</b>
          {re ? (
            <>
              <span>قبل {num(total)} متعثرة</span><Icon n="next" s={16} /><span>بعد {num(left)}</span>
              {!parent && re.wcpm_before != null && re.wcpm_after != null && <span class="muted">· {num(re.wcpm_before)} ← {num(re.wcpm_after)} ك/د</span>}
            </>
          ) : <span class="muted">لم تُسجَّل</span>}
        </div>
        {res.transfer && res.transfer.total > 0 && (
          <div class="row" data-sec="transfer" style="gap:8px">
            <b>انتقال الأثر (كلمات جديدة):</b>
            <span class={`tag ${res.transfer.correct_count >= Math.ceil(res.transfer.total * 0.6) ? "" : "a"}`}>
              {num(res.transfer.correct_count)}/{num(res.transfer.total)} كلمات جديدة
            </span>
            {(res.transfer.items || []).map((w) => (
              <span class={`tag ${w.correct ? "" : parent ? "m" : "a"}`} key={w.word_id || w.target}>
                <Icon n={w.correct ? "chk" : "x"} s={13} /> {w.display || w.target}
              </span>
            ))}
          </div>
        )}
        {!parent && <div class="muted" style="font-size:.85rem">وصفي، بلا معايير عمرية. تغيّر ملحوظ لا يعني أثراً مثبتاً.</div>}
      </div>

      {data.rereads.length > 0 && !parent && (
        <div class="card no-print" data-sec="decision" style="display:flex;flex-direction:row;align-items:center;gap:12px;flex-wrap:wrap">
          <h3 class="sec">القرار</h3>
          <DecisionBar sid={sid} session={res} rereads={data.rereads} />
        </div>
      )}
      {data.rereads.length > 0 && <NextBar sid={sid} />}
    </div>
  );
}
