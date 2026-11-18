import { useEffect, useRef, useState } from "preact/hooks";
import { api, audioUrl, session } from "./api.js";
import { NextBar, goNext } from "./decisions.jsx";
import { Art, Btn, ConfirmBtn, ErrorBox, Fold, Icon, STAGE, ERR, CODE, CODES, codeOf, letterErr, letterUnread, letterCode, BAND, opsText, Skeleton, Spark, fmtDate, go, ok, toast, useLoad } from "./ui.jsx";

const Err = ErrorBox;

/* ---------- Class ---------- */
export function Class() {
  const [data, err, reloadStudents] = useLoad(() => api("/api/students"));
  const [texts] = useLoad(() => api("/api/texts"));
  const [starting, setStarting] = useState(null);
  const [textId, setTextId] = useState("");
  const rows = data ? data.students : null;

  // a pending task (letters, practice, reread) starts directly: no text to choose
  const hasTask = (r) => (r.letters && r.letters.stage === "assigned") || (r.latest && ["assigned", "practiced"].includes(r.latest.stage));
  const start = async (code) => {
    try {
      const r = await api("/api/child-token", { method: "POST", body: { student_id: code || starting, text_id: !code && textId ? +textId : null } });
      session.enterChild(r);
      go("child");
    } catch (e) { toast(e.message, true); }
  };

  return (
    <div class="body">
      <div class="row"><h2>الصف</h2>{rows && rows.length > 0 && <a class="btn sp" href="#/new"><Icon n="plus" s={18} /> طالب</a>}</div>
      <Err msg={err} retry={reloadStudents} />
      {!rows && !err && <Skeleton rows={3} />}
      {rows && rows.length === 0 && (
        <div class="empty"><Art n="empty-class" w={200} /><b>لا طلاب بعد</b><a class="btn g" href="#/new"><Icon n="plus" s={18} /> طالب</a></div>
      )}
      {starting && texts && (
        <div class="card" style="display:flex;flex-direction:column;gap:10px">
          <h4>نص القراءة لـ {starting}</h4>
          <select value={textId} onChange={(e) => setTextId(e.target.value)} aria-label="النص">
            <option value="">اختر نصاً</option>
            {texts.texts.map((t) => <option value={t.id}>{t.title}</option>)}
          </select>
          <div class="row"><Btn class="g" disabled={!textId} title={textId ? "" : "اختر نصاً أولاً"} onClick={() => start()}>ابدأ</Btn><button class="btn" onClick={() => setStarting(null)}>إلغاء</button></div>
        </div>
      )}
      <div style="display:flex;flex-direction:column;gap:10px">
        {rows && rows.map((r) => {
          const [label, cls] = r.latest ? (STAGE[r.latest.stage] || ["", "m"]) : ["بلا جلسات", "m"];
          return (
            <div class="card row" key={r.code}>
              <a href={`#/student/${r.code}`} style="font-weight:700;font-size:1.3rem;text-decoration:none;min-width:48px">{r.code}</a>
              {!r.consent && <span class="tag a">موافقة ناقصة</span>}
              <a class={`tag ${cls}`} style="text-decoration:none" href={r.latest && r.latest.stage === "analyzed" ? `#/review/${r.latest.id}` : `#/student/${r.code}`}>{label}{r.latest && r.latest.pending ? ` ${r.latest.pending}` : ""}</a>
              {r.letters && <a class={`tag ${r.letters.stage === "recorded" && r.letters.pending ? "a" : "m"}`} style="text-decoration:none" href={`#/letters/${r.letters.id}`}><Icon n="grid" s={14} />{r.letters.stage === "assigned" ? "حروف مسندة" : r.letters.pending ? `حروف ${r.letters.pending}` : r.letters.incomplete ? "حروف ناقصة" : "حروف"}</a>}
              <button class="btn g sp" disabled={!r.consent} onClick={() => (hasTask(r) ? start(r.code) : setStarting(r.code))}>ابدأ</button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- New student ---------- */
export function NewStudent() {
  const [age, setAge] = useState("");
  const [grade, setGrade] = useState("");
  const [agreed, setOk] = useState(false);
  const [research, setResearch] = useState(false);
  const bad = age !== "" && (+age < 4 || +age > 16);
  const save = async () => {
    try {
      const r = await api("/api/students", { method: "POST", body: { age: age ? +age : null, grade, consent: true, scopes: research ? ["record", "store", "research"] : ["record", "store"] } });
      ok(`حُفظ: ${r.student.code}`);
      go("class");
    } catch (e) { toast(e.message, true); }
  };
  return (
    <div class="body" style="max-width:520px">
      <h2>طالب جديد</h2>
      <div class="grid2">
        <label>العمر<input type="number" min="4" max="16" value={age} onInput={(e) => setAge(e.target.value)} aria-invalid={bad} />{bad && <span style="color:var(--amber);font-size:.85rem">بين 4 و16</span>}</label>
        <label>الصف<input type="text" value={grade} maxLength={20} onInput={(e) => setGrade(e.target.value)} /></label>
      </div>
      <label class="chk"><input type="checkbox" checked={agreed} onChange={(e) => setOk(e.target.checked)} /><span>موافقة ولي الأمر</span></label>
      <Fold label="خيارات"><label class="chk"><input type="checkbox" checked={research} onChange={(e) => setResearch(e.target.checked)} /><span>استخدام مجهول للبحث</span></label></Fold>
      <div class="row"><Btn class="g" disabled={!agreed || bad} title={agreed ? "" : "تأكيد موافقة ولي الأمر مطلوب"} onClick={save}>حفظ</Btn><a class="btn" href="#/class">إلغاء</a></div>
    </div>
  );
}

/* ---------- Student ---------- */
export function Student({ code }) {
  const [all, err, reload] = useLoad(() => api("/api/students"), [code]);
  const [ses] = useLoad(() => api(`/api/sessions?student_id=${code}`), [code]);
  const [skills] = useLoad(() => api(`/api/student/${code}`), [code]);
  const [cases] = useLoad(() => api("/api/cases"), []);
  const [probes, , reloadProbes] = useLoad(() => api(`/api/probes/letters?student_id=${code}`), [code]);
  const me = all && all.students.find((x) => x.code === code);
  const list = ses ? ses.sessions : [];
  const measured = list.filter((x) => x.accuracy != null);
  const last = measured[0];
  const speeds = list.filter((x) => x.speed_wpm != null);
  const demo = (session.get() || {}).ws === "demo";

  const sample = async (id) => {
    try { const r = await api(`/api/cases/${id}/evaluate`, { method: "POST", body: { student_id: code, session_id: `${code}_${Date.now()}` } }); go(`review/${r.session_id}`); }
    catch (e) { toast(e.message, true); }
  };
  const assignLetters = async () => {
    try { const r = await api("/api/probes/letters/assign", { method: "POST", body: { student_id: code } }); ok(r.reused ? "الحروف مسندة" : "أُسندت الحروف"); reloadProbes(); }
    catch (e) { toast(e.message, true); }
  };
  const setConsent = async (on) => {
    try { await api(`/api/students/${code}/consent`, { method: on ? "POST" : "DELETE", body: on ? { scopes: ["record", "store"] } : undefined }); ok(on ? "سُجّلت الموافقة" : "سُحبت الموافقة"); reload(); }
    catch (e) { toast(e.message, true); }
  };

  return (
    <div class="body">
      <div class="row"><h2>{code}</h2>{me && !me.consent && <span class="tag a">موافقة ناقصة</span>}</div>
      <Err msg={err} />
      <div class="row"><Btn class="p" disabled={me && !me.consent} title={me && !me.consent ? "موافقة ولي الأمر مطلوبة" : ""} onClick={assignLetters}><Icon n="grid" s={18} /> الحروف</Btn></div>
      <div class="grid2">
        <div class="card stat"><div class="row"><h4>الدقة</h4><b class="sp">{last ? `${last.accuracy}٪` : "—"}</b></div>
          {last ? <Spark values={measured.slice().reverse().map((x) => x.accuracy)} /> : <div class="muted">لا توجد بيانات بعد</div>}</div>
        <div class="card stat"><div class="row"><h4>السرعة</h4><b class="sp">{speeds[0] ? `${speeds[0].speed_wpm} كلمة/د` : "—"}</b></div>
          {speeds[0] ? <Spark values={speeds.slice().reverse().map((x) => x.speed_wpm)} /> : <div class="muted">لا توجد بيانات بعد</div>}</div>
      </div>
      <div class="card">
        <h4 style="margin-bottom:6px">الجلسات</h4>
        {list.length === 0 && <div class="muted">لا جلسات بعد</div>}
        {list.map((x) => {
          const [label, cls] = STAGE[x.stage] || ["", "m"];
          const to = x.stage === "analyzed" ? `#/review/${x.id}` : `#/report/${x.id}`;
          return (
            <div class="row" style="padding:4px 0" key={x.id}>
              <a href={to}>{fmtDate(x.created_at)}</a><span class={`tag ${cls}`}>{label}</span>
              {x.data_origin === "demo" && <span class="tag p">بالغ / تجريبي</span>}
            </div>
          );
        })}
      </div>
      {probes && probes.probes.length > 0 && (
        <div class="card">
          <h4 style="margin-bottom:6px">الحروف</h4>
          {probes.probes.map((x) => (
            <div class="row" style="padding:4px 0" key={x.id}>
              <a href={`#/letters/${x.id}`}>{fmtDate(x.created_at)}</a>
              {x.stage === "assigned" ? <span class="tag m">بانتظار الطفل</span> : <><span class="tag">{x.summary.correct}/{x.summary.read != null ? x.summary.read : x.summary.total}</span>{x.summary.incomplete && <span class="tag a">ناقصة</span>}{x.summary.pending > 0 && <span class="tag a">قرارك {x.summary.pending}</span>}</>}
              {x.data_origin === "demo" && <span class="tag p">بالغ / تجريبي</span>}
            </div>
          ))}
        </div>
      )}
      {demo && cases && (
        <Fold label="عينة تجريبية">
          <div class="row">{cases.cases.map((c) => <button class="btn sm" onClick={() => sample(c.id)}>{c.title}</button>)}</div>
        </Fold>
      )}
      <Fold label="المهارات">
        <div class="card">{skills && skills.skills.map((k) => (
          <div class="row" style="margin:5px 0" key={k.skill_id}>
            <span style="width:150px">{k.title_ar}</span>
            <div style="flex:1;height:10px;border-radius:6px;background:var(--line);min-width:80px"><div style={`height:100%;border-radius:6px;background:var(--green);width:${Math.round(k.p_known * 100)}%`} /></div>
          </div>
        ))}<div class="muted" style="margin-top:6px">تقدير من الأخطاء المؤكَّدة فقط</div></div>
      </Fold>
      <Fold label="بيانات الطفل">
        {me && (
          <div class="row">
            <span class="tag m">{me.age ? `${me.age} سنوات` : "العمر غير مسجل"}</span>
            {me.consent ? <><span class="tag">موافقة موثّقة</span><ConfirmBtn class="btn sm" onConfirm={() => setConsent(false)}>سحب</ConfirmBtn></> : <button class="btn sm" onClick={() => setConsent(true)}>تسجيل موافقة</button>}
          </div>
        )}
      </Fold>
    </div>
  );
}

/* ---------- Review ---------- */
export function Review({ sid }) {
  const [data, err] = useLoad(() => api(`/api/sessions/${sid}`), [sid]);
  const [dec, setDec] = useState({});
  const [sel, setSel] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [mm, setMm] = useState(false);
  const [missed, setMissed] = useState([]);
  const [complete, setComplete] = useState(false);
  const [codes, setCodes] = useState({});
  const audio = useRef(null);

  useEffect(() => {
    if (!data) return;
    const d = {};
    (data.session.diagnostics || []).forEach((x) => { if (x.confirmed != null) d[x.diag_index] = x.confirmed; });
    setDec(d);
  }, [data]);

  if (err) return <div class="body"><Err msg={err} /></div>;
  if (!data) return <div class="body"><Skeleton rows={3} /></div>;
  const res = data.session;
  const diags = res.diagnostics || [];
  const byEvent = {};
  diags.forEach((d) => { byEvent[d.event_index] = d; });
  const cur = diags[sel];
  const curCode = cur ? codes[cur.diag_index] || codeOf(cur) : "";
  const left = diags.filter((d) => dec[d.diag_index] === undefined).length;

  const play = () => {
    if (!cur || !audio.current) return;
    const a = audio.current;
    a.src = audioUrl(res.audio_url);
    a.onloadedmetadata = () => { a.currentTime = cur.play_start || 0; a.play().then(() => setPlaying(true)).catch(() => toast("تعذّر تشغيل الصوت", true)); };
    a.ontimeupdate = () => { if (a.currentTime >= (cur.play_end || 0)) { a.pause(); setPlaying(false); } };
    a.onerror = () => { setPlaying(false); toast("لا يوجد تسجيل لهذه الجلسة", true); };
    a.load();
  };
  const next = () => {
    const n = diags.findIndex((d, i) => i !== sel && dec[d.diag_index] === undefined);
    setSel(n >= 0 ? n : (sel + 1) % Math.max(diags.length, 1));
  };
  const decide = (v) => {
    const nd = { ...dec, [cur.diag_index]: v };
    setDec(nd);
    const n = diags.findIndex((d, i) => i !== sel && nd[d.diag_index] === undefined);
    if (n >= 0) setTimeout(() => setSel(n), 260); // move on by itself: one tap per word
  };
  const rest = () => { const d = { ...dec }; diags.forEach((x) => { if (d[x.diag_index] === undefined) d[x.diag_index] = true; }); setDec(d); };
  const submit = async () => {
    try {
      const idx = [...new Set([...Object.keys(dec), ...Object.keys(codes)].map(Number))];
      await api("/api/confirm", { method: "POST", body: { session_id: sid, student_id: res.student_id, decisions: idx.map((k) => ({ diag_index: k, confirmed: dec[k], code: codes[k] })), missed, review_complete: complete } });
      const yes = Object.values(dec).filter(Boolean).length;
      ok(yes ? `اعتُمد ${yes} ${yes === 1 ? "خطأ" : "أخطاء"}` : "لا أخطاء مؤكَّدة");
      if (left) toast(`${left} بلا قرار، لن تُحتسب`);
      go(`assign/${sid}`);
    } catch (e) { toast(e.message, true); }
  };

  return (
    <div class="body">
      <audio ref={audio} preload="none" />
      <div class="row"><h2>مراجعة</h2>{res.student_id && <a class="tag m" href={`#/student/${res.student_id}`}>{res.student_id}</a>}
        {data.meta.data_origin === "demo" && <span class="tag p">بالغ / تجريبي</span>}
        <span class={`tag ${left ? "a" : ""}`}>{left ? `قرارك ${left}` : "اكتملت"}</span></div>
      {diags.length > 0 && <div class="progress" aria-hidden="true"><i style={`width:${((diags.length - left) / diags.length) * 100}%`} /></div>}
      <div class="card"><div class="row" style="gap:8px">
        {(res.events || []).map((ev, i) => {
          const d = byEvent[i];
          const st = d ? (dec[d.diag_index] === undefined ? "flag" : dec[d.diag_index] ? "done" : "no") : "";
          const isMissed = !d && missed.includes(i);
          const click = () => (d ? setSel(diags.indexOf(d)) : mm ? setMissed(isMissed ? missed.filter((x) => x !== i) : [...missed, i]) : null);
          return <button class={`wchip ${st} ${isMissed ? "missed" : ""} ${d && diags[sel] === d ? "sel" : ""}`} onClick={click} tabIndex={d || mm ? 0 : -1}>{ev.word}</button>;
        })}
      </div></div>
      {diags.length === 0 && <div class="card muted">لا أخطاء مقترحة في هذه القراءة</div>}
      {cur && (
        <div class="card" style="display:flex;flex-direction:column;gap:12px">
          <div class="row"><h4 style="font-size:1.5rem">{cur.clean_word || cur.word}</h4><span class="tag a">{CODE[curCode]}</span>
            {ERR[cur.error_type] && ERR[cur.error_type] !== CODE[curCode] && <span class="tag m">{ERR[cur.error_type]}</span>}
            {cur.dialect_alert && <span class="tag p" title={cur.dialect_note_ar}>نطق لهجي محتمل</span>}
            {cur.confidence_band && <span class={`tag ${cur.confidence_band === "low" ? "m" : ""}`} title="غير معايَرة">{BAND[cur.confidence_band]}</span>}</div>
          <div class="row"><button class="btn p" onClick={play}><Icon n="play" s={18} /> {playing ? "…" : "اسمع"}</button>
            {cur.observed_approx && <span class="muted" title={opsText(cur.phoneme_ops)}>قرأ: <b>{cur.observed_approx}</b></span>}</div>
          <div class="row">
            <button class={`btn ${dec[cur.diag_index] === true ? "sel" : ""}`} onClick={() => decide(true)}><Icon n="x" s={18} /> خطأ</button>
            <button class={`btn ${dec[cur.diag_index] === false ? "sel" : ""}`} onClick={() => decide(false)}><Icon n="chk" s={18} /> سليم</button>
            <button class="btn sp" onClick={next}><Icon n="next" s={18} /> التالي</button>
          </div>
        </div>
      )}
      <Fold label="المزيد">
        {cur && (
          <div class="row" style="margin-bottom:8px" role="group" aria-label="الرمز">
            <span class="muted">الرمز</span>
            {CODES.map((c) => <button class={`btn sm ${curCode === c ? "sel" : ""}`} onClick={() => setCodes({ ...codes, [cur.diag_index]: c })} aria-pressed={curCode === c}>{CODE[c]}</button>)}
          </div>
        )}
        <div class="row">
          <button class={`btn sm ${mm ? "sel" : ""}`} onClick={() => setMm(!mm)} title="اضغط الكلمة التي أخطأ فيها الطفل ولم يرصدها النظام">فاتك خطأ</button>
          <label class="chk" title="عند التأشير تُعدّ الكلمات غير المعلَّمة سليمة، فتدخل الجلسة في حساب الاستدعاء والإنذار الكاذب"><input type="checkbox" checked={complete} onChange={(e) => setComplete(e.target.checked)} /><span>راجعت كل الكلمات</span></label>
        </div>
      </Fold>
      <div class="row">
        {diags.length > 0 && <button class="btn" onClick={rest} title="يعتمد كل غير المحسوم كأخطاء">اعتماد البقية</button>}
        <Btn class="g sp" onClick={submit}>التدريب</Btn>
      </div>
    </div>
  );
}

/* ---------- Letters (letter-sound grid results) ---------- */
export function Letters({ sid }) {
  const [data, err] = useLoad(() => api(`/api/probes/letters/${sid}`), [sid]);
  const [res, setRes] = useState(null);
  const [sel, setSel] = useState(null);
  const [playing, setPlaying] = useState(false);
  const audio = useRef(null);

  const pendingAfter = (items, from) => {
    const n = items.length;
    for (let k = 1; k <= n; k++) {
      const i = (from + k) % n;
      if (!letterUnread(items[i]) && items[i].ok !== true && !(items[i].teacher && items[i].teacher.error != null)) return i;
    }
    return null;
  };
  useEffect(() => {
    if (!data) return;
    setRes(data.session);
    if (data.session.items.length) setSel((cur) => (cur != null ? cur : pendingAfter(data.session.items, -1)));
  }, [data]);

  if (err) return <div class="body"><Err msg={err} /></div>;
  if (!res) return <div class="body"><Skeleton rows={3} /></div>;
  const items = res.items || [];
  const sm = res.summary || {};
  const it = sel != null ? items[sel] : null;
  const demo = data.meta.data_origin === "demo";

  const decide = async (index, patch, advance = false) => {
    try {
      const r = await api(`/api/probes/letters/${sid}/review`, { method: "POST", body: { decisions: [{ index, ...patch }] } });
      setRes(r.session);
      if (advance) { const n = pendingAfter(r.session.items, index); if (n != null && n !== index) setTimeout(() => setSel(n), 260); }
    } catch (e) { toast(e.message, true); }
  };
  const redo = async () => {
    try { await api("/api/probes/letters/assign", { method: "POST", body: { student_id: res.student_id } }); ok("أُسندت الحروف"); }
    catch (e) { toast(e.message, true); }
  };
  const play = () => {
    if (!it || !audio.current) return;
    const a = audio.current;
    a.src = audioUrl(res.audio_url);
    a.onloadedmetadata = () => { a.currentTime = it.play_start || 0; a.play().then(() => setPlaying(true)).catch(() => toast("تعذّر تشغيل الصوت", true)); };
    a.ontimeupdate = () => { if (a.currentTime >= (it.play_end || 0)) { a.pause(); setPlaying(false); } };
    a.onerror = () => { setPlaying(false); toast("لا يوجد تسجيل", true); };
    a.load();
  };

  return (
    <div class="body">
      <audio ref={audio} preload="none" />
      <div class="row"><h2>الحروف</h2>{res.student_id && <a class="tag m" href={`#/student/${res.student_id}`}>{res.student_id}</a>}
        {demo && <span class="tag p">بالغ / تجريبي</span>}</div>
      {res.stage === "assigned" && <div class="card muted">بانتظار الطفل</div>}
      {res.stage === "recorded" && (
        <>
          <div class="card row" style="gap:12px">
            <b style="font-size:1.6rem" aria-label="الصحيح من المقروء">{sm.correct}/{sm.read != null ? sm.read : sm.total}</b>
            {sm.incomplete && <span class="tag a" title={`مقروء ${sm.read} من ${sm.total}`}>ناقصة</span>}
            <span class={`tag ${sm.pending ? "a" : ""}`} title={sm.pending ? "بانتظار قرارك على الحروف المعلَّمة" : "راجعت كل الحروف المعلَّمة"}>{sm.pending ? "تقدير آلي" : "راجعتها"}</span>
            {(sm.error_sets || []).length > 0 && <><span class="muted">مجموعات</span>{sm.error_sets.map((x) => <span class="tag a" key={x.id}>{x.label}</span>)}</>}
            {sm.incomplete && <Btn class="sm sp" onClick={redo}><Icon n="next" s={16} /> إعادة</Btn>}
          </div>
          <div class="lgrid" role="group" aria-label="الحروف">
            {items.map((x) => (
              <button class={`lcell ${x.band === "low" ? "low" : ""} ${sel === x.index ? "sel" : ""}`} data-s={letterUnread(x) ? "unread" : letterErr(x) ? "err" : "ok"} key={x.index} onClick={() => setSel(x.index)}
                title={letterUnread(x) ? "لم يُقرأ" : undefined}
                aria-label={`${x.vocalized} ${letterUnread(x) ? "لم يُقرأ" : letterErr(x) ? "خطأ" : "سليم"}`} aria-pressed={sel === x.index}>{x.vocalized}</button>
            ))}
          </div>
          {it && letterUnread(it) && (
            <div class="card row"><b style="font-size:2.4rem;line-height:1.3">{it.vocalized}</b><span class="tag m">لم يُقرأ</span></div>
          )}
          {it && !letterUnread(it) && (
            <div class="card" style="display:flex;flex-direction:column;gap:12px">
              <div class="row"><b style="font-size:2.4rem;line-height:1.3">{it.vocalized}</b>
                {letterErr(it) && <span class="tag a">{CODE[letterCode(it)]}</span>}
                <span class={`tag ${it.band === "low" ? "m" : ""}`} title="غير معايَرة">{BAND[it.band]}</span></div>
              <div class="row">
                {res.audio_url && <button class="btn p" onClick={play}><Icon n="play" s={18} /> {playing ? "…" : "اسمع"}</button>}
                {it.ok !== true && (it.heard ? <span class="muted">قرأ: <b>{it.heard}</b></span> : <span class="muted">لم يُسمع</span>)}
              </div>
              <div class="row">
                <button class={`btn ${it.teacher && it.teacher.error === true ? "sel" : ""}`} onClick={() => decide(it.index, { error: true }, true)}><Icon n="x" s={18} /> خطأ</button>
                <button class={`btn ${it.teacher && it.teacher.error === false ? "sel" : ""}`} onClick={() => decide(it.index, { error: false }, true)}><Icon n="chk" s={18} /> سليم</button>
                <button class="btn sp" onClick={() => { const n = pendingAfter(items, it.index); setSel(n != null ? n : (it.index + 1) % items.length); }}><Icon n="next" s={18} /> التالي</button>
              </div>
              <Fold label="المزيد">
                <div class="row" role="group" aria-label="الرمز">
                  <span class="muted">الرمز</span>
                  {CODES.map((c) => <button class={`btn sm ${letterErr(it) && letterCode(it) === c ? "sel" : ""}`} aria-pressed={letterErr(it) && letterCode(it) === c}
                    onClick={() => decide(it.index, letterErr(it) ? { code: c } : { code: c, error: true })}>{CODE[c]}</button>)}
                </div>
              </Fold>
            </div>
          )}
          {sm.pending === 0 && <NextBar sid={sid} />}
          {!sm.incomplete && !it && <Fold label="المزيد"><div class="row"><Btn class="sm" onClick={redo}><Icon n="next" s={16} /> إعادة</Btn></div></Fold>}
        </>
      )}
    </div>
  );
}

/* ---------- Assign ---------- */
export function Assign({ sid }) {
  const [data, err] = useLoad(() => api(`/api/practice/${sid}`), [sid]);
  const [pick, setPick] = useState(null);
  if (err) return <div class="body"><Err msg={err} /></div>;
  if (!data) return <div class="body"><Skeleton rows={3} /></div>;
  const items = data.items || [];
  const chosen = pick || items.map((i) => i.item_id);
  const toggle = (id) => setPick(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
  const send = async () => {
    try { await api(`/api/sessions/${sid}/assign`, { method: "POST", body: { item_ids: chosen } }); ok(`أُسند ${chosen.length} ${chosen.length === 1 ? "كلمة" : "كلمات"} للتدريب`); await goNext(sid); }
    catch (e) { toast(e.message, true); }
  };
  return (
    <div class="body">
      <div class="row"><h2>التدريب</h2><span class="tag m">من الأخطاء المؤكَّدة فقط</span></div>
      {items.length === 0 && <div class="card muted">لا كلمات للتدريب. أكّد خطأً واحداً على الأقل.</div>}
      <div class="card" style="display:flex;flex-direction:column;gap:8px">
        {items.map((it) => (
          <label class="chk" key={it.item_id}><input type="checkbox" checked={chosen.includes(it.item_id)} onChange={() => toggle(it.item_id)} /><b style="font-size:1.2rem">{it.target_display || it.target}</b><span class="tag m">{ERR[it.error_type] || it.error_type}</span></label>
        ))}
      </div>
      <div class="row"><a class="btn" href={`#/review/${sid}`}>رجوع</a><Btn class="p sp" disabled={chosen.length === 0} title={chosen.length ? "" : "اختر كلمة واحدة على الأقل"} onClick={send}>إسناد</Btn></div>
    </div>
  );
}

/* ---------- Library ---------- */
export function Library() {
  const [data, err, reload] = useLoad(() => api("/api/texts"));
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [words, setWords] = useState(null);
  const [edit, setEdit] = useState(-1);

  const tashkeel = async () => { try { setWords((await api("/api/texts/tashkeel", { method: "POST", body: { text: body } })).words); } catch (e) { toast(e.message, true); } };
  const save = async () => {
    try {
      await api("/api/texts", { method: "POST", body: { title, body, tashkeel: words ? words.map((w) => w.tashkeel).join(" ") : null } });
      setAdding(false); setTitle(""); setBody(""); setWords(null); ok("حُفظ النص"); reload();
    } catch (e) { toast(e.message, true); }
  };
  const del = async (id) => { try { await api(`/api/texts/${id}`, { method: "DELETE" }); ok("حُذف النص"); reload(); } catch (e) { toast(e.message, true); } };

  return (
    <div class="body">
      <div class="row"><h2>النصوص</h2><button class="btn g sp" onClick={() => setAdding(!adding)}><Icon n="plus" s={18} /> نص</button></div>
      <Err msg={err} />
      {adding && (
        <div class="card" style="display:flex;flex-direction:column;gap:10px">
          <input type="text" placeholder="العنوان" value={title} onInput={(e) => setTitle(e.target.value)} aria-label="العنوان" />
          <textarea rows={3} value={body} onInput={(e) => { setBody(e.target.value); setWords(null); }} aria-label="النص" placeholder="الصق النص" />
          <div class="row"><Btn class="p" disabled={!body.trim()} onClick={tashkeel}>تشكيل</Btn></div>
          {words && (
            <div>
              <div class="big" style="font-size:1.6rem;line-height:2.2">
                {words.map((w, i) => edit === i
                  ? <input type="text" style="width:130px;font-size:1.2rem" value={w.tashkeel} autoFocus onInput={(e) => setWords(words.map((x, j) => j === i ? { ...x, tashkeel: e.target.value } : x))} onBlur={() => setEdit(-1)} />
                  : <button class="wchip" style="margin:2px" onClick={() => setEdit(i)}>{w.tashkeel}</button>)}
              </div>
              <div class="muted">اضغط كلمة لتصحيح تشكيلها</div>
            </div>
          )}
          <div class="row"><Btn class="g sp" disabled={!title.trim() || !body.trim()} title={title.trim() ? "" : "اكتب عنواناً"} onClick={save}>حفظ</Btn></div>
        </div>
      )}
      <div class="card scroll"><table><tbody>
        {data && data.texts.map((t) => (
          <tr key={t.id}><td>{t.title}</td><td><span class="tag">{t.level === "sample" ? "عينة" : t.tashkeel ? "مشكول" : "نص"}</span></td><td><ConfirmBtn onConfirm={() => del(t.id)}>حذف</ConfirmBtn></td></tr>
        ))}
      </tbody></table></div>
    </div>
  );
}

/* ---------- Reports ---------- */
export function Reports() {
  const [data, err] = useLoad(() => api("/api/sessions"));
  const rows = data ? data.sessions.filter((x) => x.stage !== "analyzed") : [];
  return (
    <div class="body">
      <h2>التقارير</h2>
      <Err msg={err} />
      {!data && !err && <Skeleton rows={3} />}
      {data && rows.length === 0 && <div class="empty"><Art n="empty-data" w={200} /><b>لا توجد بيانات بعد</b></div>}
      <div style="display:flex;flex-direction:column;gap:10px">
        {rows.map((x) => (
          <a class="card row" style="text-decoration:none;color:inherit" href={`#/report/${x.id}`} key={x.id}>
            <b>{x.student_id}</b><span class="muted">{fmtDate(x.created_at)}</span>
            {x.data_origin === "demo" && <span class="tag p">بالغ / تجريبي</span>}
          </a>
        ))}
      </div>
    </div>
  );
}

export function Report({ sid }) {
  const [data, err] = useLoad(() => api(`/api/sessions/${sid}`), [sid]);
  const [tab, setTab] = useState("t");
  const [ack, setAck] = useState(false);
  const [marked, setMarked] = useState(false);
  useEffect(() => {
    if (!data) return;
    if (!data.rereads.some((r) => !r.seen)) { setMarked(true); return; }
    api(`/api/sessions/${sid}/seen`, { method: "POST", body: {} }).catch(() => {}).then(() => setMarked(true));
  }, [data]);
  if (err) return <div class="body"><Err msg={err} /></div>;
  if (!data) return <div class="body"><Skeleton rows={3} /></div>;
  const res = data.session, sm = data.summary;
  const confirmed = (res.diagnostics || []).filter((d) => d.confirmed === true);
  const re = data.rereads[0];
  const after = {};
  if (re) (re.comparisons || []).forEach((c) => { after[c.word] = c.after_status; });
  const AFTER = { ok: "سليمة", unmeasured: "غير مقيسة" };
  const date = new Date(sm.created_at * 1000).toLocaleDateString("ar");
  const words = confirmed.map((d) => d.clean_word).join("، ");

  return (
    <div class="body">
      <div class="row no-print"><h2>التقرير</h2>
        <button class={`btn sm ${tab === "t" ? "sel" : ""}`} onClick={() => setTab("t")}>معلم</button>
        <button class={`btn sm ${tab === "p" ? "sel" : ""}`} onClick={() => setTab("p")}>أهل</button>
        <button class="btn sp" disabled={tab === "p" && !ack} onClick={() => window.print()}>طباعة</button></div>
      {tab === "t" ? (
        <div class="paper">
          <div class="row"><b style="font-size:1.2rem">{res.student_id} · {date}</b>{data.meta.data_origin === "demo" && <span class="tag p">بالغ / تجريبي</span>}<span class="muted sp">يرصد صعوبات القراءة ويدرّب عليها</span></div>
          <div class="grid2">
            <div style="border:1px solid #ddd;border-radius:10px;padding:10px"><b>الدقة</b><div style="font-size:1.6rem">{sm.accuracy != null ? `${sm.accuracy}٪` : "—"}</div>{sm.accuracy == null && <div class="muted">بانتظار قرارك على كل الكلمات</div>}</div>
            <div style="border:1px solid #ddd;border-radius:10px;padding:10px"><b>السرعة</b><div style="font-size:1.6rem">{sm.speed_wpm != null ? `${sm.speed_wpm} كلمة/د` : "—"}</div></div>
          </div>
          <table><thead><tr><th>الكلمة</th><th>النوع</th><th>إعادة الجملة</th></tr></thead><tbody>
            {confirmed.length === 0 && <tr><td colspan="3" class="muted">لا أخطاء مؤكَّدة</td></tr>}
            {confirmed.map((d) => <tr><td>{d.clean_word}</td><td>{CODE[codeOf(d)]}</td><td>{re ? (AFTER[after[d.clean_word]] || "متعثرة") : "لم تُسجَّل"}</td></tr>)}
          </tbody></table>
          <div class="muted" style="font-size:.85rem">تغيّر ملحوظ لا يعني أثراً مثبتاً: إعادة الجملة بعد التدريب مباشرة تتأثر بالذاكرة القريبة.</div>
        </div>
      ) : (
        <div class="paper">
          <div>قرأ الطفل اليوم جملة قصيرة.{confirmed.length ? ` اشتغلنا على ${confirmed.length === 1 ? "كلمة" : "كلمات"}: ${words}.` : " لم نحتج إلى تدريب خاص."} ننصح بقراءة قصيرة يومية معه، بلا استعجال.</div>
          <label class="chk no-print"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /><span>راجعه المعلم</span></label>
        </div>
      )}
      {marked && data.rereads.length > 0 && <NextBar sid={sid} />}
    </div>
  );
}
