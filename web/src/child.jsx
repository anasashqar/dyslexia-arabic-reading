import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { api } from "./api.js";
import { Art, Btn, Icon, num, speak, toast } from "./ui.jsx";
import { Analysing, LevelMeter, useRecorder } from "./rec.jsx";

// Child mode: purple doodle header + calm solid paper board inside. No timer, no red errors, no teacher nav.
const SAFE = ["اليوم", "هنا", "جميل"];
const DIAC_MODES = [["full", "كامل"], ["adaptive", "تكيّفي"], ["none", "بدون تشكيل"]];
const MARK_LEGEND = [
  ["fatha", "فتحة"],
  ["damma", "ضمة"],
  ["kasra", "كسرة"],
  ["sukun", "سكون"],
  ["shadda", "شدة"],
];

// Split Arabic reading text into short readable lines for the real line-focus ruler.
function splitLines(text) {
  const raw = (text || "").trim();
  if (!raw) return [];
  const clauses = raw.split(/(?<=[.،؟!])\s+/).filter(Boolean);
  const out = [];
  clauses.forEach((c) => {
    const ws = c.split(/\s+/).filter(Boolean);
    if (ws.length <= 7) { out.push(ws.join(" ")); return; }
    for (let i = 0; i < ws.length; i += 6) out.push(ws.slice(i, i + 6).join(" "));
  });
  return out;
}

// Split adaptive reading token objects into calm lines (preserving global index for click-to-peek).
function splitTokenLines(tokens) {
  if (!tokens || !tokens.length) return [];
  const out = [];
  let cur = [];
  tokens.forEach((tok, idx) => {
    cur.push({ tok, idx });
    const endPunct = /[.،؟!]$/.test(tok.raw || "");
    if ((endPunct && cur.length >= 3) || cur.length >= 6) {
      out.push(cur);
      cur = [];
    }
  });
  if (cur.length) out.push(cur);
  return out;
}

function RenderToken({ tok, idx, diacMode, colorMarks, peeking, onPeek }) {
  const isFaded = diacMode === "adaptive" && tok.level === "faded";
  const showFull = diacMode === "full" || (isFaded && peeking);
  const showNone = diacMode === "none";
  const text = showNone ? tok.raw : showFull ? tok.full : tok.adapted;
  const segs = showNone ? null : showFull ? tok.segments_full : tok.segments_adapted;

  const content = colorMarks && segs && segs.length
    ? segs.map((sg, k) => (
      <span key={k} class={sg.mark_kind && sg.mark_kind !== "none" ? `mk mk-${sg.mark_kind}` : undefined}>
        {sg.base}{sg.marks}
      </span>
    ))
    : text;

  if (isFaded) {
    return (
      <span
        class={`rtok faded-w ${peeking ? "peek" : ""}`}
        title="اضغط لإظهار التشكيل"
        onClick={(e) => { e.stopPropagation(); onPeek(idx); }}
      >
        {content}
      </span>
    );
  }
  return <span class="rtok">{content}</span>;
}

// Teacher exit: visible in every child screen, needs a 1.2s hold so a child does not leave by accident.
function LockButton({ onExit, big = false }) {
  const t = useRef(null);
  const [hold, setHold] = useState(false);
  const down = () => { setHold(true); t.current = setTimeout(() => { setHold(false); onExit(); }, 1200); };
  const up = (tap) => { if (hold && tap) toast("اضغط مطولاً"); setHold(false); clearTimeout(t.current); };
  return (
    <button class={`btn hold ${big ? "g lg" : "sm"} ${hold ? "on" : ""}`} aria-label="المعلم (اضغط مطولاً)" title="اضغط مطولاً"
      onPointerDown={down} onPointerUp={() => up(true)} onPointerLeave={() => up(false)}>
      <Icon n="lock" s={big ? 22 : 16} /> المعلم
    </button>
  );
}

// Unified recording control: one active button at a time (no disabled dimmed mic button while recording).
function Recorder({ text, extra = {}, onDone, label = "انتهيت", url = "/api/analyze-live" }) {
  const r = useRecorder(async (blob, ext) => {
    const form = new FormData();
    form.append("audio", blob, `rec.${ext}`);
    if (text) form.append("reference_text", text);
    Object.entries(extra).forEach(([k, v]) => form.append(k, v));
    onDone(await api(url, { method: "POST", form }));
  }, { keepBusy: true });
  const rec = r.phase === "rec";

  if (r.phase === "busy") return <div class="rec-zone"><Analysing /></div>;
  return (
    <div class="rec-zone">
      <LevelMeter stream={r.stream} />
      {rec ? (
        <button class="btn lg rec-live" onClick={r.stop}><Icon n="chk" s={22} /> {label}</button>
      ) : (
        <button class="btn p lg" onClick={r.start} aria-label="سجّل"><Icon n="mic" s={26} /> سجّل</button>
      )}
    </div>
  );
}

function ChildChrome({ name, lock, steps, children }) {
  return (
    <div class="child-shell">
      <header class="child-bar">
        {lock}
        {name && <b style="font-family:var(--display);font-size:1.15rem">{name}</b>}
        {steps && <span class="child-steps sp">{steps}</span>}
      </header>
      <div class="child-curve" />
      <main class="child-main">{children}</main>
    </div>
  );
}

function LetterGrid({ st, onDone, lock, again }) {
  return (
    <ChildChrome name={st.name} lock={lock}>
      <div class="calm-board">
        {again && <h2 class="center" id="lagain">كل الحروف</h2>}
        <div class="lgrid child" role="group" aria-label="الحروف" style={`width:100%;grid-template-columns:repeat(${st.cols || 5},minmax(0,1fr))`}>
          {st.items.map((x) => <div class="lcell" key={x.index}>{x.vocalized}</div>)}
        </div>
        <Recorder url={`/api/probes/letters/${st.session_id}/audio`} onDone={onDone} />
      </div>
    </ChildChrome>
  );
}

function pickOptions(it, rng) {
  const mode = it.practice_mode;
  const vc = it.vowel_contrast;
  let kind = "word", opts = [], answer = it.target, stem = null, prompt = "";
  if ((mode === "letter_contrast" || mode === "letter_vowel") && (it.letter_options || []).length >= 2) {
    kind = "letter_probe";
    opts = [...it.letter_options];
    answer = it.target_letter || it.target_display || it.target;
    prompt = it.prompt_ar || "اختر الحرف الصحيح";
  } else if (mode === "vowel_contrast" && vc && (vc.options || []).length >= 2) {
    kind = "vowel"; opts = [...vc.options]; answer = vc.target_option; stem = [vc.prefix_display, vc.suffix_display];
  } else if ((mode === "letter_cloze" || mode === "position_match") && (it.letter_options || []).length >= 2) {
    kind = "letter"; opts = [...it.letter_options]; answer = it.target_letter; stem = [it.prefix_display, it.suffix_display];
  } else {
    opts = [...(it.real_context_options || [])];
    if (!opts.includes(it.target)) opts.push(it.target);
    for (const w of SAFE) { if (opts.length >= 3) break; if (!opts.includes(w)) opts.push(w); }
  }
  if (!opts.includes(answer)) opts.push(answer);
  return { kind, opts: opts.sort(() => rng() - 0.5), answer, stem, prompt };
}

function TransferCheck({ s, name, sid, words, isLetterDrill, lock, onDone }) {
  const [marks, setMarks] = useState({});
  const allMarked = words.length > 0 && words.every((w) => marks[w.word_id] !== undefined);
  const submit = async () => {
    try {
      await api("/api/transfer/submit", {
        method: "POST",
        body: {
          student_id: s.student,
          session_id: sid,
          results: words.map((w) => ({
            word_id: w.word_id,
            target: w.target,
            display: w.display,
            correct: !!marks[w.word_id],
            skill_id: w.skill_id,
          })),
        },
      });
      onDone();
    } catch (e) { toast(e.message, true); }
  };

  return (
    <ChildChrome name={name} lock={lock} steps={isLetterDrill ? "كلمات جديدة" : "التدريب ← كلمات جديدة ← القراءة"}>
      <div class="calm-board" data-sec="transfer-check">
        <h2 class="center">تحدي 3 كلمات جديدة</h2>
        <div class="muted" style="font-size:0.9rem;text-align:center">يقرأ الطفل الكلمات الجديدة، ويؤشّر المعلم بنقرة واحدة</div>
        <div class="transfer-grid">
          {words.map((w) => {
            const v = marks[w.word_id];
            return (
              <div class={`transfer-card ${v === true ? "ok" : v === false ? "err" : ""}`} key={w.word_id} data-word={w.target}>
                <div class="row" style="justify-content:center;gap:8px">
                  <b class="transfer-word">{w.display}</b>
                  <button type="button" class="btn sm ico" onClick={() => speak(w.display)} aria-label={`اسمع ${w.display}`} title="اسمع">
                    <Icon n="spk" s={16} />
                  </button>
                </div>
                <div class="row" style="justify-content:center;gap:8px">
                  <button type="button" class={`btn sm ${v === true ? "g sel" : ""}`} aria-pressed={v === true} onClick={() => setMarks({ ...marks, [w.word_id]: true })}>
                    <Icon n="chk" s={15} /> قرأها صح
                  </button>
                  <button type="button" class={`btn sm ${v === false ? "a sel" : ""}`} aria-pressed={v === false} onClick={() => setMarks({ ...marks, [w.word_id]: false })}>
                    <Icon n="x" s={15} /> تعثّر
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        <Btn class="g lg" disabled={!allMarked} onClick={submit}>متابعة</Btn>
      </div>
    </ChildChrome>
  );
}

function Drill({ s, name, sid, lock, onFinish }) {
  const [pr, setPr] = useState(null);
  const [prErr, setPrErr] = useState("");
  const [retryN, setRetryN] = useState(0);
  const [i, setI] = useState(0);
  const [wrong, setWrong] = useState([]);
  const [okAns, setOkAns] = useState(false);
  const trials = useRef([]);
  const t0 = useRef(Date.now());

  useEffect(() => {
    let live = true;
    setPrErr("");
    api(`/api/practice/${sid}?student_id=${s.student}`)
      .then((d) => live && setPr(d))
      .catch((e) => { if (live) setPrErr(e.message || "تعذّر تحميل التدريب"); });
    return () => { live = false; };
  }, [sid, retryN]);
  const items = pr ? pr.items || [] : [];
  const it = items[i];
  const cfg = useMemo(() => (it ? pickOptions(it, Math.random) : null), [it]);
  useEffect(() => { if (it) { setWrong([]); setOkAns(false); t0.current = Date.now(); speak(it.target_display || it.target); } }, [i, pr]);

  if (prErr) {
    return (
      <ChildChrome name={name} lock={lock}>
        <div class="calm-board" style="padding:32px 24px">
          <h2>تعذّر تحميل التدريب</h2>
          <div class="muted">{prErr}</div>
          <button class="btn p lg" onClick={() => setRetryN((n) => n + 1)}>إعادة المحاولة</button>
        </div>
      </ChildChrome>
    );
  }
  if (!pr) return <ChildChrome name={name} lock={lock}><div class="calm-board muted">…</div></ChildChrome>;
  if (items.length === 0) {
    return (
      <ChildChrome name={name} lock={lock}>
        <div class="calm-board">
          <Art n="mascot-reading" w={160} />
          <h2>لا كلمات تحتاج تدريباً</h2>
          <button class="btn g lg" onClick={() => onFinish(pr, [])}>التالي</button>
        </div>
      </ChildChrome>
    );
  }

  const pick = (o) => {
    if (okAns || wrong.includes(o)) return;
    const first = wrong.length === 0;
    if (o === cfg.answer) {
      setOkAns(true);
      if (!trials.current.some((t) => t.item_id === it.item_id)) trials.current.push({ target: it.target, chosen: o, correct: first, rt_ms: Math.max(1, Date.now() - t0.current), item_id: it.item_id, skill_id: it.confusion });
    } else {
      const w = [...wrong, o];
      setWrong(w);
      if (first) trials.current.push({ target: it.target, chosen: o, correct: false, rt_ms: Math.max(1, Date.now() - t0.current), item_id: it.item_id, skill_id: it.confusion });
      speak(it.target_display || it.target);
      if (w.length >= 3) setOkAns(true);
    }
  };
  const next = () => (i + 1 >= items.length ? onFinish(pr, trials.current) : setI(i + 1));
  const sentence = (it.sentence || "").split(" ");
  const gap = it.sentence_word_index;

  return (
    <ChildChrome name={name} lock={lock} steps={pr.kind === "letter_drill" ? "تدريب الحروف ← كلمات جديدة" : "التدريب ← كلمات جديدة ← القراءة"}>
      <div class="calm-board">
        <div class="dots" aria-hidden="true">{items.map((_, k) => <i class={k <= i ? "on" : ""} />)}</div>
        {wrong.length > 0 && !okAns && <Art n="mascot-help" w={92} />}
        <button class="btn" style="border-radius:999px" onClick={() => speak(it.target_display || it.target)} aria-label="اسمع">
          <Icon n="spk" s={24} /> اسمع
        </button>

        {cfg.kind === "letter_probe" ? (
          <div class={`drill-word ${okAns ? "solved" : ""}`}>
            {okAns ? (it.target_display || it.target) : <span class="muted" style="font-size:1.35rem">{cfg.prompt}</span>}
          </div>
        ) : cfg.stem ? (
          <div class={`drill-word ${okAns ? "solved" : ""}`}>
            {okAns ? (it.target_display || it.target) : <>{cfg.stem[0]}<span class="gap-pill">؟</span>{cfg.stem[1]}</>}
          </div>
        ) : (
          <div class={`drill-word sent ${okAns ? "solved" : ""}`}>
            {sentence.map((w, k) => (k === gap
              ? (okAns ? <b key={k}>{w} </b> : <span key={k} class="gap-pill">؟</span>)
              : <span key={k}>{w} </span>))}
          </div>
        )}

        <div class="row" style="justify-content:center;gap:14px">
          {cfg.opts.map((o) => (
            <button key={o} class={`opt ${cfg.kind === "word" ? "word-opt" : ""} ${okAns && o === cfg.answer ? "right" : ""} ${wrong.includes(o) ? "soft" : ""}`}
              disabled={okAns || wrong.includes(o)} onClick={() => pick(o)}>{o}</button>
          ))}
        </div>

        <div style={`min-height:26px;font-weight:700;color:${okAns ? "var(--green-ink)" : "var(--amber)"}`}>
          {okAns ? "أحسنت" : wrong.length ? "مرة ثانية" : ""}
        </div>

        {okAns && cfg.kind === "letter_probe" && (it.unseen_words || []).length > 0 && (
          <div class="row" style="justify-content:center;gap:10px">
            <span class="muted">أمثلة:</span>
            {it.unseen_words.map((w) => (
              <button type="button" key={w} class="btn sm" onClick={() => speak(w)}>{w}</button>
            ))}
          </div>
        )}
        {okAns && it.sentence && cfg.stem && (
          <div class="card paper-bg" style="padding:10px 16px">{it.sentence}</div>
        )}
        {okAns && <button class="btn g lg" onClick={next}>التالي</button>}
      </div>
    </ChildChrome>
  );
}

export default function Child({ s, onExit }) {
  const [st, setSt] = useState(null);
  const [stErr, setStErr] = useState("");
  const [retryN, setRetryN] = useState(0);
  const [screen, setScreen] = useState("welcome");
  const [lf, setLf] = useState(true);
  const [curLine, setCurLine] = useState(0);
  const [colorMarks, setColorMarks] = useState(false);
  const [diacMode, setDiacMode] = useState("adaptive");
  const [peeking, setPeeking] = useState({});
  const [transferWords, setTransferWords] = useState([]);
  const [isLetterDrill, setIsLetterDrill] = useState(false);
  const [base, setBase] = useState(null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let live = true;
    setStErr("");
    api("/api/child/state")
      .then((d) => live && setSt(d))
      .catch((e) => { if (live) setStErr(e.message || "تعذّر تحميل الجلسة"); });
    return () => { live = false; };
  }, [retryN]);
  useEffect(() => { setCurLine(0); setPeeking({}); }, [screen]);

  const lock = <LockButton onExit={() => onExit()} />;

  if (stErr) {
    return (
      <ChildChrome name="" lock={lock}>
        <div class="calm-board" style="padding:32px 24px">
          <h2>تعذّر تحميل الجلسة</h2>
          <div class="muted">{stErr}</div>
          <div class="row" style="justify-content:center">
            <button class="btn p lg" onClick={() => setRetryN((n) => n + 1)}>إعادة المحاولة</button>
          </div>
        </div>
      </ChildChrome>
    );
  }
  if (!st) return <ChildChrome name="" lock={lock}><div class="calm-board muted">…</div></ChildChrome>;

  const text = st.mode === "read" ? (st.text ? st.text.body : "") : st.reference_text;
  const start = () => { if (st.mode === "letters" && st.retry) setTries(1); goScreen(); };
  const goScreen = () => {
    if (st.mode === "letter_drill") { setIsLetterDrill(true); setScreen("drill"); return; }
    setIsLetterDrill(false);
    setScreen(st.mode === "read" ? "read" : st.mode === "practice" ? "drill" : st.mode === "letters" ? "letters" : "reread");
  };

  if (screen === "welcome") {
    const empty = st.mode === "read" && !st.text;
    const stepsText = st.mode === "practice" ? "التدريب ← كلمات جديدة ← القراءة" : st.mode === "letter_drill" ? "تدريب الحروف" : "";
    return (
      <ChildChrome name={st.name} lock={lock} steps={stepsText}>
        <div class="calm-board" style="padding:32px 24px">
          <Art n="mascot-hello" w={180} />
          <h2 style="font-size:2.3rem">{st.name ? `مرحباً ${st.name}` : "مرحباً"}</h2>
          {empty ? <div class="muted">سلّم الجهاز للمعلم</div> : <button class="btn p lg" onClick={start}>ابدأ</button>}
        </div>
      </ChildChrome>
    );
  }

  if (screen === "read" || screen === "reread") {
    const re = screen === "reread";
    const tokens = st.reading_tokens || [];
    const tokenLines = tokens.length ? splitTokenLines(tokens) : null;
    const plainLines = tokenLines ? null : splitLines(text);
    const lineCount = tokenLines ? tokenLines.length : plainLines.length;
    const togglePeek = (idx) => setPeeking((p) => ({ ...p, [idx]: !p[idx] }));
    return (
      <ChildChrome name={st.name} lock={lock} steps={re ? "الخطوة الأخيرة" : ""}>
        <div class="calm-board">
          <div class="row read-tools" style="width:100%">
            <button class={`btn sm ${lf ? "sel" : ""}`} onClick={() => setLf(!lf)} aria-pressed={lf} aria-label="تركيز السطر" title="تركيز السطر">
              <Icon n="lines" s={15} /> تركيز السطر
            </button>
            <button class={`btn sm ${colorMarks ? "sel" : ""}`} onClick={() => setColorMarks(!colorMarks)} aria-pressed={colorMarks} data-act="color-marks">
              تلوين الحركات
            </button>
            <div class="diac-seg" role="group" aria-label="تشكيل ذكي" title="تشكيل ذكي">
              {DIAC_MODES.map(([k, lbl]) => (
                <button key={k} type="button" class={`dseg ${diacMode === k ? "on" : ""}`} aria-pressed={diacMode === k} onClick={() => setDiacMode(k)}>
                  {lbl}
                </button>
              ))}
            </div>
            {diacMode === "adaptive" && (st.fading_pct || 0) > 0 && (
              <span class="tag m" title="نسبة الكلمات التي تدرّج فيها التشكيل تلقائياً">تدرّج {num(st.fading_pct)}٪</span>
            )}
            {lf && lineCount > 1 && (
              <button class="btn sm sp" onClick={() => setCurLine((curLine + 1) % lineCount)}>السطر التالي</button>
            )}
          </div>
          {colorMarks && (
            <div class="row mark-legend" aria-label="دليل ألوان الحركات">
              {MARK_LEGEND.map(([k, lbl]) => (
                <span key={k} class={`mk-dot mk-${k}`}>● {lbl}</span>
              ))}
            </div>
          )}
          {re && <h2 class="center">اقرأ الجملة مرة ثانية</h2>}
          <div class={`read-box ${lf ? "lf" : ""}`}>
            {tokenLines ? tokenLines.map((ln, idx) => (
              <div key={idx} class={`rline ${curLine === idx ? "cur" : ""}`} onClick={() => setCurLine(idx)}>
                {ln.map(({ tok, idx: gIdx }, wIdx) => (
                  <>
                    {wIdx > 0 && " "}
                    <RenderToken key={gIdx} tok={tok} idx={gIdx} diacMode={diacMode} colorMarks={colorMarks} peeking={!!peeking[gIdx]} onPeek={togglePeek} />
                  </>
                ))}
              </div>
            )) : plainLines.map((ln, idx) => (
              <div key={idx} class={`rline ${curLine === idx ? "cur" : ""}`} onClick={() => setCurLine(idx)}>{ln}</div>
            ))}
          </div>
          <Recorder text={text} extra={re ? { student_id: s.student, is_reread: "1", base_session_id: st.session_id } : { student_id: s.student }}
            onDone={(r) => { if (!re) setBase(r.session_id); setScreen(re ? "done" : "thanks"); }} />
        </div>
      </ChildChrome>
    );
  }

  if (screen === "letters") {
    return <LetterGrid key={tries} st={st} again={tries > 0} lock={lock}
      onDone={(r) => (r && r.retry ? setTries((t) => t + 1) : setScreen("lthanks"))} />;
  }

  if (screen === "drill") {
    return (
      <Drill s={s} name={st.name} sid={st.session_id} lock={lock} onFinish={async (pr, trials) => {
        try {
          if (trials.length) await api("/api/drill/submit", { method: "POST", body: { student_id: s.student, session_id: st.session_id, skill_id: pr.skill_id, trials } });
          const letterMode = isLetterDrill || pr.kind === "letter_drill";
          const tws = pr.transfer_words || [];
          if (tws.length > 0) {
            setIsLetterDrill(letterMode);
            setTransferWords(tws);
            setScreen("transfer");
          } else if (letterMode) {
            setScreen("ldone");
          } else {
            const fresh = await api("/api/child/state").catch(() => null);
            setSt(fresh && fresh.mode === "reread" ? fresh : { ...st, mode: "reread" });
            setScreen("reread");
          }
        } catch (e) { toast(e.message, true); }
      }} />
    );
  }

  if (screen === "transfer") {
    return (
      <TransferCheck s={s} name={st.name} sid={st.session_id} words={transferWords} isLetterDrill={isLetterDrill} lock={lock} onDone={async () => {
        if (isLetterDrill) {
          setScreen("ldone");
        } else {
          const fresh = await api("/api/child/state").catch(() => null);
          setSt(fresh && fresh.mode === "reread" ? fresh : { ...st, mode: "reread" });
          setScreen("reread");
        }
      }} />
    );
  }

  if (screen === "lthanks" || screen === "ldone") {
    return (
      <ChildChrome name={st.name} lock={null}>
        <div class="calm-board" style="padding:32px 24px">
          <Art n="mascot-cheer" w={180} />
          <h2 style="font-size:2.2rem">أحسنت</h2>
          <LockButton big onExit={() => onExit(`letters/${st.session_id}`)} />
        </div>
      </ChildChrome>
    );
  }

  if (screen === "thanks") {
    return (
      <ChildChrome name={st.name} lock={null}>
        <div class="calm-board" style="padding:32px 24px">
          <Art n="mascot-reading" w={180} />
          <h2 style="font-size:2rem">شكراً</h2>
          <LockButton big onExit={() => onExit(base ? `review/${base}` : null)} />
        </div>
      </ChildChrome>
    );
  }

  return (
    <ChildChrome name={st.name} lock={null}>
      <div class="calm-board" style="padding:28px 24px">
        <Art n="mascot-cheer" w={175} />
        <h2 style="font-size:2rem">أحسنت</h2>
        <Art n="plant-stages" w={240} />
        <LockButton big onExit={() => onExit(`report/${st.session_id}`)} />
      </div>
    </ChildChrome>
  );
}
