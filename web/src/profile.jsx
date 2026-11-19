import { useEffect, useState } from "preact/hooks";
import { api, session } from "./api.js";
import { Bars, LineChart, Legend } from "./charts.jsx";
import { Btn, ConfirmBtn, ErrorBox, Fold, Icon, KIND, SKILL, Skeleton, Spark, DECISION, Who, fmtDate, go, ok, rememberNames, rowStatus, toast, useLoad } from "./ui.jsx";

// «ملف الطالب»: how is this child and what do I do. Everything comes from GET /api/students/{code}/summary.
const TIP = "وصفي، بلا معايير عمرية";

function Metric({ title, value, unit, sub, auto, ts, values, id }) {
  return (
    <div class="card stat" data-m={id}>
      <div class="row" style="gap:6px"><h4>{title}</h4><span class="ico-tip" title={TIP} tabIndex={0} aria-label={TIP}><Icon n="info" s={16} /></span>
        {auto && <span class="tag a" title="بلا مراجعتك">آلي</span>}<span class="muted sp" style="font-size:.82rem">{ts ? fmtDate(ts) : ""}</span></div>
      <div class="kpi"><b>{value}</b>{unit && <span class="muted">{unit}</span>}</div>
      <div class="sub muted">{sub}</div>
      <Spark values={values} />
    </div>
  );
}

export function Profile({ code }) {
  const [d, err, reload] = useLoad(() => api(`/api/students/${code}/summary`), [code]);
  const [cases] = useLoad(() => (session.get() || {}).ws === "demo" ? api("/api/cases") : Promise.resolve(null), [code]);
  const [skills] = useLoad(() => api(`/api/student/${code}`), [code]);
  const [nm, setNm] = useState(null);  // the rename field under «المزيد» (null = untouched)
  useEffect(() => { if (d) rememberNames([d.student]); }, [d]);
  if (err) return <div class="body"><ErrorBox msg={err} /></div>;
  if (!d) return <div class="body"><Skeleton rows={3} /></div>;

  const me = d.student, lv = d.level, pr = d.progress, plan = d.plan;
  const L = lv.letters && lv.letters.stage === "recorded" ? lv.letters : null;
  const vals = (a) => a.map((x) => x.value);
  const sample = async (id) => {
    try { const r = await api(`/api/cases/${id}/evaluate`, { method: "POST", body: { student_id: code, session_id: `${code}_${Date.now()}` } }); go(`review/${r.session_id}`); }
    catch (e) { toast(e.message, true); }
  };
  const rename = async () => {
    try {
      const r = await api(`/api/students/${code}/name`, { method: "POST", body: { name: (nm ?? me.name ?? "").trim() } });
      rememberNames([r.student]); setNm(null); ok("حُفظ الاسم"); reload();
    } catch (e) { toast(e.message, true); }
  };
  const setConsent = async (on) => {
    try { await api(`/api/students/${code}/consent`, { method: on ? "POST" : "DELETE", body: on ? { scopes: ["record", "store"] } : undefined }); ok(on ? "سُجّلت الموافقة" : "سُحبت الموافقة"); reload(); }
    catch (e) { toast(e.message, true); }
  };
  const series = [
    { key: "letters", label: "الحروف", color: "var(--purple)", dash: "7 5", points: pr.letters.map((p) => ({ ts: p.ts, value: p.value, auto: p.auto })) },
    { key: "reading", label: "دقة القراءة", color: "var(--green)", points: pr.reading.map((p) => ({ ts: p.ts, value: p.value, auto: p.auto })) },
  ];

  return (
    <div class="body">
      <div class="row">
        <h2><Who code={code} name={me.name || ""} size="lg" /></h2>
        {me.grade && <span class="tag m">الصف {me.grade}</span>}
        {me.consent ? <span class="tag">موافقة موثّقة</span> : <span class="tag a">موافقة ناقصة</span>}
        {d.demo && <span class="tag p">بالغ / تجريبي</span>}
        <div class="row sp">
          {d.reports_sid && <a class="btn" href={`#/report/${d.reports_sid}`}><Icon n="lines" s={18} /> تقرير</a>}
          {me.consent
            ? <a class="btn p" href={`#/assess/${code}`}><Icon n="play" s={18} /> تقييم جديد</a>
            : <button class="btn p" disabled title="موافقة ولي الأمر مطلوبة"><Icon n="play" s={18} /> تقييم جديد</button>}
        </div>
      </div>

      <h3 class="sec sr-only-h">المستوى</h3>
      <div class="grid3">
        <Metric id="letters" title="الحروف" auto={L && L.auto} ts={lv.letters && lv.letters.ts} values={vals(pr.letters)}
          value={L ? `${L.correct}/${L.read}` : "—"}
          sub={!lv.letters ? "بلا قياس" : !L ? "بانتظار الطفل" : L.incomplete ? "ناقصة" : L.weak_sets.length
            ? <span class="row" style="gap:6px">{L.weak_sets.slice(0, 3).map((s) => <span class="tag a" key={s}>{s}</span>)}{L.weak_sets.length > 3 && <span class="muted">+{L.weak_sets.length - 3}</span>}</span> : "بلا أخطاء"} />
        <Metric id="reading" title="دقة القراءة" auto={lv.reading && lv.reading.auto} ts={lv.reading && lv.reading.ts} values={vals(pr.reading)}
          value={lv.reading ? `${lv.reading.value}٪` : "—"} sub={lv.reading ? `${lv.reading.correct} من ${lv.reading.total} كلمة` : "بلا قياس"} />
        <Metric id="speed" title="السرعة" ts={lv.speed && lv.speed.ts} values={vals(pr.speed)}
          value={lv.speed ? lv.speed.value : "—"} unit={lv.speed ? "ك/د" : ""} sub={lv.speed ? "كلمة في الدقيقة" : "بلا قياس"} />
      </div>

      <div class="prof">
        <div class="card" data-sec="errors">
          <h3 class="sec" style="margin-bottom:8px">الأخطاء</h3>
          {d.errors.length === 0 ? <div class="muted">لا أخطاء بعد</div> : <Bars rows={d.errors} />}
        </div>
        <div class="card" data-sec="plan" style="display:flex;flex-direction:column;gap:10px">
          <h3 class="sec">الخطة</h3>
          {plan.active ? (
            <>
              <div class="row"><b title={plan.active.skill_title}>{SKILL[plan.active.skill_id] || plan.active.skill_id}</b>
                <span class={`tag ${plan.active.status === "practiced" ? "p" : ""}`}>{plan.active.status === "practiced" ? "يتدرب" : "مسند"}</span>
                <span class="tag m" title="كلمات التدريب">{plan.active.items}</span></div>
              <div class="row" style="gap:6px">{plan.active.words.map((w) => <span class="tag m" key={w}>{w}</span>)}</div>
            </>
          ) : plan.target_skill ? (
            <div class="row"><span class="muted">المهارة المستهدفة</span><b title={plan.target_skill.title_ar}>{SKILL[plan.target_skill.skill_id] || plan.target_skill.skill_id}</b></div>
          ) : <div class="muted">لا خطة</div>}
          <div class="row" style="margin-top:auto">
            {plan.assign_sid
              ? <a class="btn p" href={`#/assign/${plan.assign_sid}`} data-act="assign">إسناد تدريب</a>
              : <button class="btn p" disabled title="لا أخطاء مؤكَّدة">إسناد تدريب</button>}
          </div>
        </div>
        <div class="card" data-sec="sessions">
          <h3 class="sec" style="margin-bottom:4px">الجلسات</h3>
          <div class="scroll-in">
            {d.sessions.length === 0 && <div class="muted">لا جلسات بعد</div>}
            {d.sessions.map((x) => {
              const [label, cls] = rowStatus(x);
              return (
                <a class="row srow" href={x.target} key={x.id} data-type={x.type}>
                  <Icon n={x.type === "letters" ? "grid" : "lines"} s={18} />
                  <b>{KIND[x.type]}</b><span class="muted">{fmtDate(x.ts)}</span>
                  {x.score && <span class="tag m">{x.score}</span>}
                  <span class={`tag ${cls}`}>{label}</span>
                  {x.data_origin === "demo" && !d.demo && <span class="tag p">بالغ / تجريبي</span>}
                </a>
              );
            })}
          </div>
        </div>

        <div class="card wide" data-sec="progress">
          <div class="cols w" style="gap:16px">
            <div class="pane">
              <div class="row" style="gap:14px"><h3 class="sec">التقدم</h3>
                <Legend items={series.map((s) => ({ key: s.key, label: s.label, color: s.color, dash: s.dash }))} hollow="آلي" /></div>
              <LineChart series={series} label="تقدم الحروف ودقة القراءة عبر الجلسات" />
            </div>
            <div class="pane" style="gap:4px">
              <div class="row" style="gap:6px"><h4>إعادة القراءة</h4><span class="ico-tip" tabIndex={0} aria-label="إعادة الجملة بعد التدريب مباشرة تتأثر بالذاكرة القريبة" title="تغيّر ملحوظ لا يعني أثراً مثبتاً: إعادة الجملة بعد التدريب مباشرة تتأثر بالذاكرة القريبة"><Icon n="info" s={16} /></span></div>
              {pr.rereads.length === 0 && <div class="muted">لا إعادة قراءة بعد</div>}
              {pr.rereads.slice().reverse().map((r) => (
                <div class="row" style="padding:2px 0" key={r.id} data-re={r.session_id}>
                  <a href={`#/review/${r.session_id}`}>{fmtDate(r.ts)}</a>
                  <span class="tag m">قبل {r.before}</span><Icon n="next" s={16} /><span class={`tag ${r.after < r.before ? "" : "a"}`}>بعد {r.after}</span>
                  <span class="muted" style="font-size:.85rem">متعثرة</span>
                  {r.decision && <span class="tag p">{DECISION[r.decision]}</span>}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <Fold label="المزيد">
        <div style="display:flex;flex-direction:column;gap:12px">
          <div class="row">
            <label class="row" style="gap:8px">الاسم<input type="text" style="width:200px" maxLength={30} value={nm ?? me.name ?? ""} onInput={(e) => setNm(e.target.value)} data-f="name" autoComplete="off" /></label>
            <Btn class="sm" disabled={nm === null || nm.trim() === (me.name || "")} onClick={rename}>حفظ الاسم</Btn>
            <span class="tag m" title="الرمز المجهول للتصدير والبحث" data-sec="code">الرمز {code}</span>
          </div>
          <div class="row">
            <span class="tag m">{me.age ? `${me.age} سنوات` : "العمر غير مسجل"}</span>
            {me.consent ? <><span class="tag">موافقة موثّقة</span><ConfirmBtn class="btn sm" onConfirm={() => setConsent(false)}>سحب</ConfirmBtn></> : <button class="btn sm" onClick={() => setConsent(true)}>تسجيل موافقة</button>}
          </div>
          {skills && (
            <div class="card">
              {skills.skills.map((k) => (
                <div class="row" style="margin:5px 0" key={k.skill_id}>
                  <span style="width:150px" title={k.title_ar}>{SKILL[k.skill_id] || k.title_ar}</span>
                  <div style="flex:1;height:10px;border-radius:6px;background:var(--line);min-width:80px"><div style={`height:100%;border-radius:6px;background:var(--green);width:${Math.round(k.p_known * 100)}%`} /></div>
                </div>
              ))}
              <div class="muted" style="margin-top:6px">تقدير من الأخطاء المؤكَّدة فقط</div>
            </div>
          )}
          {cases && <div class="row"><span class="muted">عينة تجريبية</span>{cases.cases.map((c) => <button class="btn sm" key={c.id} onClick={() => sample(c.id)}>{c.title}</button>)}</div>}
        </div>
      </Fold>
    </div>
  );
}
