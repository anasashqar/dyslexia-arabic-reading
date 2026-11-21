import { useEffect, useState } from "preact/hooks";
import { api } from "./api.js";
import { LineChart, Legend, SkillRadar } from "./charts.jsx";
import { EMPTY_INTAKE, IntakeFields, PriorityTag } from "./intake.jsx";
import { MeasureTable } from "./measures.jsx";
import { Btn, CODE, DECISION, ErrorBox, Icon, KIND, SKILL, Skeleton, Who, fmtDate, num, ok, rememberNames, toast, useLoad } from "./ui.jsx";

// «ملف الطالب»: practical teacher hub — header + cycle stepper + 4 clean tabs (الملخص، الجلسات، الأخطاء، التقدم).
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

function formatTimes(n) {
  if (n === 1) return "مرة واحدة";
  if (n === 2) return "مرتان";
  return `${num(n)} مرة`;
}

function sessionBadge(x) {
  if (x.type === "letters") {
    if (x.stage === "assigned") return ["بانتظار الطفل", "m"];
    if (x.incomplete) return ["ناقصة", "a"];
    if (x.pending > 0) return [`بانتظار مراجعتك (${num(x.pending)} حروف)`, "a"];
    return ["تمت المراجعة", ""];
  }
  if (x.stage === "analyzed" || x.pending > 0) {
    return [x.pending > 0 ? `بانتظار مراجعتك (${num(x.pending)} كلمات)` : "بانتظار مراجعتك", "a"];
  }
  if (x.stage === "done") return ["مكتملة بالتدريب", ""];
  if (x.stage === "assigned" || x.stage === "practiced") return ["تدريب قيد التنفيذ", "p"];
  return ["تمت المراجعة", "m"];
}

function practicalStepLine(d, stg, confirmedErrors) {
  if (!(d.sessions || []).length) {
    return "لم يُجرَ تقييم بعد — ابدأ بقياس الحروف أو قراءة نص قصير لتحديد نقطة البداية.";
  }
  const topErr = confirmedErrors[0];
  if (stg.idx === 1) {
    return "لديك قراءة بانتظار المراجعة — راجِع الكلمات المعلَّمة لتوليد تدريب مخصص من كلمات الطالب.";
  }
  if (stg.idx === 2 && d.plan.active) {
    return `التدريب جاهز (${num(d.plan.active.items)} كلمات) — سلّم الجهاز للطالب للبدء ثم إعادة القراءة.`;
  }
  if (stg.idx === 3) {
    return "أنهى الطالب التدريب — سلّمه الجهاز الآن لإعادة القراءة وقياس التحسّن.";
  }
  if (stg.idx === 4) {
    return "نتيجة إعادة القراءة جاهزة — افتح التقرير لحسم القرار التربوي التالي.";
  }
  if (topErr) {
    const label = CODE[topErr.code] || topErr.code;
    return `أكثر خطأ مؤكَّد: ${label} — يُنصح بتدريب قصير من كلمات الطالب نفسها ثم إعادة القراءة.`;
  }
  return "قراءة مستقرة حالياً — استمر بمتابعة القراءة القصيرة الدورية وتحديث التقييم عند الحاجة.";
}

export function Profile({ code }) {
  const [d, err, reload] = useLoad(`/api/students/${code}/summary`, [code]);
  const [skills] = useLoad(`/api/student/${code}`, [code]);
  const [editingName, setEditingName] = useState(false);
  const [nm, setNm] = useState("");
  const [tab, setTab] = useState("sum");
  const [editIntake, setEditIntake] = useState(false);
  const [draftIntake, setDraftIntake] = useState(null);
  useEffect(() => { if (d) rememberNames([d.student]); }, [d]);
  useEffect(() => { if (d && d.intake) setDraftIntake(d.intake); }, [d]);
  if (err) return <div class="body"><ErrorBox msg={err} /></div>;
  if (!d) return <div class="body"><Skeleton rows={3} /></div>;

  const me = d.student, pr = d.progress, plan = d.plan, scr = d.screening || {};
  const stg = cycleStage(d);

  const confirmedErrors = (d.errors || [])
    .map((e) => ({ ...e, confirmed_count: e.confirmed_count != null ? e.confirmed_count : Math.max(0, (e.count || 0) - (e.auto_count || 0)) }))
    .filter((e) => e.confirmed_count > 0);

  const saveIntake = async () => {
    try {
      await api(`/api/students/${code}/intake`, { method: "POST", body: draftIntake || EMPTY_INTAKE() });
      ok("حُفظت بطاقة البداية");
      setEditIntake(false);
      reload();
    } catch (e) { toast(e.message, true); }
  };

  const openRename = () => { setNm(me.name || ""); setEditingName(true); };
  const rename = async () => {
    try {
      const r = await api(`/api/students/${code}/name`, { method: "POST", body: { name: nm.trim() } });
      rememberNames([r.student]);
      setEditingName(false);
      ok("حُفظ الاسم");
      reload();
    } catch (e) { toast(e.message, true); }
  };

  const series = [
    { key: "letters", label: "الحروف", color: "var(--purple)", dash: "7 5", points: pr.letters.map((p) => ({ id: p.id, ts: p.ts, value: p.value, auto: p.auto })) },
    { key: "reading", label: "دقة القراءة", color: "var(--green)", points: pr.reading.map((p) => ({ id: p.id, ts: p.ts, value: p.value, auto: p.auto })) },
  ];
  const skillId = plan.target_skill ? plan.target_skill.skill_id : plan.active ? plan.active.skill_id : null;
  const skillTip = plan.target_skill ? plan.target_skill.title_ar : plan.active ? plan.active.skill_title : "";

  const firstRead = pr.reading.length ? pr.reading[0] : null;
  const lastRead = pr.reading.length ? pr.reading[pr.reading.length - 1] : null;
  const firstLet = pr.letters.length ? pr.letters[0] : null;
  const lastLet = pr.letters.length ? pr.letters[pr.letters.length - 1] : null;
  const latestReread = pr.rereads.length ? pr.rereads[pr.rereads.length - 1] : null;
  const hasSessions = (d.sessions || []).length > 0;

  return (
    <div class="body">
      <div class="card" style="display:flex;flex-direction:column;gap:10px">
        <div class="row">
          {editingName ? (
            <div class="row" style="gap:6px">
              <input type="text" style="width:190px;min-height:34px;padding:4px 10px" maxLength={30} value={nm} onInput={(e) => setNm(e.target.value)} data-f="name" autoFocus autoComplete="off" />
              <Btn class="g sm" disabled={nm.trim() === (me.name || "")} onClick={rename}>حفظ</Btn>
              <button type="button" class="btn sm" onClick={() => setEditingName(false)}>إلغاء</button>
            </div>
          ) : (
            <div class="row" style="gap:6px">
              <h2><Who code={code} name={me.name || ""} size="lg" /></h2>
              <button type="button" class="edit-ico" onClick={openRename} aria-label="تعديل الاسم" title="تعديل الاسم">
                <Icon n="pencil" s={15} />
              </button>
            </div>
          )}
          {me.grade && <span class="tag m">الصف {me.grade}</span>}
          {!me.consent && <span class="tag a">موافقة ناقصة</span>}
          {hasSessions && (
            <div class="row sp">
              {d.reports_sid && <a class="btn sm" href={`#/report/${d.reports_sid}`}><Icon n="lines" s={15} /> تقرير</a>}
              {(!stg.act || stg.act.href !== `#/assess/${code}`) && (me.consent
                ? <a class="btn sm" href={`#/assess/${code}`}><Icon n="play" s={15} /> تقييم جديد</a>
                : <button class="btn sm" disabled title="موافقة ولي الأمر مطلوبة"><Icon n="play" s={15} /> تقييم جديد</button>)}
            </div>
          )}
        </div>
        {hasSessions && (
          <div class="row" style="gap:10px">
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
        )}
      </div>

      {!hasSessions ? (
        <div class="card empty-profile" data-sec="empty-profile">
          <div class="row" data-sec="screening" style="justify-content:center;gap:8px">
            <PriorityTag screening={scr} />
            {scr.sensory_alert && <span class="tag a">تحقق من السمع والبصر</span>}
          </div>
          <h3>لم يُجرَ تقييم قراءة بعد</h3>
          <p class="muted">ابدأ بأول قياس (الحروف أو قراءة نص قصير) لتظهر خريطة المهارات وخطة التدريب.</p>
          <div class="row" style="justify-content:center;gap:10px;margin-top:4px">
            {me.consent
              ? <a class="btn g lg" href={`#/assess/${code}`}><Icon n="play" s={18} /> ابدأ التقييم الأول</a>
              : <button class="btn g lg" disabled title="موافقة ولي الأمر مطلوبة"><Icon n="play" s={18} /> ابدأ التقييم الأول</button>}
            <button type="button" class="btn" onClick={() => setEditIntake(!editIntake)}>
              {editIntake ? "إغلاق بطاقة البداية" : "بطاقة البداية"}
            </button>
          </div>
          {editIntake && (
            <div class="empty-intake">
              <IntakeFields value={draftIntake || d.intake || EMPTY_INTAKE()} onChange={setDraftIntake} />
              <div class="row" style="margin-top:10px">
                <Btn class="g sm" onClick={saveIntake}>حفظ البطاقة</Btn>
                <button type="button" class="btn sm" onClick={() => { setDraftIntake(d.intake); setEditIntake(false); }}>إلغاء</button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          <div class="tabs" role="tablist" aria-label="الملف">
            {TABS.map(([k, t]) => <button class={`tab ${tab === k ? "on" : ""}`} key={k} role="tab" aria-selected={tab === k} data-tab={k} onClick={() => setTab(k)}>{t}</button>)}
          </div>

      {tab === "sum" && (
        <div class="cols w profile-sum" data-sec="summary" role="tabpanel">
          <div class="card" style="display:flex;flex-direction:column;gap:12px">
            <div class="row" data-sec="screening" style="padding-bottom:8px;border-bottom:1px solid var(--line)">
              <span class="muted">المتابعة:</span>
              <PriorityTag screening={scr} />
              {scr.sensory_alert
                ? <span class="tag a">تحقق من السمع والبصر</span>
                : !scr.completed ? <span class="tag m">بطاقة البداية ناقصة</span> : null}
              <button class="link sp" onClick={() => setEditIntake(!editIntake)}>{editIntake ? "إغلاق" : "بطاقة البداية"}</button>
            </div>
            {editIntake && (
              <div style="display:flex;flex-direction:column;gap:10px;padding-bottom:10px;border-bottom:1px solid var(--line)">
                <IntakeFields value={draftIntake || d.intake || EMPTY_INTAKE()} onChange={setDraftIntake} />
                <div class="row">
                  <Btn class="g sm" onClick={saveIntake}>حفظ البطاقة</Btn>
                  <button class="btn sm" onClick={() => { setDraftIntake(d.intake); setEditIntake(false); }}>إلغاء</button>
                </div>
              </div>
            )}
            <div class="scroll"><MeasureTable pr={pr} /></div>
            <div class="action-tip" data-sec="practical-step">
              <b>الخطوة العملية الآن</b>
              <span>{practicalStepLine(d, stg, confirmedErrors)}</span>
            </div>
          </div>

          <div class="card radar-card">
            <div class="row"><h3 class="sec">خريطة المهارات</h3><span class="muted sp" style="font-size:.78rem">من الأخطاء المؤكَّدة</span></div>
            <div class="radar-wrap">
              {skills ? <SkillRadar skills={skills.skills} /> : <Skeleton rows={2} />}
            </div>
            <div class="row" data-sec="plan" style="padding-top:8px;border-top:1px solid var(--line);margin-top:auto">
              <span class="muted">المهارة المستهدفة:</span>
              <b title={skillTip}>{skillId ? (SKILL[skillId] || skillId) : "—"}</b>
              {plan.active && <span class={`tag sp ${plan.active.status === "practiced" ? "p" : ""}`} title={plan.active.words.join("، ")}>{plan.active.status === "practiced" ? "يتدرب" : "مسند"} · {num(plan.active.items)}</span>}
              {!plan.active && plan.assign_sid && (!stg.act || stg.act.href !== `#/assign/${plan.assign_sid}`) && (
                <a class="btn sm sp" href={`#/assign/${plan.assign_sid}`} data-act="assign">إسناد تدريب</a>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === "ses" && (
        <div class="card scroll" data-sec="sessions" role="tabpanel" style="padding:6px 14px">
          {d.sessions.length === 0 ? <div class="muted" style="padding:12px 0">لا جلسات بعد</div> : (
            <table class="tbl">
              <thead><tr><th>التاريخ</th><th>النوع</th><th>النتيجة</th><th>الحالة</th><th /></tr></thead>
              <tbody>
                {d.sessions.map((x) => {
                  const [label, cls] = sessionBadge(x);
                  return (
                    <tr class="click" key={x.id} data-type={x.type} tabIndex={0} onClick={() => { location.hash = x.target; }} onKeyDown={(e) => { if (e.key === "Enter") location.hash = x.target; }}>
                      <td><b>{fmtDate(x.ts)}</b></td>
                      <td><span class="row" style="gap:6px;flex-wrap:nowrap"><Icon n={x.type === "letters" ? "grid" : "lines"} s={17} />{KIND[x.type]}</span></td>
                      <td>{x.score || "—"}</td>
                      <td><span class={`tag ${cls}`}>{label}</span></td>
                      <td style="text-align:end"><a class="btn sm" href={x.target} onClick={(e) => e.stopPropagation()}>افتح <Icon n="next" s={14} /></a></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === "err" && (
        <div class="card scroll" data-sec="errors" role="tabpanel" style="padding:6px 14px">
          {confirmedErrors.length === 0 ? (
            <div class="muted" style="padding:12px 0">لا أخطاء مؤكَّدة بعد — تظهر هنا بعد مراجعة القراءة أو الحروف.</div>
          ) : (
            <table class="tbl">
              <thead><tr><th>نوع الخطأ</th><th>التكرار</th><th>أبرز الكلمات</th></tr></thead>
              <tbody>
                {confirmedErrors.map((e) => {
                  const words = (e.words && e.words.length ? e.words : (e.last_word ? [e.last_word] : [])).slice(0, 4);
                  return (
                    <tr key={e.code} data-code={e.code}>
                      <td><b>{CODE[e.code] || e.code}</b></td>
                      <td>{formatTimes(e.confirmed_count)}</td>
                      <td>
                        <div class="word-chips">
                          {words.length ? words.map((w) => <span class="tag m" key={w} style="font-size:0.88rem;color:var(--ink)">{w}</span>) : <span class="muted">—</span>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === "prog" && (
        <div style="display:flex;flex-direction:column;gap:12px" data-sec="progress" role="tabpanel">
          <div class="prog-strip">
            <div class="card prog-kpi">
              <span class="muted">دقة القراءة</span>
              <b>{firstRead && lastRead ? (firstRead === lastRead ? `${num(lastRead.value)}٪` : `${num(firstRead.value)}٪ ← ${num(lastRead.value)}٪`) : "—"}</b>
            </div>
            <div class="card prog-kpi">
              <span class="muted">الحروف</span>
              <b>{firstLet && lastLet ? (firstLet === lastLet ? `${num(lastLet.correct)}/${num(lastLet.read)}` : `${num(firstLet.correct)}/${num(firstLet.read)} ← ${num(lastLet.correct)}/${num(lastLet.read)}`) : "—"}</b>
            </div>
            <div class="card prog-kpi">
              <span class="muted">نتيجة آخر تدريب</span>
              <b>{latestReread ? `قبل ${num(latestReread.before)} ← بعد ${num(latestReread.after)} متعثرة` : "لم يُسجَّل بعد"}</b>
            </div>
          </div>

          <div class="card" style="display:flex;flex-direction:column;gap:8px">
            <Legend items={series.map((s) => ({ key: s.key, label: s.label, color: s.color, dash: s.dash }))} />
            <LineChart series={series} label="تقدم الحروف ودقة القراءة عبر الجلسات" />
          </div>

          <div data-sec="rereads" style="display:flex;flex-direction:column;gap:8px">
            <h3 class="sec">نتائج إعادة القراءة</h3>
            {pr.rereads.length === 0 && <div class="card muted">لا إعادة قراءة بعد</div>}
            {pr.rereads.length > 0 && (
              <div class="re-cards">
                {pr.rereads.slice().reverse().map((r) => (
                  <div class="card re-card" key={r.id} data-re={r.session_id}>
                    <b>{fmtDate(r.ts)}</b>
                    <span class="muted">قبل التدريب: <b style="color:var(--ink)">{num(r.before)} متعثرة</b> ← بعد التدريب: <b style="color:var(--green-ink)">{num(r.after)}</b></span>
                    {r.decision && <span class="tag p">{DECISION[r.decision] || r.decision}</span>}
                    <a class="btn sm sp" href={`#/report/${r.session_id}`}>فتح التقرير <Icon n="next" s={14} /></a>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
}
