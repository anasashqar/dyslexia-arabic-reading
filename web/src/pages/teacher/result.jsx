import { useEffect, useRef, useState } from "preact/hooks";
import { api, session as authSession } from "../../lib/api.js";
import { DemoStepsBar, setDemoFlow } from "../../lib/demo_flow.jsx";
import { playClip, preloadClip, stopClip } from "../../lib/player.js";
import { speakWord } from "../../game/sfx.js";
import { ACTIVITY_META, activityKindForItem } from "../../game/planner.js";
import { NextBar, refreshDecisions } from "../../components/decisions.jsx";
import { Art, BAND, Btn, CODE, CODES, DECISION, ErrorBox, Fold, Icon, KIND, Skeleton, Who, codeOf, fmtDate, go, letterCode, letterErr, letterUnread, num, ok, opsText, toast, useLoad } from "../../components/ui.jsx";

// «النتيجة»: summary line -> word chips / letter grid -> selected item (auto-saved) -> «الخلاصة» with inline practice checklist & direct hand-off.

function usePlayer() {
  const [playing, setPlaying] = useState(false);
  const seqRef = useRef(0);
  useEffect(() => stopClip, []);
  const play = (url, start, end) => {
    const id = ++seqRef.current;
    setPlaying(true);
    playClip(url, start, end)
      .then(() => { if (seqRef.current === id) setPlaying(false); })
      .catch(() => {
        if (seqRef.current === id) {
          setPlaying(false);
          toast(url ? "تعذّر تشغيل المقطع" : "لا يوجد تسجيل", true);
        }
      });
  };
  return [playing, play];
}

const Head = ({ code, demo, ts }) => (
  <div class="row"><h2>النتيجة</h2>{code && <Who code={code} size="sm" href={`#/student/${code}`} />}
    {ts ? <span class="muted">{fmtDate(ts)}</span> : null}{demo && <span class="tag p">بالغ / تجريبي</span>}</div>
);

function SummaryLine({ type, score, speed, left, incomplete, sets, hasItems = true, children }) {
  const doneLabel = hasItems ? "تمّت المراجعة" : "سليمة آلياً";
  return (
    <div class="sum-strip" data-sec="summary">
      <Icon n={type === "letters" ? "grid" : "lines"} s={18} />
      <span class="muted">{KIND[type]}</span>
      <b class="sum-score" aria-label="الصحيح من المقروء" data-score>{score}</b>
      {speed != null && <span class="muted" title="كلمة في الدقيقة">{num(speed)} ك/د</span>}
      {(left > 0 || !incomplete) && <span class={`tag ${left ? "a" : ""}`} title={left ? "بانتظار قرارك على المعلَّم" : doneLabel} data-status={left ? "open" : "done"}>{left ? `يحتاج مراجعتك ${num(left)}` : doneLabel}</span>}
      {incomplete && <span class="tag a" title="لم تُقرأ كل الحروف">ناقصة</span>}
      {(sets || []).map((x) => <span class="tag a" key={x.id}>{x.label}</span>)}
      {children}
    </div>
  );
}

function ItemPanel({ big, heard, heardTip, dialectNote, code, tags, band, canPlay, noAudioHint, onPlay, onSpeakRef, speakLabel = "نطق الكلمة", playing, verdict, onDecide, more, extraAction, inline = false }) {
  return (
    <div class={inline ? "rev-panel" : "card rev-panel"} data-sec="panel">
      <div class="row" style="gap:10px">
        <b class="item-big">{big}</b>
        {code && <span class="tag a">{code}</span>}{tags}
        {band && <span class={`tag ${band === "low" ? "m" : ""}`} title="غير معايَرة">{BAND[band]}</span>}
        <span class="muted sp" style="font-size:0.88rem" title={heardTip}>سمع النظام: <span style="color:var(--ink);font-weight:600">{heard || "لم يُسمع"}</span></span>
      </div>
      {dialectNote && <div class="muted" style="font-size:0.84rem">{dialectNote}</div>}
      <div class="row" style="gap:8px">
        {canPlay
          ? <button class="btn p sm" onClick={onPlay}><Icon n="play" s={15} /> {playing ? "…" : "اسمع"}</button>
          : <>
              {onSpeakRef && <button type="button" class="btn sm" onClick={onSpeakRef}><Icon n="spk" s={15} /> {speakLabel}</button>}
              {noAudioHint && <span class="muted" style="font-size:0.8rem">{noAudioHint}</span>}
            </>}
        <button class={`btn sm ${verdict === true ? "a sel" : ""}`} aria-pressed={verdict === true} onClick={() => onDecide(true)}><Icon n="x" s={15} /> خطأ</button>
        <button class={`btn sm ${verdict === false ? "g sel" : ""}`} aria-pressed={verdict === false} onClick={() => onDecide(false)}><Icon n="chk" s={15} /> سليم</button>
        {extraAction}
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

function Khulasa({ line, children, primary, secondary }) {
  return (
    <div class="card khulasa" data-sec="khulasa">
      <h3 class="sec">الخلاصة</h3>
      <div class="k-line">{line}</div>
      {children}
      <div class="row">{primary}{secondary}</div>
    </div>
  );
}

export function DecisionBar({ sid, session, rereads }) {
  const savedDec = session.reread_decision ? session.reread_decision.decision : "";
  const [dec, setDec] = useState(savedDec);
  useEffect(() => { setDec(savedDec); }, [sid, savedDec]);
  useEffect(() => {
    if (rereads.some((r) => !r.seen)) api(`/api/sessions/${sid}/seen`, { method: "POST", body: {} }).then(refreshDecisions).catch(() => {});
  }, [sid]);
  const choose = async (v) => {
    try { await api(`/api/sessions/${sid}/reread-decision`, { method: "POST", body: { decision: v } }); setDec(v); ok("حُفظ القرار"); }
    catch (e) { toast(e.message, true); }
  };
  return (
    <div class="row" role="group" aria-label="القرار">
      {Object.entries(DECISION).map(([k, t]) => <button class={`btn ${dec === k ? "sel" : ""}`} key={k} data-d={k} aria-pressed={dec === k} onClick={() => choose(k)}>{t}</button>)}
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
  const [data, err, reload] = useLoad(`/api/sessions/${sid}`, [sid]);
  const [dec, setDec] = useState({});
  const [sel, setSel] = useState(0);
  const [mm, setMm] = useState(false);
  const [missed, setMissed] = useState([]);
  const [complete, setComplete] = useState(false);
  const [codes, setCodes] = useState({});
  const [savedAt, setSavedAt] = useState(0);
  const [practiceItems, setPracticeItems] = useState(null);
  const [pick, setPick] = useState(null);
  const [playing, play] = usePlayer();
  const isDemo = (authSession.get() || {}).ws === "demo";

  useEffect(() => {
    if (!data) return;
    const d = {};
    (data.session.diagnostics || []).forEach((x) => { if (x.confirmed != null) d[x.diag_index] = x.confirmed; });
    setDec(d);
    setMissed([]);
    setComplete(!!data.session.review_complete);
    const drillItems = (data.session.drill && data.session.drill.items) || null;
    setPracticeItems(drillItems && drillItems.length ? drillItems : null);
    setPick(null);
  }, [data]);

  const res = data ? data.session : null;
  const diags = res ? (res.diagnostics || []) : [];
  const cur = diags[sel];

  useEffect(() => {
    if (res && res.audio_url) preloadClip(res.audio_url);
  }, [res && res.audio_url]);

  const persist = async (nextDec = dec, nextCodes = codes, nextMissed = missed, nextComplete = complete) => {
    if (!res) return null;
    const idx = [...new Set([...Object.keys(nextDec), ...Object.keys(nextCodes)].map(Number))];
    const r = await api("/api/confirm", {
      method: "POST",
      body: {
        session_id: sid,
        student_id: res.student_id,
        decisions: idx.map((k) => ({ diag_index: k, confirmed: nextDec[k], code: nextCodes[k] })),
        missed: nextMissed,
        review_complete: nextComplete,
      },
    });
    if (r && r.practice && Array.isArray(r.practice.items)) {
      setPracticeItems(r.practice.items);
      setPick(null);
    }
    setSavedAt(Date.now());
    refreshDecisions();
    return r;
  };

  // Keyboard shortcuts for fast teacher review (Space: listen, 1: error, 2: ok).
  useEffect(() => {
    if (!cur) return undefined;
    const onKey = (e) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes((e.target || {}).tagName)) return;
      if (e.code === "Space" && res.audio_url) { e.preventDefault(); play(res.audio_url, cur.play_start, cur.play_end); }
      else if (e.key === "1") decide(true);
      else if (e.key === "2") decide(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cur, dec, codes, missed, complete]);

  if (err) return <div class="body"><ErrorBox msg={err} /></div>;
  if (!data) return <div class="body"><Skeleton rows={3} /></div>;

  const total = (res.events || []).length;
  const byEvent = {};
  diags.forEach((d) => { byEvent[d.event_index] = d; });
  const codeFor = (d) => codes[d.diag_index] || codeOf(d);
  const curCode = cur ? codeFor(cur) : "";
  const left = diags.filter((d) => dec[d.diag_index] === undefined).length;
  const wrong = diags.filter((d) => dec[d.diag_index] !== false).length + missed.filter((i) => !byEvent[i]).length;
  const confirmed = diags.filter((d) => dec[d.diag_index] === true);
  const rereads = data.rereads || [];
  const pItems = practiceItems || [];
  const chosen = pick || pItems.map((i) => i.item_id);
  const togglePick = (id) => setPick(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);

  const decide = (v) => {
    const nd = { ...dec, [cur.diag_index]: v };
    setDec(nd);
    persist(nd, codes, missed, complete).catch((e) => toast(e.message, true));
    const n = diags.findIndex((d, i) => i !== sel && nd[d.diag_index] === undefined);
    if (n >= 0) setTimeout(() => setSel(n), 240);
  };
  const toggleMissed = (evIdx) => {
    const isMissed = missed.includes(evIdx);
    const nm = isMissed ? missed.filter((x) => x !== evIdx) : [...missed, evIdx];
    setMissed(nm);
    persist(dec, codes, nm, complete).catch((e) => toast(e.message, true));
  };
  const rest = () => {
    const d = { ...dec };
    diags.forEach((x) => { if (d[x.diag_index] === undefined) d[x.diag_index] = true; });
    setDec(d);
    persist(d, codes, missed, complete).catch((e) => toast(e.message, true));
  };
  const finish = (to) => async () => {
    try { await persist(); go(to); } catch (e) { toast(e.message, true); }
  };
  const resolveChosenIds = async () => {
    if (pItems.length > 0) return chosen;
    const pr = await api(`/api/practice/${sid}`);
    const items = pr.items || [];
    setPracticeItems(items);
    return items.map((i) => i.item_id);
  };
  const deliverNow = async () => {
    try {
      await persist();
      const ids = await resolveChosenIds();
      if (!ids.length) { toast("اختر كلمة واحدة على الأقل", true); return; }
      await api(`/api/sessions/${sid}/assign`, { method: "POST", body: { item_ids: ids } });
      if (isDemo) setDemoFlow({ sid, student: res.student_id });
      const tok = await api("/api/child-token", { method: "POST", body: { student_id: res.student_id, text_id: null } });
      authSession.enterChild(isDemo ? { ...tok, direct: true } : tok);
      go("child");
    } catch (e) { toast(e.message, true); }
  };

  return (
    <div class="body review-body">
      <DemoStepsBar active={2} />
      <Head code={res.student_id} demo={data.meta.data_origin === "demo"} ts={data.meta.created_at} />
      <div class="card review-card">
        <SummaryLine type="reading" score={`${num(total - wrong)}/${num(total)}`} speed={data.summary.speed_wpm} left={left} hasItems={diags.length > 0}>
          {savedAt > 0 && <span class="muted sp" style="font-size:0.8rem">حُفظ</span>}
        </SummaryLine>
        {diags.length > 0 && <div class="progress" aria-hidden="true"><i style={`width:${((diags.length - left) / diags.length) * 100}%`} /></div>}
        <div class="rev-words">
          {(res.events || []).map((ev, i) => {
            const d = byEvent[i];
            const v = d ? dec[d.diag_index] : undefined;
            const st = d ? (v === undefined ? "flag" : v ? "done" : "no") : "";
            const isMissed = !d && missed.includes(i);
            const ps = d ? d.play_start : ev.play_start;
            const pe = d ? d.play_end : ev.play_end;
            const hasClip = !!res.audio_url && pe > ps;
            const click = () => {
              if (d) {
                setSel(diags.indexOf(d));
                if (hasClip) play(res.audio_url, ps, pe);
              } else if (mm) {
                toggleMissed(i);
                if (hasClip) play(res.audio_url, ps, pe);
              } else if (hasClip) {
                play(res.audio_url, ps, pe);
              }
            };
            return (
              <button class={`wchip ${st} ${isMissed ? "missed" : ""} ${d && diags[sel] === d ? "sel" : ""}`} key={i} onClick={click} tabIndex={d || mm || hasClip ? 0 : -1} title={hasClip ? "اضغط لسماع الكلمة" : undefined}>
                {v === true && <Icon n="x" s={13} />}
                {v === false && <Icon n="chk" s={13} />}
                {ev.word}
              </button>
            );
          })}
        </div>
        {diags.length === 0 && <div class="muted" style="padding-top:8px">لا أخطاء مقترحة في هذه القراءة</div>}
        {cur && (
          <ItemPanel inline big={cur.clean_word || cur.word} code={CODE[curCode]}
            tags={cur.dialect_alert ? <span class="tag p">نطق لهجي محتمل</span> : null}
            dialectNote={cur.dialect_alert ? cur.dialect_note_ar : ""}
            band={cur.confidence_band} heard={cur.observed_approx} heardTip={opsText(cur.phoneme_ops)}
            canPlay={!!res.audio_url} noAudioHint={!res.audio_url && data.meta.data_origin === "demo" ? "عينة بلا تسجيل صوتي للطفل" : ""}
            onPlay={() => play(res.audio_url, cur.play_start, cur.play_end)}
            onSpeakRef={!res.audio_url ? () => speakWord(cur.clean_word || cur.word, { rate: 0.84 }) : null}
            speakLabel="نطق الكلمة"
            playing={playing}
            verdict={dec[cur.diag_index]} onDecide={decide}
            extraAction={left > 0 ? <button class="btn sm sp" onClick={rest}>اعتماد البقية كأخطاء</button> : null}
            more={<div style="display:flex;flex-direction:column;gap:8px">
              <CodePicker value={curCode} onPick={(c) => { const nc = { ...codes, [cur.diag_index]: c }; setCodes(nc); persist(dec, nc, missed, complete).catch((e) => toast(e.message, true)); }} />
              <div class="row">
                <button class={`btn sm ${mm ? "sel" : ""}`} aria-pressed={mm} onClick={() => setMm(!mm)} title="اضغط الكلمة التي أخطأ فيها الطفل ولم يرصدها النظام">فاتك خطأ</button>
                {!isDemo && <label class="chk" title="عند التأشير تُعدّ الكلمات غير المعلَّمة سليمة، فتدخل الجلسة في حساب الاستدعاء والإنذار الكاذب"><input type="checkbox" checked={complete} onChange={(e) => setComplete(e.target.checked)} /><span>راجعت كل الكلمات</span></label>}
              </div>
            </div>} />
        )}
      </div>
      {left === 0 && (
        <Khulasa line={meaningOf(confirmed, codeFor)}
          primary={confirmed.length > 0
            ? <Btn class="g" disabled={pItems.length > 0 && chosen.length === 0} onClick={deliverNow}><Icon n="lock" s={18} /> ابدأ التدريب</Btn>
            : <Btn class="g" onClick={finish(`student/${res.student_id}`)}>ملف الطالب</Btn>}
          secondary={confirmed.length > 0
            ? <Btn onClick={finish(`student/${res.student_id}`)}>ملف الطالب</Btn>
            : null}>
          {confirmed.length > 0 && pItems.length > 0 && (
            <div class="row" style="gap:12px" data-sec="practice-pick" role="group" aria-label="كلمات التدريب">
              {pItems.map((it) => {
                const badge = (ACTIVITY_META[activityKindForItem(it)] || {}).badge || "";
                return (
                  <label class="chk" key={it.item_id}>
                    <input type="checkbox" checked={chosen.includes(it.item_id)} onChange={() => togglePick(it.item_id)} />
                    <b style="font-size:1.08rem">{it.target_display || it.target}</b>
                    <span class="tag m">{CODE[codeOf(it)]}</span>
                    {badge && <span class="tag p">{badge}</span>}
                  </label>
                );
              })}
            </div>
          )}
        </Khulasa>
      )}
      {rereads.length > 0 && (
        <div class="card row" data-sec="reread-link">
          <b>نتيجة إعادة القراءة جاهزة</b>
          <a class="btn p sm sp" href={`#/report/${sid}`}>التقرير</a>
        </div>
      )}
    </div>
  );
}

/* ---------- letters result ---------- */
export function Letters({ sid }) {
  const [data, err] = useLoad(`/api/probes/letters/${sid}`, [sid]);
  const [res, setRes] = useState(null);
  const [sel, setSel] = useState(null);
  const [plan, setPlan] = useState(undefined);
  const [playing, play] = usePlayer();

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
    if (data.session.audio_url) preloadClip(data.session.audio_url);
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
      if (advance) { const n = pendingAfter(r.session.items, index); if (n != null && n !== index) setTimeout(() => setSel(n), 240); }
    } catch (e) { toast(e.message, true); }
  };
  const redo = async () => {
    try { await api("/api/probes/letters/assign", { method: "POST", body: { student_id: res.student_id } }); ok("أُسندت الحروف"); }
    catch (e) { toast(e.message, true); }
  };
  const deliverLetterDrill = async () => {
    try {
      await api(`/api/probes/letters/${sid}/assign-drill`, { method: "POST", body: {} });
      authSession.enterChild(await api("/api/child-token", { method: "POST", body: { student_id: res.student_id, text_id: null } }));
      go("child");
    } catch (e) { toast(e.message, true); }
  };
  const nSets = (sm.error_sets || []).map((x) => x.label);
  const line = sm.correct === sm.read ? "لا أخطاء في الحروف المقروءة" : `أخطاء في الحروف المتشابهة بالنقاط: ${nSets.join(" · ")}`;
  const stuLink = `student/${res.student_id}`;
  const hasLetterDrill = !!(res.letter_drill && (res.letter_drill.items || []).length > 0);

  return (
    <div class="body">
      <Head code={res.student_id} demo={demo} ts={data.meta.created_at} />
      {res.stage === "assigned" && <div class="card muted">بانتظار الطفل</div>}
      {res.stage === "recorded" && (
        <>
          <SummaryLine type="letters" score={`${num(sm.correct)}/${num(sm.read != null ? sm.read : sm.total)}`} left={sm.pending} incomplete={sm.incomplete} sets={sm.error_sets}>
            {sm.incomplete && <Btn class="sm sp" onClick={redo}><Icon n="next" s={16} /> إعادة</Btn>}
          </SummaryLine>
          <div class="cols w">
            <div class="pane">
              <div class="card">
                <div class="lgrid" role="group" aria-label="الحروف">
                  {items.map((x) => {
                    const unread = letterUnread(x);
                    const hasClip = !unread && !!res.audio_url && x.play_end > x.play_start;
                    return (
                      <button class={`lcell ${x.band === "low" ? "low" : ""} ${sel === x.index ? "sel" : ""}`} data-s={unread ? "unread" : letterErr(x) ? "err" : "ok"} key={x.index}
                        onClick={() => { setSel(x.index); if (hasClip) play(res.audio_url, x.play_start, x.play_end); }}
                        title={unread ? "لم يُقرأ" : hasClip ? "اضغط لسماع الحرف" : undefined}
                        aria-label={`${x.vocalized} ${unread ? "لم يُقرأ" : letterErr(x) ? "خطأ" : "سليم"}`} aria-pressed={sel === x.index}>{x.vocalized}</button>
                    );
                  })}
                </div>
              </div>
            </div>
            <div class="pane">
              {it && letterUnread(it) && (
                <div class="card row"><b class="item-big">{it.vocalized}</b><span class="tag m">لم يُقرأ</span></div>
              )}
              {it && !letterUnread(it) && (
                <ItemPanel big={it.vocalized} code={letterErr(it) ? CODE[letterCode(it)] : null} band={it.band}
                  heard={it.heard} canPlay={!!res.audio_url && it.play_end > it.play_start}
                  noAudioHint={!res.audio_url && demo ? "عينة بلا تسجيل صوتي للطفل" : ""}
                  onPlay={() => play(res.audio_url, it.play_start, it.play_end)}
                  onSpeakRef={!res.audio_url ? () => speakWord(it.vocalized || it.letter, { rate: 0.8 }) : null}
                  speakLabel="نطق الحرف"
                  playing={playing}
                  verdict={it.teacher && it.teacher.error != null ? it.teacher.error : undefined}
                  onDecide={(v) => decide(it.index, { error: v }, true)}
                  more={<CodePicker value={letterErr(it) ? letterCode(it) : ""} onPick={(c) => decide(it.index, letterErr(it) ? { code: c } : { code: c, error: true })} />} />
              )}
            </div>
          </div>
          {done && (
            <Khulasa line={line}
              primary={sm.correct !== sm.read && hasLetterDrill
                ? <Btn class="g" onClick={deliverLetterDrill}><Icon n="lock" s={18} /> سلّم تدريب الحروف الآن</Btn>
                : plan && plan.assign_sid && sm.correct !== sm.read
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
  const [data, err] = useLoad("/api/sessions");
  const rows = data ? data.sessions.filter((x) => x.stage !== "analyzed") : [];
  return (
    <div class="body">
      <h2>التقارير</h2>
      <ErrorBox msg={err} />
      {!data && !err && <Skeleton rows={3} />}
      {data && rows.length === 0 && <div class="empty"><Art n="empty-data" w={180} /><b>لا توجد بيانات بعد</b></div>}
      {rows.length > 0 && (
        <div style="display:flex;flex-direction:column;gap:10px">
          {rows.map((x) => (
            <a class="card row" style="text-decoration:none;color:inherit" href={`#/report/${x.id}`} key={x.id}>
              <Who code={x.student_id} name={x.name} /><span class="muted">{fmtDate(x.created_at)}</span>
              {x.accuracy != null && <span class="tag m">{num(x.accuracy)}٪</span>}
              {x.data_origin === "demo" && <span class="tag p">بالغ / تجريبي</span>}
              <span class="sp"><Icon n="next" s={18} /></span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
