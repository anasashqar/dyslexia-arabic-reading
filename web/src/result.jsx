import { useEffect, useRef, useState } from "preact/hooks";
import { api, audioUrl } from "./api.js";
import { NextBar, refreshDecisions } from "./decisions.jsx";
import { Art, BAND, Btn, CODE, CODES, DECISION, ERR, ErrorBox, Fold, Icon, KIND, Skeleton, Who, codeOf, fmtDate, go, letterCode, letterErr, letterUnread, ok, opsText, toast, useLoad } from "./ui.jsx";

// «النتيجة»: one layout for every assessment. summary line -> text chips or letter grid -> selected item -> «الخلاصة».

function usePlayer() {
  const ref = useRef(null);
  const [playing, setPlaying] = useState(false);
  const play = (url, start, end) => {
    const a = ref.current;
    if (!a) return;
    a.src = audioUrl(url);
    a.onloadedmetadata = () => { a.currentTime = start || 0; a.play().then(() => setPlaying(true)).catch(() => toast("تعذّر تشغيل الصوت", true)); };
    a.ontimeupdate = () => { if (a.currentTime >= (end || 0)) { a.pause(); setPlaying(false); } };
    a.onerror = () => { setPlaying(false); toast("لا يوجد تسجيل", true); };
    a.load();
  };
  return [ref, playing, play];
}

const Head = ({ code, demo, ts }) => (
  <div class="row"><h2>النتيجة</h2>{code && <Who code={code} size="sm" href={`#/student/${code}`} />}
    {ts ? <span class="muted">{fmtDate(ts)}</span> : null}{demo && <span class="tag p">بالغ / تجريبي</span>}</div>
);

// score on top: «x/y», speed (reading), review status, incomplete
function SummaryLine({ type, score, speed, left, incomplete, sets, children }) {
  return (
    <div class="card row" style="gap:12px" data-sec="summary">
      <Icon n={type === "letters" ? "grid" : "lines"} s={20} /><span class="muted">{KIND[type]}</span>
      <b style="font-size:1.6rem" aria-label="الصحيح من المقروء" data-score>{score}</b>
      {speed != null && <span class="tag m" title="كلمة في الدقيقة">{speed} ك/د</span>}
      {(left > 0 || !incomplete) && <span class={`tag ${left ? "a" : ""}`} title={left ? "بانتظار قرارك على المعلَّم" : "راجعت كل المعلَّم"} data-status={left ? "open" : "done"}>{left ? `يحتاج مراجعتك ${left}` : "راجعتها"}</span>}
      {incomplete && <span class="tag a" title="لم تُقرأ كل الحروف">ناقصة</span>}
      {(sets || []).map((x) => <span class="tag a" key={x.id}>{x.label}</span>)}
      {children}
    </div>
  );
}

// the selected word or letter: listen, what the system heard, code, confidence, verdict, code change under «المزيد»
function ItemPanel({ big, heard, heardTip, code, tags, band, canPlay, onPlay, playing, verdict, onDecide, onNext, more }) {
  return (
    <div class="card" style="display:flex;flex-direction:column;gap:12px" data-sec="panel">
      <div class="row"><b class="item-big">{big}</b>
        {code && <span class="tag a">{code}</span>}{tags}
        {band && <span class={`tag ${band === "low" ? "m" : ""}`} title="غير معايَرة">{BAND[band]}</span>}</div>
      <div class="row">
        {canPlay && <button class="btn p" onClick={onPlay}><Icon n="play" s={18} /> {playing ? "…" : "اسمع"}</button>}
        <span class="muted" title={heardTip}>سمع النظام: <b>{heard || "لم يُسمع"}</b></span>
      </div>
      <div class="row">
        <button class={`btn ${verdict === true ? "sel" : ""}`} aria-pressed={verdict === true} onClick={() => onDecide(true)}><Icon n="x" s={18} /> خطأ</button>
        <button class={`btn ${verdict === false ? "sel" : ""}`} aria-pressed={verdict === false} onClick={() => onDecide(false)}><Icon n="chk" s={18} /> سليم</button>
        <button class="btn sp" onClick={onNext}><Icon n="next" s={18} /> التالي</button>
      </div>
      <Fold label="المزيد">{more}</Fold>
    </div>
  );
}

const CodePicker = ({ value, onPick }) => (
  <div class="row" role="group" aria-label="الرمز">
    <span class="muted">الرمز</span>
    {CODES.map((c) => <button class={`btn sm ${value === c ? "sel" : ""}`} key={c} aria-pressed={value === c} onClick={() => onPick(c)}>{CODE[c]}</button>)}
  </div>
);

// one line of meaning + the next step; shown when everything is reviewed
function Khulasa({ line, primary, secondary }) {
  return (
    <div class="card khulasa" data-sec="khulasa">
      <h3 class="sec">الخلاصة</h3>
      <div class="k-line">{line}</div>
      <div class="row">{primary}{secondary}</div>
    </div>
  );
}

// the re-reading of the same sentence: before -> after, and the teacher's call
export function RereadCard({ sid, session, rereads }) {
  const re = rereads[0];
  const [dec, setDec] = useState(session.reread_decision ? session.reread_decision.decision : "");
  useEffect(() => {
    if (rereads.some((r) => !r.seen)) api(`/api/sessions/${sid}/seen`, { method: "POST", body: {} }).then(refreshDecisions).catch(() => {});
  }, [sid]);
  const total = re.total_confirmed || 0, after = Math.max(total - (re.improved_count || 0), 0);
  const choose = async (v) => {
    try { await api(`/api/sessions/${sid}/reread-decision`, { method: "POST", body: { decision: v } }); setDec(v); ok("حُفظ القرار"); }
    catch (e) { toast(e.message, true); }
  };
  const ST = { ok: ["chk", "سليمة", ""], unmeasured: ["minus", "غير مقيسة", "m"] };
  return (
    <div class="card" style="display:flex;flex-direction:column;gap:10px" data-sec="reread">
      <div class="row"><h3 class="sec">إعادة القراءة</h3>
        <span class="ico-tip" tabIndex={0} aria-label="تغيّر ملحوظ لا يعني أثراً مثبتاً" title="تغيّر ملحوظ لا يعني أثراً مثبتاً: إعادة الجملة بعد التدريب مباشرة تتأثر بالذاكرة القريبة"><Icon n="info" s={16} /></span>
        <span class="tag m">قبل {total}</span><Icon n="next" s={16} /><span class={`tag ${after < total ? "" : "a"}`}>بعد {after}</span><span class="muted">متعثرة</span>
        {re.wcpm_before != null && re.wcpm_after != null && <span class="row" style="gap:4px" title="كلمة في الدقيقة"><span class="tag m">{re.wcpm_before}</span><Icon n="next" s={14} /><span class="tag m">{re.wcpm_after} ك/د</span></span>}</div>
      {(re.comparisons || []).length > 0 && (
        <div class="row" style="gap:6px">{re.comparisons.map((c) => {
          const [ic, lab, cls] = ST[c.after_status] || ["x", "متعثرة", "a"];
          return <span class={`tag ${cls}`} key={c.word} title={lab}><Icon n={ic} s={14} /> {c.word}</span>;
        })}</div>
      )}
      <div class="row" role="group" aria-label="القرار">
        {Object.entries(DECISION).map(([k, t]) => <button class={`btn ${dec === k ? "sel" : ""}`} key={k} data-d={k} aria-pressed={dec === k} onClick={() => choose(k)}>{t}</button>)}
      </div>
    </div>
  );
}

const meaningOf = (confirmed, pick) => {
  if (!confirmed.length) return "لا أخطاء مؤكَّدة";
  const by = {};
  confirmed.forEach((d) => { const c = pick(d); (by[c] = by[c] || []).push(d.clean_word || d.word); });
  const top = Object.keys(by).sort((a, b) => by[b].length - by[a].length)[0];
  return `أخطاء ${CODE[top]} في: ${[...new Set(by[top])].slice(0, 3).join("، ")}`;
};

/* ---------- reading result ---------- */
export function Review({ sid }) {
  const [data, err, reload] = useLoad(() => api(`/api/sessions/${sid}`), [sid]);
  const [dec, setDec] = useState({});
  const [sel, setSel] = useState(0);
  const [mm, setMm] = useState(false);
  const [missed, setMissed] = useState([]);
  const [complete, setComplete] = useState(false);
  const [codes, setCodes] = useState({});
  const [audio, playing, play] = usePlayer();

  useEffect(() => {
    if (!data) return;
    const d = {};
    (data.session.diagnostics || []).forEach((x) => { if (x.confirmed != null) d[x.diag_index] = x.confirmed; });
    setDec(d);
    setMissed([]);
    setComplete(!!data.session.review_complete);
  }, [data]);

  if (err) return <div class="body"><ErrorBox msg={err} /></div>;
  if (!data) return <div class="body"><Skeleton rows={3} /></div>;
  const res = data.session;
  const diags = res.diagnostics || [];
  const total = (res.events || []).length;
  const byEvent = {};
  diags.forEach((d) => { byEvent[d.event_index] = d; });
  const cur = diags[sel];
  const codeFor = (d) => codes[d.diag_index] || codeOf(d);
  const curCode = cur ? codeFor(cur) : "";
  const left = diags.filter((d) => dec[d.diag_index] === undefined).length;
  const wrong = diags.filter((d) => dec[d.diag_index] !== false).length + missed.filter((i) => !byEvent[i]).length;  // undecided flags count until you decide
  const confirmed = diags.filter((d) => dec[d.diag_index] === true);
  const rereads = data.rereads || [];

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
  const save = async () => {
    const idx = [...new Set([...Object.keys(dec), ...Object.keys(codes)].map(Number))];
    await api("/api/confirm", { method: "POST", body: { session_id: sid, student_id: res.student_id, decisions: idx.map((k) => ({ diag_index: k, confirmed: dec[k], code: codes[k] })), missed, review_complete: complete } });
    refreshDecisions();
  };
  const finish = (to) => async () => {
    try { await save(); go(to); } catch (e) { toast(e.message, true); }
  };
  const saveOnly = async () => {
    try { await save(); ok("حُفظ"); reload(); } catch (e) { toast(e.message, true); }
  };

  return (
    <div class="body">
      <audio ref={audio} preload="none" />
      <Head code={res.student_id} demo={data.meta.data_origin === "demo"} ts={data.meta.created_at} />
      <SummaryLine type="reading" score={`${total - wrong}/${total}`} speed={data.summary.speed_wpm} left={left} />
      {diags.length > 0 && <div class="progress" aria-hidden="true"><i style={`width:${((diags.length - left) / diags.length) * 100}%`} /></div>}
      <div class="cols w">
      <div class="pane"><div class="card"><div class="row" style="gap:8px">
        {(res.events || []).map((ev, i) => {
          const d = byEvent[i];
          const st = d ? (dec[d.diag_index] === undefined ? "flag" : dec[d.diag_index] ? "done" : "no") : "";
          const isMissed = !d && missed.includes(i);
          const click = () => (d ? setSel(diags.indexOf(d)) : mm ? setMissed(isMissed ? missed.filter((x) => x !== i) : [...missed, i]) : null);
          return <button class={`wchip ${st} ${isMissed ? "missed" : ""} ${d && diags[sel] === d ? "sel" : ""}`} key={i} onClick={click} tabIndex={d || mm ? 0 : -1}>{ev.word}</button>;
        })}
      </div></div></div>
      <div class="pane">
      {diags.length === 0 && <div class="card muted">لا أخطاء مقترحة في هذه القراءة</div>}
      {cur && (
        <ItemPanel big={cur.clean_word || cur.word} code={CODE[curCode]}
          tags={<>{ERR[cur.error_type] && ERR[cur.error_type] !== CODE[curCode] && <span class="tag m">{ERR[cur.error_type]}</span>}
            {cur.dialect_alert && <span class="tag p" title={cur.dialect_note_ar}>نطق لهجي محتمل</span>}</>}
          band={cur.confidence_band} heard={cur.observed_approx} heardTip={opsText(cur.phoneme_ops)}
          canPlay onPlay={() => play(res.audio_url, cur.play_start, cur.play_end)} playing={playing}
          verdict={dec[cur.diag_index]} onDecide={decide} onNext={next}
          more={<div style="display:flex;flex-direction:column;gap:8px">
            <CodePicker value={curCode} onPick={(c) => setCodes({ ...codes, [cur.diag_index]: c })} />
            <div class="row">
              <button class={`btn sm ${mm ? "sel" : ""}`} aria-pressed={mm} onClick={() => setMm(!mm)} title="اضغط الكلمة التي أخطأ فيها الطفل ولم يرصدها النظام">فاتك خطأ</button>
              <label class="chk" title="عند التأشير تُعدّ الكلمات غير المعلَّمة سليمة، فتدخل الجلسة في حساب الاستدعاء والإنذار الكاذب"><input type="checkbox" checked={complete} onChange={(e) => setComplete(e.target.checked)} /><span>راجعت كل الكلمات</span></label>
            </div>
          </div>} />
      )}
      <div class="row">
        {left > 0 && <button class="btn" onClick={rest} title="يعتمد كل غير المحسوم كأخطاء">اعتماد البقية</button>}
        <Btn class="sp" onClick={saveOnly}>حفظ</Btn>
      </div>
      </div>
      </div>
      {left === 0 && (
        <Khulasa line={meaningOf(confirmed, codeFor)}
          primary={confirmed.length > 0 ? <Btn class="p" onClick={finish(`assign/${sid}`)}>إسناد تدريب</Btn> : <Btn class="p" onClick={finish(`student/${res.student_id}`)}>الملف</Btn>}
          secondary={confirmed.length > 0 ? <Btn onClick={finish(`student/${res.student_id}`)}>الملف</Btn> : null} />
      )}
      {rereads.length > 0 && <RereadCard sid={sid} session={res} rereads={rereads} />}
      {left === 0 && res.stage !== "analyzed" && <NextBar sid={sid} />}
    </div>
  );
}

/* ---------- letters result ---------- */
export function Letters({ sid }) {
  const [data, err] = useLoad(() => api(`/api/probes/letters/${sid}`), [sid]);
  const [res, setRes] = useState(null);
  const [sel, setSel] = useState(null);
  const [plan, setPlan] = useState(undefined);
  const [audio, playing, play] = usePlayer();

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
  const done = !!res && res.stage === "recorded" && res.summary.pending === 0 && !res.summary.incomplete;
  useEffect(() => {
    if (!done) return;
    api(`/api/students/${res.student_id}/summary`).then((d) => setPlan(d.plan)).catch(() => setPlan(null));
  }, [done, res && res.student_id]);

  if (err) return <div class="body"><ErrorBox msg={err} /></div>;
  if (!res) return <div class="body"><Skeleton rows={3} /></div>;
  const items = res.items || [];
  const sm = res.summary || {};
  const it = sel != null ? items[sel] : null;
  const demo = data.meta.data_origin === "demo";

  const decide = async (index, patch, advance = false) => {
    try {
      const r = await api(`/api/probes/letters/${sid}/review`, { method: "POST", body: { decisions: [{ index, ...patch }] } });
      setRes(r.session);
      refreshDecisions();
      if (advance) { const n = pendingAfter(r.session.items, index); if (n != null && n !== index) setTimeout(() => setSel(n), 260); }
    } catch (e) { toast(e.message, true); }
  };
  const redo = async () => {
    try { await api("/api/probes/letters/assign", { method: "POST", body: { student_id: res.student_id } }); ok("أُسندت الحروف"); }
    catch (e) { toast(e.message, true); }
  };
  const nSets = (sm.error_sets || []).map((x) => x.label);
  const line = sm.correct === sm.read ? "لا أخطاء في الحروف المقروءة" : `أخطاء في الحروف المتشابهة بالنقاط: ${nSets.join(" · ")}`;
  const stuLink = `student/${res.student_id}`;

  return (
    <div class="body">
      <audio ref={audio} preload="none" />
      <Head code={res.student_id} demo={demo} ts={data.meta.created_at} />
      {res.stage === "assigned" && <div class="card muted">بانتظار الطفل</div>}
      {res.stage === "recorded" && (
        <>
          <SummaryLine type="letters" score={`${sm.correct}/${sm.read != null ? sm.read : sm.total}`} left={sm.pending} incomplete={sm.incomplete} sets={sm.error_sets}>
            {sm.incomplete && <Btn class="sm sp" onClick={redo}><Icon n="next" s={16} /> إعادة</Btn>}
          </SummaryLine>
          <div class="cols w">
          <div class="pane">
          <div class="lgrid" role="group" aria-label="الحروف">
            {items.map((x) => (
              <button class={`lcell ${x.band === "low" ? "low" : ""} ${sel === x.index ? "sel" : ""}`} data-s={letterUnread(x) ? "unread" : letterErr(x) ? "err" : "ok"} key={x.index} onClick={() => setSel(x.index)}
                title={letterUnread(x) ? "لم يُقرأ" : undefined}
                aria-label={`${x.vocalized} ${letterUnread(x) ? "لم يُقرأ" : letterErr(x) ? "خطأ" : "سليم"}`} aria-pressed={sel === x.index}>{x.vocalized}</button>
            ))}
          </div>
          </div>
          <div class="pane">
          {it && letterUnread(it) && (
            <div class="card row"><b class="item-big">{it.vocalized}</b><span class="tag m">لم يُقرأ</span></div>
          )}
          {it && !letterUnread(it) && (
            <ItemPanel big={it.vocalized} code={letterErr(it) ? CODE[letterCode(it)] : null} band={it.band}
              heard={it.heard} canPlay={!!res.audio_url} onPlay={() => play(res.audio_url, it.play_start, it.play_end)} playing={playing}
              verdict={it.teacher && it.teacher.error != null ? it.teacher.error : undefined}
              onDecide={(v) => decide(it.index, { error: v }, true)}
              onNext={() => { const n = pendingAfter(items, it.index); setSel(n != null ? n : (it.index + 1) % items.length); }}
              more={<CodePicker value={letterErr(it) ? letterCode(it) : ""} onPick={(c) => decide(it.index, letterErr(it) ? { code: c } : { code: c, error: true })} />} />
          )}
          </div>
          </div>
          {done && (
            <Khulasa line={line}
              primary={plan && plan.assign_sid && sm.correct !== sm.read
                ? <a class="btn p" href={`#/assign/${plan.assign_sid}`}>إسناد تدريب</a>
                : sm.correct !== sm.read && plan !== undefined
                  ? <a class="btn p" href={`#/assess/${res.student_id}`} title="التدريب يُبنى من أخطاء قراءة النص المؤكَّدة">قراءة نص</a>
                  : <a class="btn p" href={`#/${stuLink}`}>الملف</a>}
              secondary={sm.correct !== sm.read ? <a class="btn" href={`#/${stuLink}`}>الملف</a> : null} />
          )}
          {done && <NextBar sid={sid} />}
          {!sm.incomplete && !it && <Fold label="المزيد"><div class="row"><Btn class="sm" onClick={redo}><Icon n="next" s={16} /> إعادة</Btn></div></Fold>}
        </>
      )}
    </div>
  );
}

/* ---------- reports ---------- */
export function Reports() {
  const [data, err] = useLoad(() => api("/api/sessions"));
  const rows = data ? data.sessions.filter((x) => x.stage !== "analyzed") : [];
  return (
    <div class="body">
      <h2>التقارير</h2>
      <ErrorBox msg={err} />
      {!data && !err && <Skeleton rows={3} />}
      {data && rows.length === 0 && <div class="empty"><Art n="empty-data" w={200} /><b>لا توجد بيانات بعد</b></div>}
      <div class="fit" style="display:flex;flex-direction:column;gap:10px">
        {rows.map((x) => (
          <a class="card row" style="text-decoration:none;color:inherit" href={`#/report/${x.id}`} key={x.id}>
            <Who code={x.student_id} name={x.name} /><span class="muted">{fmtDate(x.created_at)}</span>
            {x.accuracy != null && <span class="tag m">{x.accuracy}٪</span>}
            {x.data_origin === "demo" && <span class="tag p">بالغ / تجريبي</span>}
            <span class="sp"><Icon n="next" s={18} /></span>
          </a>
        ))}
      </div>
    </div>
  );
}

// one page, the same three numbers as the profile (letters, accuracy, speed) + the confirmed errors + the re-reading
export function Report({ sid }) {
  const [data, err] = useLoad(() => api(`/api/sessions/${sid}`), [sid]);
  const [sum, setSum] = useState(null);
  const [tab, setTab] = useState("t");
  const [ack, setAck] = useState(false);
  useEffect(() => {
    if (data) api(`/api/students/${data.session.student_id}/summary`).then(setSum).catch(() => {});
  }, [data]);
  if (err) return <div class="body"><ErrorBox msg={err} /></div>;
  if (!data) return <div class="body"><Skeleton rows={3} /></div>;
  const res = data.session, sm = data.summary;
  const confirmed = (res.diagnostics || []).filter((d) => d.confirmed === true);
  const re = data.rereads[0];
  const after = {};
  if (re) (re.comparisons || []).forEach((c) => { after[c.word] = c.after_status; });
  const AFTER = { ok: "سليمة", unmeasured: "غير مقيسة" };
  const date = new Date(sm.created_at * 1000).toLocaleDateString("ar");
  const words = confirmed.map((d) => d.clean_word).join("، ");
  const L = sum && sum.level.letters && sum.level.letters.stage === "recorded" ? sum.level.letters : null;
  const cell = "border:1px solid #ddd;border-radius:10px;padding:10px";

  return (
    <div class="body">
      <div class="row no-print"><h2>التقرير</h2>
        <Who code={res.student_id} size="sm" href={`#/student/${res.student_id}`} />
        <button class={`btn sm ${tab === "t" ? "sel" : ""}`} onClick={() => setTab("t")}>معلم</button>
        <button class={`btn sm ${tab === "p" ? "sel" : ""}`} onClick={() => setTab("p")}>أهل</button>
        <button class="btn sp" disabled={tab === "p" && !ack} onClick={() => window.print()}>طباعة</button></div>
      {data.rereads.length > 0 && <div class="no-print"><RereadCard sid={sid} session={res} rereads={data.rereads} /></div>}
      {tab === "t" ? (
        <div class="paper">
          <div class="row"><b style="font-size:1.2rem"><Who code={res.student_id} /></b><span class="muted">{date}</span>{data.meta.data_origin === "demo" && <span class="tag p">بالغ / تجريبي</span>}<span class="muted sp">يرصد صعوبات القراءة ويدرّب عليها</span></div>
          <div class="grid3">
            <div style={cell}><b>الحروف</b><div style="font-size:1.6rem">{L ? `${L.correct}/${L.read}` : "—"}</div>{L && L.auto && <div class="muted">آلي</div>}</div>
            <div style={cell}><b>دقة القراءة</b><div style="font-size:1.6rem">{sm.accuracy != null ? `${sm.accuracy}٪` : "—"}</div>{sm.accuracy == null && <div class="muted">بانتظار قرارك</div>}</div>
            <div style={cell}><b>السرعة</b><div style="font-size:1.6rem">{sm.speed_wpm != null ? `${sm.speed_wpm} ك/د` : "—"}</div></div>
          </div>
          <table><thead><tr><th>الكلمة</th><th>النوع</th><th>إعادة الجملة</th></tr></thead><tbody>
            {confirmed.length === 0 && <tr><td colspan="3" class="muted">لا أخطاء مؤكَّدة</td></tr>}
            {confirmed.map((d) => <tr key={d.diag_index}><td>{d.clean_word}</td><td>{CODE[codeOf(d)]}</td><td>{re ? (AFTER[after[d.clean_word]] || "متعثرة") : "لم تُسجَّل"}</td></tr>)}
          </tbody></table>
          <div class="muted" style="font-size:.85rem">وصفي، بلا معايير عمرية. تغيّر ملحوظ لا يعني أثراً مثبتاً.</div>
        </div>
      ) : (
        <div class="paper">
          <div>قرأ الطفل اليوم جملة قصيرة.{confirmed.length ? ` اشتغلنا على ${confirmed.length === 1 ? "كلمة" : "كلمات"}: ${words}.` : " لم نحتج إلى تدريب خاص."} ننصح بقراءة قصيرة يومية معه، بلا استعجال.</div>
          <label class="chk no-print"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /><span>راجعه المعلم</span></label>
        </div>
      )}
      {data.rereads.length > 0 && <NextBar sid={sid} />}
    </div>
  );
}
