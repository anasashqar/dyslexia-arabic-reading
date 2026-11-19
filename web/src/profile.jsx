import { useEffect, useState } from "preact/hooks";
import { api, session } from "./api.js";
import { LineChart, Legend } from "./charts.jsx";
import { MeasureTable } from "./measures.jsx";
import { Btn, CODE, ConfirmBtn, ErrorBox, Fold, Icon, KIND, SKILL, Skeleton, DECISION, Who, fmtDate, go, num, ok, rememberNames, rowStatus, toast, useLoad } from "./ui.jsx";

// «ملف الطالب»: header, then one panel at a time (الملخص، الجلسات، الأخطاء، التقدم). Everything comes from GET /api/students/{code}/summary.
const TABS = [["sum", "الملخص"], ["ses", "الجلسات"], ["err", "الأخطاء"], ["prog", "التقدم"]];

export function Profile({ code }) {
  const [d, err, reload] = useLoad(() => api(`/api/students/${code}/summary`), [code]);
  const [cases] = useLoad(() => (session.get() || {}).ws === "demo" ? api("/api/cases") : Promise.resolve(null), [code]);
  const [skills] = useLoad(() => api(`/api/student/${code}`), [code]);
  const [nm, setNm] = useState(null);  // the rename field under «المزيد» (null = untouched)
  const [tab, setTab] = useState("sum");
  useEffect(() => { if (d) rememberNames([d.student]); }, [d]);
  if (err) return <div class="body"><ErrorBox msg={err} /></div>;
  if (!d) return <div class="body"><Skeleton rows={3} /></div>;

  const me = d.student, pr = d.progress, plan = d.plan;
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
  const skillId = plan.target_skill ? plan.target_skill.skill_id : plan.active ? plan.active.skill_id : null;
  const skillTip = plan.target_skill ? plan.target_skill.title_ar : plan.active ? plan.active.skill_title : "";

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

      <div class="tabs" role="tablist" aria-label="الملف">
        {TABS.map(([k, t]) => <button class={`tab ${tab === k ? "on" : ""}`} key={k} role="tab" aria-selected={tab === k} data-tab={k} onClick={() => setTab(k)}>{t}</button>)}
      </div>

      {tab === "sum" && (
        <div class="card fill panel" data-sec="summary" role="tabpanel" style="display:flex;flex-direction:column;gap:14px">
          <div class="scroll"><MeasureTable pr={pr} /></div>
          <div class="row" data-sec="plan">
            <span class="muted">المهارة المستهدفة:</span><b title={skillTip}>{skillId ? (SKILL[skillId] || skillId) : "—"}</b>
            {plan.active && <span class={`tag ${plan.active.status === "practiced" ? "p" : ""}`} title={plan.active.words.join("، ")}>{plan.active.status === "practiced" ? "يتدرب" : "مسند"} · {num(plan.active.items)}</span>}
            {plan.assign_sid
              ? <a class="btn p sp" href={`#/assign/${plan.assign_sid}`} data-act="assign">إسناد تدريب</a>
              : <button class="btn p sp" disabled title="لا أخطاء مؤكَّدة">إسناد تدريب</button>}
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
      )}

      {tab === "ses" && (
        <div class="card fill panel" data-sec="sessions" role="tabpanel">
          {d.sessions.length === 0 ? <div class="muted">لا جلسات بعد</div> : (
            <table class="tbl">
              <thead><tr><th>التاريخ</th><th>النوع</th><th>النتيجة</th><th>الحالة</th></tr></thead>
              <tbody>
                {d.sessions.map((x) => {
                  const [label] = rowStatus(x);
                  return (
                    <tr class="click" key={x.id} data-type={x.type} tabIndex={0} onClick={() => { location.hash = x.target; }} onKeyDown={(e) => { if (e.key === "Enter") location.hash = x.target; }}>
                      <td><a href={x.target} onClick={(e) => e.stopPropagation()}>{fmtDate(x.ts)}</a></td>
                      <td><span class="row" style="gap:6px;flex-wrap:nowrap"><Icon n={x.type === "letters" ? "grid" : "lines"} s={18} />{KIND[x.type]}</span></td>
                      <td>{x.score || "—"}</td>
                      <td>{label === "راجعتها" ? "مُراجَعة" : label}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === "err" && (
        <div class="card fill panel" data-sec="errors" role="tabpanel">
          {d.errors.length === 0 ? <div class="muted">لا أخطاء بعد</div> : (
            <table class="tbl">
              <thead><tr><th>النوع</th><th>العدد</th><th>آخر كلمة</th><th title="الباقي آلي بلا مراجعتك">مؤكَّد</th></tr></thead>
              <tbody>
                {d.errors.map((e) => (
                  <tr key={e.code} data-code={e.code}><td><b>{CODE[e.code] || e.code}</b></td><td>{num(e.count)}</td><td class="item-sm">{e.last_word || "—"}</td><td>{num(e.count - e.auto_count)}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === "prog" && (
        <div class="card fill panel" data-sec="progress" role="tabpanel" style="display:flex;flex-direction:column;gap:10px">
          <div class="row" style="gap:14px"><Legend items={series.map((s) => ({ key: s.key, label: s.label, color: s.color, dash: s.dash }))} hollow="آلي" /></div>
          <LineChart series={series} label="تقدم الحروف ودقة القراءة عبر الجلسات" />
          <div data-sec="rereads">
            <h4 title="تغيّر ملحوظ لا يعني أثراً مثبتاً: إعادة الجملة بعد التدريب مباشرة تتأثر بالذاكرة القريبة">إعادة القراءة</h4>
            {pr.rereads.length === 0 && <div class="muted">لا إعادة قراءة بعد</div>}
            {pr.rereads.slice().reverse().map((r) => (
              <div class="row" style="padding:2px 0" key={r.id} data-re={r.session_id}>
                <a href={`#/review/${r.session_id}`}>{fmtDate(r.ts)}</a>
                <span class="tag m">قبل {num(r.before)}</span><Icon n="next" s={16} /><span class={`tag ${r.after < r.before ? "" : "a"}`}>بعد {num(r.after)}</span>
                <span class="muted" style="font-size:.85rem">متعثرة</span>
                {r.decision && <span class="tag p">{DECISION[r.decision]}</span>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
