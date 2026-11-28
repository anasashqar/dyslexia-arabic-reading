import { useEffect, useState } from "preact/hooks";
import { api } from "../../lib/api.js";
import { fetchClassrooms, mergeStudentsWithRooms, peekClassrooms } from "../../lib/classrooms_store.js";
import { LineChart, Legend, SkillRadar } from "../../components/charts.jsx";
import { EMPTY_INTAKE, IntakeFields } from "../../components/intake.jsx";
import { MeasureTable } from "../../components/measures.jsx";
import { Btn, CODE, ErrorBox, Icon, KIND, SKILL, Skeleton, Who, fmtDate, num, ok, rememberNames, toast, useLoad } from "../../components/ui.jsx";

// «ملف الطالب»: calm teacher hub — clean single-row header + 4 tabs (no cluttered 5-step bar, no duplicate reread list).
const TABS = [["sum", "الملخص"], ["ses", "الجلسات"], ["err", "الأخطاء"], ["prog", "التقدم"]];
const isLegacyDemoHistory = (id) => /^c\d+_hl?\d+$/.test(String(id || ""));

function cycleStage(d, liveSessions) {
  const reads = (liveSessions || []).filter((x) => x.type === "reading");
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
  if (d.plan.assign_sid) {
    return { idx: 2, label: "جاهز للتدريب", act: { label: "إسناد تدريب", href: `#/assign/${d.plan.assign_sid}` } };
  }
  return { idx: 5, label: "مكتملة", act: { label: "تقييم جديد", href: `#/assess/${d.student.code}` } };
}

function sessionBadge(x) {
  if (x.type === "letters") {
    if (x.stage === "assigned") return ["للتدريب", "p"];
    if (x.incomplete) return ["ناقصة", "a"];
    if (x.pending > 0) return ["للمراجعة", "a"];
    return ["مكتملة", ""];
  }
  if (x.stage === "analyzed" || x.pending > 0) return ["للمراجعة", "a"];
  if (x.stage === "assigned" || x.stage === "practiced") return ["للتدريب", "p"];
  return ["مكتملة", ""];
}

const stripMarks = (s) => String(s || "").replace(/[\u064B-\u065F\u0670]/g, "").trim();

export function Profile({ code }) {
  const [d, err, reload] = useLoad(`/api/students/${code}/summary`, [code]);
  const [skills] = useLoad(`/api/student/${code}`, [code]);
  const [rooms, setRooms] = useState(peekClassrooms);
  const [editingName, setEditingName] = useState(false);
  const [nm, setNm] = useState("");
  const [tab, setTab] = useState("sum");
  const [editIntake, setEditIntake] = useState(false);
  const [draftIntake, setDraftIntake] = useState(null);
  useEffect(() => {
    let live = true;
    fetchClassrooms().then((r) => live && setRooms(r)).catch(() => {});
    return () => { live = false; };
  }, []);
  useEffect(() => { if (d) rememberNames([d.student]); }, [d]);
  useEffect(() => { if (d && d.intake) setDraftIntake(d.intake); }, [d]);
  if (err) return <div class="body"><ErrorBox msg={err} /></div>;
  if (!d) return <div class="body"><Skeleton rows={3} /></div>;

  const meRaw = d.student;
  const me = mergeStudentsWithRooms([meRaw], rooms)[0] || meRaw;
  const plan = d.plan, scr = d.screening || {};
  const liveSessions = (d.sessions || []).filter((x) => !isLegacyDemoHistory(x.id));
  const pr = {
    letters: (d.progress.letters || []).filter((p) => !isLegacyDemoHistory(p.id)),
    reading: (d.progress.reading || []).filter((p) => !isLegacyDemoHistory(p.id)),
    speed: (d.progress.speed || []).filter((p) => !isLegacyDemoHistory(p.id)),
    rereads: (d.progress.rereads || []).filter((r) => !isLegacyDemoHistory(r.session_id)),
  };
  const stg = cycleStage(d, liveSessions);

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

  // Separate confirmed reading words from single-letter probe items (never mix or inflate counts).
  const wordErrors = [];
  const letterErrors = [];
  const seenWords = new Set();
  const seenLetters = new Set();
  confirmedErrors.forEach((e) => {
    const list = e.words && e.words.length ? e.words : (e.last_word ? [e.last_word] : []);
    list.forEach((w) => {
      const bare = stripMarks(w);
      if (!bare) return;
      if (bare.length <= 1) {
        if (!seenLetters.has(bare)) { seenLetters.add(bare); letterErrors.push({ text: w, code: e.code }); }
      } else if (!seenWords.has(`${bare}:${e.code}`)) {
        seenWords.add(`${bare}:${e.code}`);
        wordErrors.push({ text: w, code: e.code });
      }
    });
  });

  const reviewedLetters = pr.letters.filter((p) => !p.auto);
  const reviewedReading = pr.reading.filter((p) => !p.auto);
  const series = [
    { key: "letters", label: "الحروف", color: "var(--purple)", dash: "7 5", points: reviewedLetters.map((p) => ({ id: p.id, ts: p.ts, value: p.value })) },
    { key: "reading", label: "دقة القراءة", color: "var(--green)", points: reviewedReading.map((p) => ({ id: p.id, ts: p.ts, value: p.value })) },
  ];
  const skillId = plan.target_skill ? plan.target_skill.skill_id : plan.active ? plan.active.skill_id : null;
  const skillTip = plan.target_skill ? plan.target_skill.title_ar : plan.active ? plan.active.skill_title : "";
  const hasSessions = liveSessions.length > 0;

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
          {(me.classroom_name || me.grade) && (
            <span class="tag m">{me.classroom_name || (me.grade === "روضة" ? "روضة" : `الصف ${me.grade}`)}</span>
          )}
          {!me.consent && <span class="tag a">موافقة ناقصة</span>}
          {hasSessions && (
            <div class="row sp">
              {d.reports_sid && <a class="btn sm" href={`#/report/${d.reports_sid}`}><Icon n="lines" s={15} /> تقرير</a>}
              {me.consent && stg.act
                ? <a class="btn sm g" href={stg.act.href}>{stg.act.label}</a>
                : !me.consent && <button class="btn sm" disabled title="موافقة ولي الأمر مطلوبة">تقييم جديد</button>}
            </div>
          )}
        </div>
      </div>

      {!hasSessions ? (
        <div class="card empty-profile" data-sec="empty-profile">
          {scr.sensory_alert && (
            <div class="row" data-sec="screening" style="justify-content:center;gap:8px">
              <span class="tag a">فحص السمع والبصر</span>
            </div>
          )}
          <h3>لا تقييم بعد</h3>
          <div class="row" style="justify-content:center;gap:10px;margin-top:4px">
            {me.consent
              ? <a class="btn g lg" href={`#/assess/${code}`}><Icon n="play" s={18} /> ابدأ التقييم الأول</a>
              : <button class="btn g lg" disabled title="موافقة ولي الأمر مطلوبة"><Icon n="play" s={18} /> ابدأ التقييم الأول</button>}
            <button type="button" class="btn" onClick={() => setEditIntake(!editIntake)}>
              {editIntake ? "إغلاق" : "بطاقة البداية"}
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
              <h3 class="sec">القياسات</h3>
              {scr.sensory_alert && <span class="tag a">فحص السمع والبصر</span>}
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
            {wordErrors.length > 0 && (
              <div style="padding-top:10px;border-top:1px solid var(--line);display:flex;flex-direction:column;gap:8px">
                <div class="row">
                  <span class="muted" style="font-size:0.84rem;font-weight:600">كلمات متعثرة</span>
                  <button type="button" class="link sp" style="font-size:0.82rem" onClick={() => setTab("err")}>الكل</button>
                </div>
                <div class="word-chips">
                  {wordErrors.slice(0, 6).map((w) => (
                    <span class="tag a" key={`${w.text}:${w.code}`} style="font-size:0.92rem">{w.text}</span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div class="card radar-card">
            <div class="row"><h3 class="sec">المهارات</h3></div>
            <div class="radar-wrap">
              {skills ? <SkillRadar skills={skills.skills} /> : <Skeleton rows={2} />}
            </div>
            <div class="row" data-sec="plan" style="padding-top:8px;border-top:1px solid var(--line);margin-top:auto">
              <span class="muted">المهارة:</span>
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
          {liveSessions.length === 0 ? <div class="muted" style="padding:12px 0">لا جلسات بعد</div> : (
            <table class="tbl">
              <thead><tr><th>التاريخ</th><th>النوع</th><th>النتيجة</th><th>الحالة</th><th /></tr></thead>
              <tbody>
                {liveSessions.map((x) => {
                  const [label, cls] = sessionBadge(x);
                  return (
                    <tr class="click" key={x.id} data-type={x.type} tabIndex={0} onClick={() => { location.hash = x.target; }} onKeyDown={(e) => { if (e.key === "Enter") location.hash = x.target; }}>
                      <td><b>{fmtDate(x.ts)}</b></td>
                      <td><span class="row" style="gap:6px;flex-wrap:nowrap"><Icon n={x.type === "letters" ? "grid" : "lines"} s={17} />{KIND[x.type]}</span></td>
                      <td>{x.score || "—"}</td>
                      <td><span class={`tag ${cls}`}>{label}</span></td>
                      <td style="text-align:end;color:var(--muted)"><Icon n="next" s={16} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === "err" && (
        <div style="display:flex;flex-direction:column;gap:12px" data-sec="errors" role="tabpanel">
          {wordErrors.length === 0 && letterErrors.length === 0 ? (
            <div class="card muted">لا أخطاء مؤكَّدة بعد</div>
          ) : (
            <>
              {wordErrors.length > 0 && (
                <div class="card scroll" style="padding:8px 14px">
                  <h3 class="sec" style="padding:4px 0 8px">كلمات متعثرة</h3>
                  <table class="tbl">
                    <thead><tr><th>الكلمة</th><th>النمط</th></tr></thead>
                    <tbody>
                      {wordErrors.map((w) => (
                        <tr key={`${w.text}:${w.code}`} data-code={w.code}>
                          <td><b style="font-size:1.05rem">{w.text}</b></td>
                          <td><span class="tag m">{CODE[w.code] || w.code}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {letterErrors.length > 0 && (
                <div class="card" style="display:flex;flex-direction:column;gap:10px">
                  <h3 class="sec">حروف متعثرة</h3>
                  <div class="word-chips">
                    {letterErrors.map((l) => (
                      <span class="tag a" key={l.text} style="font-size:1.08rem;padding:4px 12px">{l.text}</span>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {tab === "prog" && (
        <div style="display:flex;flex-direction:column;gap:12px" data-sec="progress" role="tabpanel">
          <div class="card" style="display:flex;flex-direction:column;gap:8px">
            <div class="row">
              <h3 class="sec">التقدّم</h3>
              <span class="sp"><Legend items={series.map((s) => ({ key: s.key, label: s.label, color: s.color, dash: s.dash }))} /></span>
            </div>
            <LineChart series={series} label="تقدّم القراءة والحروف" />
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
}
