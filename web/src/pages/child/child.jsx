import { useEffect, useRef, useState } from "preact/hooks";
import { api, session } from "../../lib/api.js";
import { setDemoFlow } from "../../lib/demo_flow.jsx";
import { Btn, Icon, num, toast } from "../../components/ui.jsx";
import { Analysing, LevelMeter, useRecorder } from "../../components/rec.jsx";
import { NabrahBridgeGame } from "../../game/NabrahBridgeGame.jsx";
import { gameUrl } from "../../game/assets.js";
import { playSfx, speakSequence, speakWord, stopVoice } from "../../game/sfx.js";

// Child mode: purple doodle header + calm solid paper board inside. No timer, no red errors, no teacher nav.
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

// Teacher exit: visible in every child screen; 1.2s hold in real classrooms, instant tap in demo mode.
function LockButton({ onExit, big = false, instant = false }) {
  const t = useRef(null);
  const doneRef = useRef(false);
  const [hold, setHold] = useState(false);
  const finish = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    clearTimeout(t.current);
    setHold(false);
    onExit();
  };
  const down = () => {
    if (doneRef.current) return;
    setHold(true);
    t.current = setTimeout(finish, 1200);
  };
  const up = (tap) => {
    clearTimeout(t.current);
    if (instant && tap && hold) { finish(); return; }
    if (hold && tap) toast("اضغط مطولاً");
    setHold(false);
  };
  return (
    <button type="button" class={`btn hold ${big ? "g lg" : "sm"} ${hold ? "on" : ""}`}
      aria-label={instant ? "المعلم" : "المعلم (اضغط مطولاً)"} title={instant ? "المعلم" : "اضغط مطولاً"}
      onPointerDown={down} onPointerUp={() => up(true)} onPointerLeave={() => up(false)}
      onKeyDown={(e) => { if (instant && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); finish(); } }}>
      <Icon n="lock" s={big ? 22 : 16} /> المعلم
    </button>
  );
}

// Normalize Arabic text for gentle live line-following (display scroll only, never used for scoring).
function normArTrack(s) {
  return String(s || "")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[^\u0621-\u064A\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function arWordClose(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 3 && b.length >= 3 && (a.startsWith(b.slice(0, 3)) || b.startsWith(a.slice(0, 3)))) return true;
  if (a.length >= 4 && b.length >= 4 && (a.includes(b.slice(1, 4)) || b.includes(a.slice(1, 4)))) return true;
  return false;
}

// Band-limited (300–3400Hz) human voice energy helper on an existing Web Audio AnalyserNode.
// Ignores 50/60Hz electrical hum, laptop fan rumble (<250Hz) and high-frequency hiss (>3.5kHz).
function speechBandEnergy(an, freqBuf, sampleRate) {
  an.getByteFrequencyData(freqBuf);
  const binHz = (sampleRate || 48000) / an.fftSize;
  const i0 = Math.max(1, Math.floor(280 / binHz));
  const i1 = Math.min(freqBuf.length - 1, Math.ceil(3400 / binHz));
  let sum = 0;
  for (let i = i0; i <= i1; i++) sum += freqBuf[i];
  return (sum / Math.max(1, i1 - i0 + 1)) / 255;
}

// Zero-download live Web Audio voice-activity + adaptive-pace + word-burst line synchronizer.
// Calibrates ambient noise floor automatically, tracks vocal peaks and reader's live speaking rate,
// advances on natural clause pauses (~260ms) or continuous spillover, and supports Space/ArrowDown.
function useLineVoiceTracker({ active, stream, lineTexts, curLine, onAdvance }) {
  const curRef = useRef(curLine);
  curRef.current = curLine;

  useEffect(() => {
    if (!active || !lineTexts || lineTexts.length < 2) return undefined;
    const onKey = (e) => {
      if (e.code === "Space" || e.key === "ArrowDown") {
        const idx = curRef.current;
        if (idx < lineTexts.length - 1) {
          e.preventDefault();
          const next = idx + 1;
          curRef.current = next;
          onAdvance(next);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, lineTexts.length]);

  useEffect(() => {
    if (!active || !stream || !lineTexts || lineTexts.length < 2) return undefined;
    if (typeof window === "undefined") return undefined;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return undefined;

    const lineCounts = lineTexts.map((t) => Math.max(2, String(t || "").trim().split(/\s+/).filter(Boolean).length));
    let ctx = null;
    let src = null;
    let timer = null;
    let voicedMs = 0;
    let silenceMs = 0;
    let dipMs = 0;
    let bursts = 0;
    let inBurst = false;
    let heardVoice = false;
    let noiseFloor = 0.015;
    let frames = 0;
    let msPerWord = 280; // adapts live to adult or child reading speed
    let lastLine = curRef.current;

    const resetLine = (idx) => {
      lastLine = idx;
      voicedMs = 0;
      silenceMs = 0;
      dipMs = 0;
      bursts = 0;
      inBurst = false;
      heardVoice = false;
    };

    try {
      ctx = new AC();
      if (ctx.resume) ctx.resume().catch(() => {});
      src = ctx.createMediaStreamSource(stream);
      const an = ctx.createAnalyser();
      an.fftSize = 1024;
      an.smoothingTimeConstant = 0.35;
      src.connect(an);
      const freqBuf = new Uint8Array(an.frequencyBinCount);
      const STEP_MS = 50;

      timer = setInterval(() => {
        const idx = curRef.current;
        if (idx !== lastLine) resetLine(idx);
        if (idx >= lineCounts.length - 1) return;

        frames += 1;
        const energy = speechBandEnergy(an, freqBuf, ctx.sampleRate);
        if (frames <= 4) {
          noiseFloor = frames === 1 ? energy : noiseFloor * 0.6 + energy * 0.4;
        } else if (energy < noiseFloor * 1.6 + 0.01) {
          noiseFloor = noiseFloor * 0.92 + energy * 0.08;
        }

        const speechThr = Math.max(0.025, noiseFloor * 2.1 + 0.018);
        const isVoiced = energy > speechThr;

        if (isVoiced) {
          heardVoice = true;
          voicedMs += STEP_MS;
          silenceMs = 0;
          if (!inBurst && dipMs >= 100) {
            bursts += 1;
            inBurst = true;
          } else if (!inBurst && bursts === 0) {
            bursts = 1;
            inBurst = true;
          }
          dipMs = 0;
        } else {
          dipMs += STEP_MS;
          if (dipMs >= 100) inBurst = false;
          if (heardVoice) silenceMs += STEP_MS;
        }

        const words = lineCounts[idx];
        const expectedMs = Math.max(650, Math.min(3400, words * msPerWord));
        const minBursts = Math.max(2, Math.floor(words * 0.6));
        const enoughSpeech = voicedMs >= expectedMs * 0.58 || (bursts >= minBursts && voicedMs >= 550);
        const pauseAdvance = heardVoice && enoughSpeech && silenceMs >= 260;
        const spilloverAdvance = heardVoice && (
          (voicedMs >= expectedMs * 1.25 && silenceMs >= 110)
          || voicedMs >= expectedMs * 1.6
        );

        if (pauseAdvance || spilloverAdvance) {
          if (voicedMs >= 500) {
            const observed = Math.max(190, Math.min(600, voicedMs / words));
            msPerWord = msPerWord * 0.65 + observed * 0.35;
          }
          const next = idx + 1;
          curRef.current = next;
          resetLine(next);
          onAdvance(next);
        }
      }, STEP_MS);
    } catch {
      /* graceful fallback: manual tap / Space / next-line button always works */
    }

    return () => {
      if (timer) clearInterval(timer);
      try { if (src) src.disconnect(); } catch { /* ignore */ }
      try { if (ctx && ctx.state !== "closed") ctx.close(); } catch { /* ignore */ }
    };
  }, [active, stream, lineTexts.join("|")]);
}

// Unified recording control: one active button at a time (plus optional sample-audio shortcut in demo mode).
function Recorder({ text, extra = {}, onDone, onSample, onPhaseChange, onStream, label = "انتهيت", url = "/api/analyze-live" }) {
  const [sampleBusy, setSampleBusy] = useState(false);
  const r = useRecorder(async (blob, ext) => {
    const form = new FormData();
    form.append("audio", blob, `rec.${ext}`);
    if (text) form.append("reference_text", text);
    Object.entries(extra).forEach(([k, v]) => form.append(k, v));
    onDone(await api(url, { method: "POST", form }));
  }, { keepBusy: true });
  const rec = r.phase === "rec";

  useEffect(() => {
    if (onPhaseChange) onPhaseChange(r.phase);
  }, [r.phase]);
  useEffect(() => {
    if (onStream) onStream(r.stream || null);
  }, [r.stream]);

  const runSample = async () => {
    if (!onSample || sampleBusy) return;
    setSampleBusy(true);
    try { await onSample(); }
    catch (e) { toast(e.message || "تعذّر تحليل العينة", true); setSampleBusy(false); }
  };

  if (r.phase === "busy" || sampleBusy) return <div class="rec-zone"><Analysing /></div>;
  return (
    <div class="rec-zone">
      <LevelMeter stream={r.stream} />
      <div class="row" style="justify-content:center;gap:10px">
        {rec ? (
          <button class="btn lg rec-live" onClick={r.stop}><Icon n="chk" s={22} /> {label}</button>
        ) : (
          <>
            <button class="btn p lg" onClick={r.start} aria-label="سجّل"><Icon n="mic" s={26} /> سجّل</button>
            {onSample && (
              <button type="button" class="btn lg" onClick={runSample} data-act="sample-audio">
                <Icon n="spk" s={20} /> عينة صوتية
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function ChildChrome({ name, lock, steps, children }) {
  return (
    <div class="child-shell">
      <header class="child-bar">
        {lock}
        {name && <b style="font-family:var(--font);font-size:1.05rem;font-weight:700">{name}</b>}
        {steps && <span class="child-steps sp">{steps}</span>}
      </header>
      <main class="child-main">{children}</main>
    </div>
  );
}

function LetterGrid({ st, onDone, onFinishNow, lock, again }) {
  const [phase, setPhase] = useState("idle");
  const [stream, setStream] = useState(null);
  const [curIdx, setCurIdx] = useState(0);
  const total = (st.items || []).length;

  useEffect(() => { setCurIdx(0); }, [st.session_id, again]);

  // Zero-download band-limited adaptive voice cursor: advances after each spoken letter pause
  useEffect(() => {
    if (phase !== "rec" || !stream || total < 2) return undefined;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return undefined;
    let ctx = null;
    let src = null;
    let timer = null;
    let voiced = false;
    let quietMs = 0;
    let noiseFloor = 0.015;
    let frames = 0;
    try {
      ctx = new AC();
      if (ctx.resume) ctx.resume().catch(() => {});
      src = ctx.createMediaStreamSource(stream);
      const an = ctx.createAnalyser();
      an.fftSize = 1024;
      an.smoothingTimeConstant = 0.35;
      src.connect(an);
      const freqBuf = new Uint8Array(an.frequencyBinCount);
      timer = setInterval(() => {
        frames += 1;
        const energy = speechBandEnergy(an, freqBuf, ctx.sampleRate);
        if (frames <= 4) noiseFloor = frames === 1 ? energy : noiseFloor * 0.6 + energy * 0.4;
        else if (energy < noiseFloor * 1.6 + 0.01) noiseFloor = noiseFloor * 0.92 + energy * 0.08;
        const thr = Math.max(0.025, noiseFloor * 2.1 + 0.018);
        if (energy > thr) {
          voiced = true;
          quietMs = 0;
        } else if (voiced) {
          quietMs += 60;
          if (quietMs >= 240) {
            voiced = false;
            quietMs = 0;
            setCurIdx((idx) => (idx < total - 1 ? idx + 1 : idx));
          }
        }
      }, 60);
    } catch { /* manual tap always works */ }
    return () => {
      if (timer) clearInterval(timer);
      try { if (src) src.disconnect(); } catch { /* ignore */ }
      try { if (ctx && ctx.state !== "closed") ctx.close(); } catch { /* ignore */ }
    };
  }, [phase, stream, total]);

  return (
    <ChildChrome name={st.name} lock={lock}>
      <div class="calm-board">
        {again && (
          <div class="center" style="display:flex;flex-direction:column;align-items:center;gap:4px">
            <h2 id="lagain">كل الحروف</h2>
            <span class="muted" style="font-size:0.86rem">لم تُلتقط كل الحروف بوضوح — أعد القراءة بهدوء حرفاً حرفاً</span>
          </div>
        )}
        <div class="lgrid child" role="group" aria-label="الحروف" style={`width:100%;grid-template-columns:repeat(${st.cols || 5},minmax(0,1fr))`}>
          {st.items.map((x, idx) => (
            <div
              class={`lcell ${phase === "rec" && idx === curIdx ? "cur" : phase === "rec" && idx < curIdx ? "past" : ""}`}
              key={x.index}
              onClick={() => setCurIdx(idx)}
            >
              {x.vocalized}
            </div>
          ))}
        </div>
        <Recorder
          url={`/api/probes/letters/${st.session_id}/audio`}
          onPhaseChange={setPhase}
          onStream={setStream}
          onDone={onDone}
        />
        {again && phase === "idle" && onFinishNow && (
          <button type="button" class="link muted-act" onClick={onFinishNow}>
            عرض النتيجة الحالية للمعلم
          </button>
        )}
      </div>
    </ChildChrome>
  );
}

// Calm BDA-friendly 2-question EGRA literal reading comprehension check (zero red flashes, zero timers).
function ComprehensionCheck({ name, questions, lock, onDone }) {
  const [idx, setIdx] = useState(0);
  const [wrong, setWrong] = useState([]);
  const [solved, setSolved] = useState(false);
  const [fb, setFb] = useState("");
  const [speaking, setSpeaking] = useState(false);
  const timerRef = useRef(null);

  const q = (questions || [])[idx] || null;

  const stopSpeech = () => {
    stopVoice();
  };

  useEffect(() => {
    clearTimeout(timerRef.current);
    setWrong([]);
    setSolved(false);
    setFb("");
    if (q && q.q) {
      speakWord(q.q, {
        rate: 0.84,
        onStart: () => setSpeaking(true),
        onEnd: () => setSpeaking(false),
      });
    }
    return () => {
      clearTimeout(timerRef.current);
      stopSpeech();
    };
  }, [idx]);

  if (!q) {
    onDone();
    return null;
  }

  const advance = () => {
    clearTimeout(timerRef.current);
    stopSpeech();
    if (idx + 1 >= questions.length) {
      playSfx("card_transition");
      onDone();
    } else {
      playSfx("bird_hop");
      setIdx((n) => n + 1);
    }
  };

  const skip = () => {
    clearTimeout(timerRef.current);
    stopSpeech();
    playSfx("ui_tap");
    onDone();
  };

  const readAll = () => {
    playSfx("ui_tap");
    speakSequence([q.q, ...(q.options || [])], {
      rate: 0.84,
      onStart: () => setSpeaking(true),
      onEnd: () => setSpeaking(false),
    });
  };

  const pick = (optIdx) => {
    if (solved || wrong.includes(optIdx)) return;
    if (optIdx === q.answer) {
      setSolved(true);
      setFb("أحسنت! إجابة صحيحة");
      playSfx("star_earned");
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(advance, 950);
    } else {
      const nextWrong = [...wrong, optIdx];
      setWrong(nextWrong);
      playSfx("try_again_soft");
      if (nextWrong.length >= Math.max(1, (q.options || []).length - 1)) {
        setSolved(true);
        setFb(`الإجابة الصحيحة: ${(q.options || [])[q.answer] || ""}`);
        clearTimeout(timerRef.current);
        timerRef.current = setTimeout(advance, 1250);
      } else {
        setFb("محاولة قريبة، جرّب إجابة أخرى بهدوء");
      }
    }
  };

  return (
    <ChildChrome name={name} lock={lock} steps="فهم النص">
      <div class="calm-board nb-comp-board" data-sec="comprehension">
        <div class="nb-comp-top">
          <span class="nb-comp-progress">سؤال {num(idx + 1)} من {num(questions.length)}</span>
          <button type="button" class="btn sm" data-act="skip-comprehension" onClick={skip}>تخطّي</button>
        </div>

        <div class="nb-comp-q-row">
          <h2 class="nb-comp-q">{q.q}</h2>
          <button
            type="button"
            class={`btn nb-pill-btn listen ${speaking ? "speaking" : ""}`}
            onClick={readAll}
            aria-label="اسمع السؤال والخيارات"
          >
            <img src={gameUrl("ui/icon-speaker.svg")} alt="" width="20" height="20" />
            <span>اسمع السؤال والخيارات</span>
          </button>
        </div>

        <div class="nb-comp-opts" dir="rtl" role="group" aria-label="إجابات السؤال">
          {(q.options || []).map((opt, optIdx) => {
            const isRight = solved && optIdx === q.answer;
            const isWrong = wrong.includes(optIdx);
            return (
              <div key={optIdx} class="nb-comp-opt-wrap">
                <button
                  type="button"
                  class="nb-mini-spk"
                  onClick={() => { playSfx("ui_tap"); speakWord(opt, { rate: 0.84 }); }}
                  aria-label={`اسمع الخيار ${opt}`}
                  title="اسمع"
                >
                  <img src={gameUrl("ui/icon-speaker.svg")} alt="" width="18" height="18" />
                </button>
                <button
                  type="button"
                  class={`opt nb-opt nb-comp-opt ${isRight ? "right" : ""} ${isWrong ? "soft" : ""}`}
                  disabled={solved || isWrong}
                  onClick={() => pick(optIdx)}
                >
                  <span class="nb-opt-label">{opt}</span>
                </button>
              </div>
            );
          })}
        </div>

        <div class={`nb-comp-fb ${solved ? "ok" : wrong.length ? "try" : ""}`} role="status">
          {fb}
        </div>

        {solved && (
          <button type="button" class="btn g lg nb-next-btn" onClick={advance}>
            <span>{idx + 1 >= questions.length ? "متابعة" : "السؤال التالي"}</span>
          </button>
        )}
      </div>
    </ChildChrome>
  );
}

function TransferCheck({ s, name, sid, words, isLetterDrill, lock, onDone }) {
  const [marks, setMarks] = useState({});
  const allMarked = words.length > 0 && words.every((w) => marks[w.word_id] !== undefined);
  const submit = async () => {
    try {
      playSfx("card_transition");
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
    <ChildChrome name={name} lock={lock} steps={isLetterDrill ? "كلمات جديدة" : "التدريب ← إعادة القراءة"}>
      <div class="calm-board" data-sec="transfer-check">
        <div class="row" style="justify-content:center;gap:10px">
          <h2 class="center" style="margin:0">كلمات جديدة</h2>
          <span class="tag p">تقييم المعلم</span>
        </div>
        <div class="transfer-grid">
          {words.map((w) => {
            const v = marks[w.word_id];
            return (
              <div class={`transfer-card ${v === true ? "ok" : v === false ? "err" : ""}`} key={w.word_id} data-word={w.target}>
                {w.focus_letter && <span class="tag m" style="font-size:0.74rem">حرف «{w.focus_letter}»</span>}
                <div class="row" style="justify-content:center;gap:8px">
                  <b class="transfer-word">{w.display}</b>
                  {v !== undefined && (
                    <button type="button" class="btn sm ico" onClick={() => { playSfx("ui_tap"); speakWord(w.display, { rate: 0.85 }); }} aria-label={`اسمع ${w.display}`} title="اسمع النطق بعد المحاولة">
                      <Icon n="spk" s={16} />
                    </button>
                  )}
                </div>
                <div class="row" style="justify-content:center;gap:8px">
                  <button type="button" class={`btn sm ${v === true ? "g sel" : ""}`} aria-pressed={v === true} onClick={() => { playSfx("star_earned"); setMarks({ ...marks, [w.word_id]: true }); }}>
                    <Icon n="chk" s={15} /> قرأها صح
                  </button>
                  <button type="button" class={`btn sm ${v === false ? "a sel" : ""}`} aria-pressed={v === false} onClick={() => { playSfx("try_again_soft"); setMarks({ ...marks, [w.word_id]: false }); }}>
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

export default function Child({ s, onExit }) {
  const [st, setSt] = useState(null);
  const [stErr, setStErr] = useState("");
  const [retryN, setRetryN] = useState(0);
  const [screen, setScreen] = useState("welcome");
  const [lf, setLf] = useState(true);
  const [curLine, setCurLine] = useState(0);
  const [recPhase, setRecPhase] = useState("idle");
  const [recStream, setRecStream] = useState(null);
  const readBoxRef = useRef(null);
  const lineRefs = useRef([]);
  const [colorMarks, setColorMarks] = useState(false);
  const [diacMode, setDiacMode] = useState("adaptive");
  const [showReadOpts, setShowReadOpts] = useState(false);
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
  useEffect(() => {
    setCurLine(0);
    setRecPhase("idle");
    setPeeking({});
    if (st && st.is_nonword) setDiacMode("full");
  }, [screen, st?.is_nonword]);

  // Keep active reading line centered smoothly inside .read-box (never clips long passages)
  useEffect(() => {
    if (screen !== "read" && screen !== "reread") return;
    const box = readBoxRef.current;
    const el = lineRefs.current[curLine];
    if (!box || !el) return;
    const top = Math.max(0, el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2);
    if (typeof box.scrollTo === "function") box.scrollTo({ top, behavior: "smooth" });
    else box.scrollTop = top;
  }, [curLine, screen]);

  const activeText = st ? (st.mode === "read" ? (st.text ? st.text.body : "") : st.reference_text) : "";
  const activeTokens = (st && st.reading_tokens) || [];
  const activeLineTexts = activeTokens.length
    ? splitTokenLines(activeTokens).map((ln) => ln.map(({ tok }) => tok.raw || tok.adapted || "").join(" "))
    : splitLines(activeText);

  useLineVoiceTracker({
    active: (screen === "read" || screen === "reread") && recPhase === "rec" && lf && activeLineTexts.length > 1,
    stream: recStream,
    lineTexts: activeLineTexts,
    curLine,
    onAdvance: setCurLine,
  });

  const isDemo = s.ws === "demo";
  const lock = <LockButton instant={isDemo} onExit={() => onExit()} />;

  useEffect(() => {
    if (!st || !s.direct || screen !== "welcome") return;
    if (st.mode === "read" && !st.text) return;
    if (st.mode === "letters" && st.retry) setTries(1);
    if (st.mode === "letter_drill") { setIsLetterDrill(true); setScreen("drill"); return; }
    setIsLetterDrill(false);
    setScreen(st.mode === "read" ? "read" : st.mode === "practice" ? "drill" : st.mode === "letters" ? "letters" : "reread");
  }, [st, s.direct]);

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
    const stepsText = st.mode === "practice" ? "التدريب ← إعادة القراءة" : st.mode === "letter_drill" ? "تدريب الحروف" : "";
    return (
      <ChildChrome name={st.name} lock={lock} steps={stepsText}>
        <div class="nb-hero-board">
          <img src={gameUrl("mascot/bird-wave.svg")} alt="" width="136" height="136" />
          <h2 style="font-size:2.2rem;color:#18202c">{st.name ? `مرحباً ${st.name}` : "مرحباً"}</h2>
          {empty ? <div class="muted">سلّم الجهاز للمعلم</div> : <button class="btn p lg" onClick={() => { playSfx("bird_hop"); start(); }}>ابدأ</button>}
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
      <ChildChrome name={st.name} lock={lock} steps={re ? "إعادة القراءة" : "قراءة النص"}>
        <div class="calm-board">
          <div class="row read-tools" style="width:100%">
            <button
              type="button"
              class={`btn sm ${showReadOpts ? "sel" : ""}`}
              onClick={() => setShowReadOpts((v) => !v)}
              aria-expanded={showReadOpts}
              data-act="read-options"
            >
              <Icon n="lines" s={15} /> خيارات العرض
            </button>
            {lf && lineCount > 1 && (
              <button type="button" class="btn sm sp" onClick={() => setCurLine((curLine + 1) % lineCount)}>
                السطر التالي ({num(curLine + 1)}/{num(lineCount)})
              </button>
            )}
          </div>
          {showReadOpts && (
            <div class="row read-opts-tray" style="width:100%" role="group" aria-label="إعدادات عرض النص">
              <button type="button" class={`btn sm ${lf ? "sel" : ""}`} onClick={() => setLf(!lf)} aria-pressed={lf} aria-label="تركيز السطر">
                تركيز السطر
              </button>
              <button type="button" class={`btn sm ${colorMarks ? "sel" : ""}`} onClick={() => setColorMarks(!colorMarks)} aria-pressed={colorMarks} data-act="color-marks">
                تلوين الحركات
              </button>
              {!st.is_nonword && (
                <div class="diac-seg" role="group" aria-label="تشكيل ذكي">
                  {DIAC_MODES.map(([k, lbl]) => (
                    <button key={k} type="button" class={`dseg ${diacMode === k ? "on" : ""}`} aria-pressed={diacMode === k} onClick={() => setDiacMode(k)}>
                      {lbl}
                    </button>
                  ))}
                </div>
              )}
              {!st.is_nonword && diacMode === "adaptive" && (st.fading_pct || 0) > 0 && (
                <span class="tag m" title="نسبة الكلمات التي تدرّج فيها التشكيل تلقائياً">تدرّج {num(st.fading_pct)}٪</span>
              )}
            </div>
          )}
          {colorMarks && (
            <div class="row mark-legend" aria-label="دليل ألوان الحركات">
              {MARK_LEGEND.map(([k, lbl]) => (
                <span key={k} class={`mk-dot mk-${k}`}>● {lbl}</span>
              ))}
            </div>
          )}
          {re && (
            <h2 class="center">اقرأ الجملة مرة ثانية</h2>
          )}
          <div class={`read-box ${lf ? "lf" : ""}`} ref={readBoxRef}>
            {tokenLines ? tokenLines.map((ln, idx) => (
              <div key={idx} ref={(el) => { lineRefs.current[idx] = el; }} class={`rline ${curLine === idx ? "cur" : ""}`} onClick={() => setCurLine(idx)}>
                {ln.map(({ tok, idx: gIdx }, wIdx) => (
                  <>
                    {wIdx > 0 && " "}
                    <RenderToken key={gIdx} tok={tok} idx={gIdx} diacMode={diacMode} colorMarks={colorMarks} peeking={!!peeking[gIdx]} onPeek={togglePeek} />
                  </>
                ))}
              </div>
            )) : plainLines.map((ln, idx) => (
              <div key={idx} ref={(el) => { lineRefs.current[idx] = el; }} class={`rline ${curLine === idx ? "cur" : ""}`} onClick={() => setCurLine(idx)}>{ln}</div>
            ))}
          </div>
          <Recorder
            text={text}
            extra={re ? { student_id: s.student, is_reread: "1", base_session_id: st.session_id } : { student_id: s.student }}
            onPhaseChange={setRecPhase}
            onStream={setRecStream}
            onSample={isDemo && !re ? async () => {
              const t = session.teacher();
              const tok = t && t.token;
              if (!tok) { onExit("review/c1_inbox"); return; }
              const sid = `${s.student || "c1"}_sample_${Date.now()}`;
              const res = await api("/api/cases/reading_01_errors/evaluate", {
                method: "POST",
                token: tok,
                body: { student_id: s.student || "c1", session_id: sid },
              });
              setDemoFlow({ sid: res.session_id, student: s.student || "c1" });
              playSfx("session_complete");
              onExit(`review/${res.session_id}`);
            } : null}
            onDone={(r) => {
              if (!re) {
                setBase(r.session_id);
                if (isDemo && r.session_id) setDemoFlow({ sid: r.session_id, student: s.student });
              }
              playSfx("session_complete");
              const hasComp = !re && Array.isArray(st.comprehension) && st.comprehension.length > 0;
              setScreen(re ? "done" : hasComp ? "comprehension" : "thanks");
            }} />
        </div>
      </ChildChrome>
    );
  }

  if (screen === "comprehension") {
    return (
      <ComprehensionCheck
        name={st.name}
        questions={st.comprehension || []}
        lock={lock}
        onDone={() => setScreen("thanks")}
      />
    );
  }

  if (screen === "letters") {
    const lettersLock = tries > 0
      ? <LockButton instant={isDemo} onExit={() => onExit(`letters/${st.session_id}`)} />
      : lock;
    return <LetterGrid key={tries} st={st} again={tries > 0} lock={lettersLock}
      onFinishNow={() => onExit(`letters/${st.session_id}`)}
      onDone={(r) => {
        if (r && r.retry) {
          toast("لم تُلتقط كل الحروف بوضوح — أعد القراءة أو اعرض النتيجة");
          setTries((t) => t + 1);
        } else {
          setScreen("lthanks");
        }
      }} />;
  }

  if (screen === "drill") {
    return (
      <NabrahBridgeGame s={s} name={st.name} sid={st.session_id} lock={lock} Chrome={ChildChrome} onFinish={async (pr, trials) => {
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
        <div class="nb-hero-board celebrate">
          <img src={gameUrl("mascot/bird-cheer.svg")} alt="" width="136" height="136" />
          <h2 style="font-size:2.1rem;color:#18202c">أحسنت</h2>
          <LockButton big instant={isDemo} onExit={() => onExit(`letters/${st.session_id}`)} />
        </div>
      </ChildChrome>
    );
  }

  if (screen === "thanks") {
    return (
      <ChildChrome name={st.name} lock={null}>
        <div class="nb-hero-board">
          <img src={gameUrl("mascot/bird-read-focus.svg")} alt="" width="136" height="136" />
          <h2 style="font-size:2rem;color:#18202c">شكراً</h2>
          <LockButton big instant={isDemo} onExit={() => onExit(base ? `review/${base}` : null)} />
        </div>
      </ChildChrome>
    );
  }

  return (
    <ChildChrome name={st.name} lock={null}>
      <div class="nb-hero-board celebrate">
        <img src={gameUrl("mascot/bird-cheer.svg")} alt="" width="142" height="142" />
        <h2 style="font-size:2.1rem;color:#18202c">أحسنت</h2>
        <LockButton big instant={isDemo} onExit={() => onExit(`report/${st.session_id}`)} />
      </div>
    </ChildChrome>
  );
}
