import { useRef, useState } from "preact/hooks";
import { api, audioUrl } from "./api.js";
import { Art, Btn, ErrorBox, Fold, Icon, Skeleton, Who, ok, toast, useLoad } from "./ui.jsx";

// Evaluation, settings (thresholds), labeling queue and batch upload. Numbers appear only with enough data.
const pct = (c) => (c && c.value != null ? `${Math.round(c.value * 100)}٪` : null);
const Cell = ({ c }) => (pct(c)
  ? <span title={c.ci ? `${Math.round(c.ci[0] * 100)}–${Math.round(c.ci[1] * 100)}٪` : ""}>{pct(c)} <span class="tag m">{c.n}</span></span>
  : <span class="muted" title="أقل من الحد الأدنى من القرارات">لا توجد بيانات كافية ({c ? c.n : 0})</span>);
const TYPE = {
  phonetic_substitution: "إبدال صوتي", visual_dot_substitution: "نقاط متشابهة", letter_transposition: "تبديل مواضع",
  vowel_length_or_diacritic: "حركات ومدود", vowel_migration: "حركات ومدود", morphological_substitution: "صرفي",
  omission: "حذف", intra_word_omission: "حذف", hesitation_or_self_correction: "تردد", hesitation_pause: "تردد",
  lexical_or_guessing_substitution: "استبدال كلمة", decoding_substitution: "فك الترميز", all: "الكل",
};

export function AdminEval() {
  const [group, setGroup] = useState("child");
  const [d, err, reload] = useLoad(() => api(`/api/eval?group=${group}`), [group]);
  const exportAll = async () => {
    try {
      const r = await api("/api/export");
      const b = await r.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(b); a.download = "nabrah_labels.json"; a.click();
      ok("نُزّل التصدير (رموز فقط، بلا صوت)");
    } catch (e) { toast(e.message, true); }
  };
  return (
    <div class="body">
      <div class="row"><h2>التقييم</h2>
        <button class={`btn sm ${group === "child" ? "sel" : ""}`} onClick={() => setGroup("child")}>أطفال</button>
        <button class={`btn sm ${group === "adult" ? "sel" : ""}`} onClick={() => setGroup("adult")}>بالغ / تجريبي</button>
        <Btn class="sm sp" onClick={exportAll}>تصدير</Btn></div>
      <ErrorBox msg={err} retry={reload} />
      {!d && !err && <Skeleton rows={3} />}
      {d && d.decided === 0 && <div class="empty"><Art n="empty-data" w={200} /><b>لا توجد بيانات بعد</b></div>}
      {d && d.decided > 0 && (
        <>
          {group === "adult" && <span class="tag p" style="align-self:flex-start">بالغ / تجريبي</span>}
          <div class="card scroll"><table><thead><tr><th>النوع</th><th>الدقة (precision)</th></tr></thead><tbody>
            {Object.entries(d.precision).map(([t, c]) => <tr><td>{TYPE[t] || t}</td><td><Cell c={c} /></td></tr>)}
          </tbody></table></div>
          <div class="card scroll"><table><thead><tr><th>جلسات روجعت بالكامل</th><th>الاستدعاء</th><th>الإنذار الكاذب</th></tr></thead><tbody>
            <tr><td>{d.complete.sessions}</td><td><Cell c={d.complete.recall} /></td><td><Cell c={d.complete.false_alarm} /></td></tr>
          </tbody></table></div>
          <div class="card">
            <h4 style="margin-bottom:6px" title="تُضبط العتبة على بقية الأطفال وتُقاس على الطفل المستثنى">Leave-One-Child-Out</h4>
            {!d.loco.enough ? <span class="muted">لا توجد بيانات كافية ({d.loco.children} من 3 أطفال)</span> : (
              <table><thead><tr><th>الطفل</th><th>العتبة</th><th>دقة</th><th>استدعاء</th><th>إنذار كاذب</th></tr></thead><tbody>
                {d.loco.folds.map((f) => (
                  <tr><td><Who code={f.child} size="sm" /></td><td dir="ltr">{f.threshold}</td>
                    <td>{f.precision != null ? `${Math.round(f.precision * 100)}٪` : "—"}</td>
                    <td>{f.recall != null ? `${Math.round(f.recall * 100)}٪` : "—"}</td>
                    <td>{f.false_alarm != null ? `${Math.round(f.false_alarm * 100)}٪` : "—"}</td></tr>
                ))}
              </tbody></table>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export function AdminSettings() {
  const [cur, , reload] = useLoad(() => api("/api/settings/thresholds"));
  const [prop, setProp] = useState(null);
  const [t, setT] = useState(null);
  const [wi, setWi] = useState(null);
  const val = t || cur;
  const recal = async () => { try { setProp(await api("/api/eval/recalibrate", { method: "POST", body: { threshold: 0, group: "child" } })); } catch (e) { toast(e.message, true); } };
  const apply = async (score) => {
    try { await api("/api/settings/thresholds", { method: "POST", body: { score, omit: cur.omit, gap: cur.gap } }); ok("طُبّقت العتبة على التحليلات الجديدة"); setProp(null); reload(); }
    catch (e) { toast(e.message, true); }
  };
  const slide = async (k, v) => {
    setT({ ...val, [k]: +v });
    if (k === "score") { try { setWi(await api("/api/eval/whatif", { method: "POST", body: { threshold: +v, group: "child" } })); } catch { /* keep the last result */ } }
  };
  const save = async () => { try { await api("/api/settings/thresholds", { method: "POST", body: val }); ok("حُفظت العتبات"); setT(null); reload(); } catch (e) { toast(e.message, true); } };
  return (
    <div class="body" style="max-width:600px">
      <h2>الإعدادات</h2>
      <div class="row"><span class="tag m">العتبة الحالية <b dir="ltr">{cur ? cur.score : "…"}</b></span><Btn class="p sp" onClick={recal}>إعادة معايرة</Btn></div>
      {prop && (prop.proposal == null ? <div class="card muted">{prop.message}</div> : (
        <div class="card" style="display:flex;flex-direction:column;gap:8px">
          <div class="row"><b>المقترحة</b><span dir="ltr">{prop.proposal}</span></div>
          <table><thead><tr><th /><th>الحالية</th><th>المقترحة</th></tr></thead><tbody>
            <tr><td>دقة</td><td><Cell c={prop.current.precision} /></td><td><Cell c={prop.proposed.precision} /></td></tr>
            <tr><td>استدعاء</td><td><Cell c={prop.current.recall} /></td><td><Cell c={prop.proposed.recall} /></td></tr>
            <tr><td>إنذار كاذب</td><td><Cell c={prop.current.false_alarm} /></td><td><Cell c={prop.proposed.false_alarm} /></td></tr>
          </tbody></table>
          <div class="row"><Btn class="g" onClick={() => apply(prop.proposal)}>تطبيق</Btn><button class="btn" onClick={() => setProp(null)}>إلغاء</button></div>
        </div>
      ))}
      <Fold label="متقدم">
        {val && (
          <div class="card" style="display:flex;flex-direction:column;gap:10px">
            {[["score", "عتبة الكلمة", -3, 0, 0.05], ["omit", "عتبة الحذف", -6, 0, 0.1], ["gap", "فجوة التردد (ث)", 0.1, 2, 0.05]].map(([k, l, lo, hi, step]) => (
              <label>{l} <b dir="ltr">{val[k]}</b><input type="range" min={lo} max={hi} step={step} value={val[k]} onInput={(e) => slide(k, e.target.value)} style="width:100%" /></label>
            ))}
            {wi && <div class="muted">أثرها على الوسوم: دقة <Cell c={wi.precision} /> · استدعاء <Cell c={wi.recall} /> · إنذار كاذب <Cell c={wi.false_alarm} /></div>}
            <div class="row"><Btn class="g" onClick={save}>حفظ</Btn><button class="btn" disabled title="يلزم حجم بيانات أطفال كافٍ">ضبط النموذج</button></div>
          </div>
        )}
      </Fold>
    </div>
  );
}

export function AdminQueue() {
  const [d, err, reload] = useLoad(() => api("/api/queue"));
  const [skip, setSkip] = useState(0);
  const audio = useRef(null);
  const items = d ? d.items : [];
  const it = items[skip % Math.max(items.length, 1)];
  const play = () => {
    const a = audio.current;
    a.src = audioUrl(it.audio_url);
    a.onloadedmetadata = () => { a.currentTime = it.play_start || 0; a.play().catch(() => toast("تعذّر التشغيل", true)); };
    a.ontimeupdate = () => { if (a.currentTime >= (it.play_end || 0)) a.pause(); };
    a.load();
  };
  const label = async (v) => {
    try {
      await api("/api/confirm", { method: "POST", body: { session_id: it.session_id, student_id: it.student_id, decisions: [{ diag_index: it.diag_index, confirmed: v }] } });
      ok("سُجّل"); setSkip(0); reload();
    } catch (e) { toast(e.message, true); }
  };
  return (
    <div class="body" style="max-width:600px">
      <audio ref={audio} preload="none" />
      <div class="row"><h2>الوسم</h2>{d && <span class="tag m sp">{d.total} بانتظار</span>}</div>
      <ErrorBox msg={err} retry={reload} />
      {!d && !err && <Skeleton rows={2} />}
      {d && !it && <div class="empty"><Art n="empty-data" w={200} /><b>لا شيء بانتظار الوسم</b></div>}
      {it && (
        <div class="card" style="display:flex;flex-direction:column;gap:12px">
          <div class="row"><b style="font-size:1.6rem">{it.word}</b><Who code={it.student_id} size="sm" />
            {it.speaker_group === "adult" && <span class="tag p">بالغ / تجريبي</span>}<span class="tag a">{TYPE[it.error_type] || it.error_type}</span></div>
          <div class="row"><button class="btn p" onClick={play}><Icon n="play" s={18} /> اسمع</button>{it.observed_approx && <span class="muted">قرأ: <b>{it.observed_approx}</b></span>}</div>
          <div class="row"><Btn onClick={() => label(true)}><Icon n="x" s={18} /> خطأ</Btn><Btn onClick={() => label(false)}><Icon n="chk" s={18} /> سليم</Btn>
            <button class="btn sp" onClick={() => setSkip(skip + 1)}>تخطّي</button></div>
        </div>
      )}
      <div class="muted" title="الأقرب إلى العتبة أولاً: وسمها يفيد المعايرة أكثر">مرتّبة حسب الفائدة للمعايرة</div>
    </div>
  );
}

export function AdminUpload() {
  const [students] = useLoad(() => api("/api/students"));
  const [texts] = useLoad(() => api("/api/texts"));
  const [rows, setRows] = useState([]);
  const pick = (files) => setRows([...files].map((f) => {
    const m = f.name.match(/^(c\d+)_(\d+)_([A-Za-z0-9]+)\.\w+$/);
    return { f, code: m ? m[1] : "", text: "", group: "child", state: "" };
  }));
  const upd = (i, k, v) => setRows((cur) => cur.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const known = (code) => students && students.students.find((s) => s.code === code);
  const ready = (r) => r.code && known(r.code) && known(r.code).consent && r.text;
  const run = async () => {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!ready(r) || r.state === "ok") continue;
      upd(i, "state", "…");
      const form = new FormData();
      form.append("audio", r.f, r.f.name);
      form.append("reference_text", texts.texts.find((t) => String(t.id) === r.text).body);
      form.append("student_id", r.code);
      form.append("speaker_group", r.group);
      try { const res = await api("/api/analyze-live", { method: "POST", form }); setRows((cur) => cur.map((x, j) => (j === i ? { ...x, state: "ok", sid: res.session_id } : x))); }
      catch (e) { upd(i, "state", e.message); }
    }
    ok("انتهى التحليل");
  };
  return (
    <div class="body">
      <h2>رفع</h2>
      <label class="card empty" style="cursor:pointer"><Art n="mic-rings" w={150} /><b>اختر الملفات</b><span class="muted">WebM · MP4 · M4A · WAV</span>
        <input type="file" multiple accept="audio/*,video/mp4" style="display:none" onChange={(e) => pick(e.target.files)} /></label>
      {rows.length > 0 && (
        <>
          <div class="card scroll"><table><thead><tr><th>الملف</th><th>الطفل</th><th>النص</th><th>المجموعة</th><th /></tr></thead><tbody>
            {rows.map((r, i) => (
              <tr><td dir="ltr">{r.f.name}</td>
                <td>{r.code ? <Who code={r.code} size="sm" /> : <input type="text" style="width:70px" placeholder="c1" onInput={(e) => upd(i, "code", e.target.value)} aria-label="الرمز" />}
                  {r.code && !(known(r.code) && known(r.code).consent) && <span class="tag a">لا موافقة</span>}</td>
                <td><select value={r.text} onChange={(e) => upd(i, "text", e.target.value)} aria-label="النص" style="width:auto"><option value="">اختر</option>{texts && texts.texts.map((t) => <option value={t.id}>{t.title}</option>)}</select></td>
                <td><select value={r.group} onChange={(e) => upd(i, "group", e.target.value)} aria-label="المجموعة" style="width:auto"><option value="child">طفل</option><option value="adult">بالغ</option></select></td>
                <td>{r.state === "ok" ? <a href={`#/review/${r.sid}`}>مراجعة</a> : <span class="muted">{r.state}</span>}</td></tr>
            ))}
          </tbody></table></div>
          <div class="row"><span class="muted">ملف بلا موافقة أو نص لا يُحلَّل</span><Btn class="p sp" disabled={!rows.some(ready)} onClick={run}>تحليل {rows.filter(ready).length}</Btn></div>
        </>
      )}
    </div>
  );
}
