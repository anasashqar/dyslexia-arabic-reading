import { useEffect, useState } from "preact/hooks";
import { api, session } from "./api.js";
import { LineChart, Legend, SkillRadar } from "./charts.jsx";
import { EMPTY_INTAKE, IntakeFields, PriorityTag, dialectLabel, sensoryLabel } from "./intake.jsx";
import { MeasureTable } from "./measures.jsx";
import { Btn, CODE, ConfirmBtn, ErrorBox, Fold, Icon, KIND, SKILL, Skeleton, DECISION, Who, fmtDate, go, num, ok, rememberNames, rowStatus, toast, useLoad } from "./ui.jsx";

// «ملف الطالب»: header + cycle stage stepper + 4 tabs (الملخص، الجلسات، الأخطاء، التقدم).
const TABS = [["sum", "الملخص"], ["ses", "الجلسات"], ["err", "الأخطاء"], ["prog", "التقدم"]];
const CYCLE = ["قراءة", "مراجعة", "تدريب", "إعادة قراءة", "قرار"];

function cycleStage(d) {
  const reads = (d.sessions || []).filter((x) => x.type === "reading");
  const latest = reads[0];
  if (!latest) return { idx: 0, label: "بداية الدورة", act: { label: "ابدأ قراءة", href: `#/assess/${d.student.code}` } };
  if (latest.stage === "analyzed" || latest.pending > 0) {
    return { idx: 1, label: "بانتظار مراجعتك", act: { label: "راجِع القراءة", href: `#/review/${latest.id}` } };
  }
  if (d.plan.active && d.plan.active.status === "assigned") {
    return { idx: 2, label: "تدريب مسند للطفل", act: { label: "سلّم للتدريب", href: `#/assess/${d.student.code}` } };
  }
  if (d.plan.active && d.plan.active.status === "practiced") {
    return { idx: 3, label: "بانتظار إعادة القراءة", act: { label: "سلّم لإعادة القراءة", href: `#/assess/${d.student.code}` } };
  }
  const latestRe = (d.progress.rereads || []).find((r) => r.session_id === latest.id);
  if (latestRe && !latestRe.decision) {
    return { idx: 4, label: "بانتظار قرارك", act: { label: "قرِّر النتيجة", href: `#/report/${latest.id}` } };
  }
  if (latestRe && latestRe.decision) {
    return { idx: 5, label: `اكتملت · ${DECISION[latestRe.decision] || latestRe.decision}`, act: { label: "تقييم جديد", href: `#/assess/${d.student.code}` } };
  }
  if (d.plan.assign_sid) {
    return { idx: 2, label: "جاهز للتدريب", act: { label: "إسناد تدريب", href: `#/assign/${d.plan.assign_sid}` } };
  }
  return { idx: 5, label: "مكتملة", act: { label: "تقييم جديد", href: `#/assess/${d.student.code}` } };
}

export function Profile({ code }) {
  const [d, err, reload] = useLoad(() => api(`/api/students/${code}/summary`), [code]);
  const [cases] = useLoad(() => (session.get() || {}).ws === "demo" ? api("/api/cases") : Promise.resolve(null), [code]);
  const [skills] = useLoad(() => api(`/api/student/${code}`), [code]);
  const [nm, setNm] = useState(null);
  const [tab, setTab] = useState("sum");
  const [editIntake, setEditIntake] = useState(false);
  const [draftIntake, setDraftIntake] = useState(null);
  useEffect(() => { if (d) rememberNames([d.student]); }, [d]);
  useEffect(() => { if (d && d.intake) setDraftIntake(d.intake); }, [d]);
  if (err) return <div class="body"><ErrorBox msg={err} /></div>;
  if (!d) return <div class="body"><Skeleton rows={3} /></div>;

  const me = d.student, pr = d.progress, plan = d.plan, scr = d.screening || {};
  const stg = cycleStage(d);

  const saveIntake = async () => {
    try {
      await api(`/api/students/${code}/intake`, { method: "POST", body: draftIntake || EMPTY_INTAKE() });
      ok("حُفظت بطاقة البداية");
      setEditIntake(false);
      reload();
    } catch (e) { toast(e.message, true); }
  };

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
      <div class="card" style="display:flex;flex-direction:column;gap:14px">
        <div class="row">
          <h2><Who code={code} name={me.name || ""} size="lg" /></h2>
          {me.grade && <span class="tag m">الصف {me.grade}</span>}
          {me.consent ? <span class="tag">موافقة موثّقة</span> : <span class="tag a">موافقة ناقصة</span>}
          {d.demo && <span class="tag p">بالغ / تجريبي</span>}
          <div class="row sp">
            {d.reports_sid && <a class="btn sm" href={`#/report/${d.reports_sid}`}><Icon n="lines" s={16} /> تقرير</a>}
            {(!stg.act || stg.act.href !== `#/assess/${code}`) && (me.consent
              ? <a class="btn p sm" href={`#/assess/${code}`}><Icon n="play" s={16} /> تقييم جديد</a>
              : <button class="btn p sm" disabled title="موافقة ولي الأمر مطلوبة"><Icon n="play" s={16} /> تقييم جديد</button>)}
          </div>
        </div>
        <div class="row" style="gap:12px">
          <div class="stepper" style="flex:1;min-width:260px" aria-label="المرحلة الحالية">
            {CYCLE.map((l, i) => (
              <>
                <div class={`st-it ${i < stg.idx ? "done" : i === stg.idx ? "now" : ""}`} key={l}>
                  <span class="st-d">{i < stg.idx ? "✓" : num(i + 1)}</span>
                  <span>{l}</span>
                </div>
                {i < CYCLE.length - 1 && <div class={`st-l ${i < stg.idx ? "done" : ""}`} />}
              </>
            ))}
          </div>
          {me.consent && stg.act && <a class="btn sm g" href={stg.act.href}>{stg.act.label}</a>}
        </div>
      </div>

      <div class="tabs" role="tablist" aria-label="الملف">
        {TABS.map(([k, t]) => <button class={`tab ${tab === k ? "on" : ""}`} key={k} role="tab" aria-selected={tab === k} data-tab={k} onClick={() => setTab(k)}>{t}</button>)}
      </div>

      {tab === "sum" && (
        <div class="cols w" data-sec="summary" role="tabpanel">
          <div class="card" style="display:flex;flex-direction:column;gap:14px">
            <div class="row" data-sec="screening" style="padding-bottom:10px;border-bottom:1px solid var(--line)">
              <span class="muted">المتابعة المبكرة:</span>
              <PriorityTag screening={scr} />
              {scr.sensory_alert && <span class="tag a">تحقق من السمع والبصر</span>}
              {!scr.completed && <span class="tag m">بطاقة البداية ناقصة</span>}
              <button class="link sp" onClick={() => setEditIntake(!editIntake)}>{editIntake ? "إغلاق البطاقة" : "بطاقة البداية"}</button>
            </div>
            {(scr.reasons || []).length > 0 && !editIntake && (
              <div class="row" style="gap:6px;margin-top:-6px">
                {scr.reasons.map((r) => <span class="tag m" key={r}>{r}</span>)}
                {d.intake && d.intake.home_dialect && <span class="tag m">{dialectLabel(d.intake.home_dialect)}</span>}
                {d.intake && <span class="tag m">سمع/بصر: {sensoryLabel(d.intake.vision_hearing)}</span>}
              </div>
            )}
            {editIntake && (
              <div style="display:flex;flex-direction:column;gap:10px;padding-bottom:10px;border-bottom:1px solid var(--line)">
                <IntakeFields value={draftIntake || d.intake || EMPTY_INTAKE()} onChange={setDraftIntake} />
                <div class="row">
                  <Btn class="g sm" onClick={saveIntake}>حفظ البطاقة</Btn>
                  <button class="btn sm" onClick={() => { setDraftIntake(d.intake); setEditIntake(false); }}>إلغاء</button>
                  <span class="muted" style="font-size:0.8rem">{scr.disclaimer}</span>
                </div>
              </div>
            )}
            <div class="scroll"><MeasureTable pr={pr} /></div>
            <div class="row" data-sec="plan" style="padding-top:10px;border-top:1px solid var(--line)">
              <span class="muted">المهارة المستهدفة:</span>
              <b title={skillTip}>{skillId ? (SKILL[skillId] || skillId) : "—"}</b>
              {plan.active && <span class={`tag ${plan.active.status === "practiced" ? "p" : ""}`} title={plan.active.words.join("، ")}>{plan.active.status === "practiced" ? "يتدرب" : "مسند"} · {num(plan.active.items)}</span>}
              {!plan.active && plan.assign_sid && (!stg.act || stg.act.href !== `#/assign/${plan.assign_sid}`) && (
                <a class="btn p sm sp" href={`#/assign/${plan.assign_sid}`} data-act="assign">إسناد تدريب</a>
              )}
            </div>
            <Fold label="المزيد">
              <div style="display:flex;flex-direction:column;gap:12px">
                <div class="row">
                  <label class="row" style="gap:8px">الاسم<input type="text" style="width:200px" maxLength={30} value={nm ?? me.name ?? ""} onInput={(e) => setNm(e.target.value)} data-f="name" autoComplete="off" /></label>
                  <Btn class="sm" disabled={nm === null || nm.trim() === (me.name || "")} onClick={rename}>حفظ الاسم</Btn>
                  <span class="tag m" title="الرمز المجهول للتصدير والبحث" data-sec="code">الرمز {code}</span>
                </div>
                <div class="row">
                  <span class="tag m">{me.age ? `${num(me.age)} سنوات` : "العمر غير مسجل"}</span>
                  {me.consent ? <><span class="tag">موافقة موثّقة</span><ConfirmBtn class="btn sm" onConfirm={() => setConsent(false)}>سحب</ConfirmBtn></> : <button class="btn sm" onClick={() => setConsent(true)}>تسجيل موافقة</button>}
                </div>
                {cases && <div class="row"><span class="muted">عينة تجريبية</span>{cases.cases.map((c) => <button class="btn sm" key={c.id} onClick={() => sample(c.id)}>{c.title}</button>)}</div>}
              </div>
            </Fold>
          </div>

          <div class="card" style="display:flex;flex-direction:column;gap:8px">
            <h3 class="sec">خريطة المهارات</h3>
            {skills ? <SkillRadar skills={skills.skills} /> : <Skeleton rows={2} />}
            <div class="muted" style="font-size:.82rem;text-align:center">تقدير من الأخطاء المؤكَّدة فقط</div>
          </div>
        </div>
      )}

      {tab === "ses" && (
        <div class="card scroll" data-sec="sessions" role="tabpanel" style="padding:8px 14px">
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
        <div class="card scroll" data-sec="errors" role="tabpanel" style="padding:8px 14px">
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
        <div class="card" data-sec="progress" role="tabpanel" style="display:flex;flex-direction:column;gap:12px">
          <div class="row" style="gap:14px"><Legend items={series.map((s) => ({ key: s.key, label: s.label, color: s.color, dash: s.dash }))} hollow="آلي" /></div>
          <LineChart series={series} label="تقدم الحروف ودقة القراءة عبر الجلسات" />
          <div data-sec="rereads" style="padding-top:10px;border-top:1px solid var(--line)">
            <h4 title="تغيّر ملحوظ لا يعني أثراً مثبتاً: إعادة الجملة بعد التدريب مباشرة تتأثر بالذاكرة القريبة">إعادة القراءة</h4>
            {pr.rereads.length === 0 && <div class="muted" style="margin-top:4px">لا إعادة قراءة بعد</div>}
            {pr.rereads.slice().reverse().map((r) => (
              <div class="row" style="padding:4px 0" key={r.id} data-re={r.session_id}>
                <a href={`#/report/${r.session_id}`}>{fmtDate(r.ts)}</a>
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
