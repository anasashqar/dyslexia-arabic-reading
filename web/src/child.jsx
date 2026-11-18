import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { api } from "./api.js";
import { Art, Icon, speak, toast } from "./ui.jsx";

// Child mode: one action per screen, no timer, no red errors, calm reward.
const MIMES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
const SAFE = ["اليوم", "هنا", "جميل"];

// Teacher exit: visible, but needs a 1.2s hold so a child does not leave by accident.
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

function Recorder({ text, extra = {}, onDone, label = "انتهيت", url = "/api/analyze-live" }) {
  const [rec, setRec] = useState(false);
  const [busy, setBusy] = useState(false);
  const mr = useRef(null);
  const chunks = useRef([]);

  const begin = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MIMES.find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || "";
      mr.current = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunks.current = [];
      mr.current.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      mr.current.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const type = mr.current.mimeType || "audio/webm";
        const blob = new Blob(chunks.current, { type });
        const ext = type.includes("mp4") ? "mp4" : type.includes("ogg") ? "ogg" : "webm";
        const form = new FormData();
        form.append("audio", blob, `rec.${ext}`);
        if (text) form.append("reference_text", text);
        Object.entries(extra).forEach(([k, v]) => form.append(k, v));
        setBusy(true);
        try { onDone(await api(url, { method: "POST", form })); }
        catch (e) { toast(e.message, true); setBusy(false); }
      };
      mr.current.start();
      setRec(true);
    } catch { toast("لم نتمكن من استخدام الميكروفون", true); }
  };
  const stop = () => { setRec(false); mr.current && mr.current.state !== "inactive" && mr.current.stop(); };

  if (busy) return <div class="center" style="display:flex;flex-direction:column;gap:10px;align-items:center"><Art n="mic-rings" w={160} /><div class="muted">لحظة…</div></div>;
  return (
    <>
      <div class="center" style="display:flex;flex-direction:column;gap:6px;align-items:center;margin-top:auto">
        <button class={`btn p lg rec ${rec ? "on" : ""}`} onClick={rec ? undefined : begin} aria-label="سجّل" disabled={rec}><Icon n="mic" s={34} /></button>
      </div>
      <div class="dock"><button class="btn g lg" disabled={!rec} onClick={stop}>{label}</button></div>
    </>
  );
}

// Letter-sound grid: one calm board, no colours, no timer, no counters. The child reads row by row and stops.
function LetterGrid({ st, onDone, lock, again }) {
  return (
    <>
      <div class="body" style="gap:14px">
        <div class="row" style="width:100%">{lock}</div>
        {again && <h2 class="center" id="lagain">كل الحروف</h2>}
        <div class="lgrid child" role="group" aria-label="الحروف" style={`grid-template-columns:repeat(${st.cols || 5},minmax(0,1fr))`}>
          {st.items.map((x) => <div class="lcell" key={x.index}>{x.vocalized}</div>)}
        </div>
      </div>
      <Recorder url={`/api/probes/letters/${st.session_id}/audio`} onDone={onDone} />
    </>
  );
}

function pickOptions(it, rng) {
  const mode = it.practice_mode;
  const vc = it.vowel_contrast;
  let kind = "word", opts = [], answer = it.target, stem = null;
  if (mode === "vowel_contrast" && vc && (vc.options || []).length >= 2) { kind = "vowel"; opts = [...vc.options]; answer = vc.target_option; stem = [vc.prefix_display, vc.suffix_display]; }
  else if ((mode === "letter_cloze" || mode === "position_match") && (it.letter_options || []).length >= 2) { kind = "letter"; opts = [...it.letter_options]; answer = it.target_letter; stem = [it.prefix_display, it.suffix_display]; }
  else {
    opts = [...(it.real_context_options || [])];
    if (!opts.includes(it.target)) opts.push(it.target);
    for (const w of SAFE) { if (opts.length >= 3) break; if (!opts.includes(w)) opts.push(w); }
  }
  if (!opts.includes(answer)) opts.push(answer);
  return { kind, opts: opts.sort(() => rng() - 0.5), answer, stem };
}

function Drill({ s, sid, onFinish }) {
  const [pr, setPr] = useState(null);
  const [i, setI] = useState(0);
  const [wrong, setWrong] = useState([]);
  const [okAns, setOkAns] = useState(false);
  const trials = useRef([]);
  const t0 = useRef(Date.now());

  useEffect(() => { api(`/api/practice/${sid}?student_id=${s.student}`).then(setPr).catch((e) => toast(e.message, true)); }, [sid]);
  const items = pr ? pr.items || [] : [];
  const it = items[i];
  const cfg = useMemo(() => (it ? pickOptions(it, Math.random) : null), [it]);
  useEffect(() => { if (it) { setWrong([]); setOkAns(false); t0.current = Date.now(); speak(it.target_display || it.target); } }, [i, pr]);

  if (!pr) return <div class="body center muted">…</div>;
  if (items.length === 0) return <div class="body center" style="justify-content:center"><Art n="mascot-reading" w={180} /><h2>لا كلمات تحتاج تدريباً</h2><button class="btn g lg" onClick={() => onFinish(pr, [])}>التالي</button></div>;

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
      if (w.length >= 3) setOkAns(true); // after three gentle tries the right answer is shown
    }
  };
  const next = () => (i + 1 >= items.length ? onFinish(pr, trials.current) : setI(i + 1));
  const sentence = (it.sentence || "").split(" ");
  const gap = it.sentence_word_index;

  return (
    <>
      <div class="body center" style="gap:16px">
        <div class="dots" aria-hidden="true">{items.map((_, k) => <i class={k <= i ? "on" : ""} />)}</div>
        <button class="btn ico" style="min-height:56px;min-width:56px" onClick={() => speak(it.target_display || it.target)} aria-label="اسمع"><Icon n="spk" s={28} /></button>
        {cfg.stem
          ? <div class="big" style="text-align:center;font-size:3rem">{cfg.stem[0]} <span style={`border-bottom:4px solid ${okAns ? "var(--green)" : "var(--purple)"};padding:0 18px`}>{okAns ? cfg.answer : "؟"}</span> {cfg.stem[1]}</div>
          : <div class="big" style="text-align:center;font-size:1.8rem">{sentence.map((w, k) => (k === gap ? <span style={`border-bottom:4px solid ${okAns ? "var(--green)" : "var(--purple)"};padding:0 14px`}>{okAns ? w : "؟"}</span> : <span>{w} </span>))}</div>}
        <div class="row" style="justify-content:center;gap:14px">
          {cfg.opts.map((o) => <button class={`opt ${cfg.kind === "word" ? "word-opt" : ""} ${okAns && o === cfg.answer ? "right" : ""} ${wrong.includes(o) ? "soft" : ""}`} disabled={okAns || wrong.includes(o)} onClick={() => pick(o)}>{o}</button>)}
        </div>
        <div class="muted" style="min-height:28px">{okAns ? "أحسنت" : wrong.length ? "مرة ثانية" : ""}</div>
        {okAns && <div class="card">{it.sentence} <b style="background:var(--mint);padding:0 6px;border-radius:8px">{it.target_display}</b></div>}
      </div>
      <div class="dock">{okAns && <button class="btn g lg" onClick={next}>التالي</button>}</div>
    </>
  );
}

export default function Child({ s, onExit }) {
  const [st, setSt] = useState(null);
  const [screen, setScreen] = useState("welcome");
  const [lf, setLf] = useState(true);
  const [base, setBase] = useState(null);
  const [tries, setTries] = useState(0);  // letters: incomplete reading -> the same grid again (the server allows 2 retries)

  useEffect(() => { api("/api/child/state").then(setSt).catch((e) => toast(e.message, true)); }, []);
  if (!st) return <div class="body center muted" style="flex:1;justify-content:center">…</div>;

  const text = st.mode === "read" ? (st.text ? st.text.body : "") : st.reference_text;
  const start = () => { if (st.mode === "letters" && st.retry) setTries(1); go(); };
  const go = () => setScreen(st.mode === "read" ? "read" : st.mode === "practice" ? "drill" : st.mode === "letters" ? "letters" : "reread");
  const lock = <div class="row" style="width:100%"><LockButton onExit={() => onExit()} /></div>;

  if (screen === "welcome") {
    const empty = st.mode === "read" && !st.text;
    return (
      <div class="body center pat" style="justify-content:center;gap:18px">{lock}<Art n="mascot-hello" w={230} /><h2 style="font-size:2.4rem">مرحباً</h2>
        {empty ? <div class="muted">سلّم الجهاز للمعلم</div> : <button class="btn p lg" onClick={start}>ابدأ</button>}</div>
    );
  }
  if (screen === "read" || screen === "reread") {
    const re = screen === "reread";
    const words = text.split(" ");
    return (
      <>
        <div class="body" style="gap:14px">
          <div class="row"><LockButton onExit={() => onExit()} /><button class={`btn ico ${lf ? "sel" : ""}`} onClick={() => setLf(!lf)} aria-label="تركيز السطر" title="تركيز السطر"><Icon n="lines" /></button></div>
          {re && <h2 class="center">اقرأ الجملة مرة ثانية</h2>}
          <div class="card" style="padding:18px"><div class={`big ${lf ? "lf" : ""}`}>{words.map((w) => <span class="word">{w} </span>)}</div></div>
        </div>
        <Recorder text={text} extra={re ? { student_id: s.student, is_reread: "1", base_session_id: st.session_id } : { student_id: s.student }}
          onDone={(r) => { if (!re) setBase(r.session_id); setScreen(re ? "done" : "thanks"); }} />
      </>
    );
  }
  if (screen === "letters") return <LetterGrid key={tries} st={st} again={tries > 0} lock={<LockButton onExit={() => onExit()} />}
    onDone={(r) => (r && r.retry ? setTries((t) => t + 1) : setScreen("lthanks"))} />;
  // end screens: the teacher button is the main action and opens the result just recorded
  if (screen === "lthanks") return <div class="body center pat" style="justify-content:center;gap:14px"><Art n="mascot-cheer" w={210} /><h2 style="font-size:2.2rem">أحسنت</h2><LockButton big onExit={() => onExit(`letters/${st.session_id}`)} /></div>;
  if (screen === "thanks") return <div class="body center pat" style="justify-content:center;gap:14px"><Art n="mascot-reading" w={210} /><h2 style="font-size:2rem">شكراً</h2><LockButton big onExit={() => onExit(base ? `review/${base}` : null)} /></div>;
  if (screen === "drill") return <Drill s={s} sid={st.session_id} onFinish={async (pr, trials) => {
    try {
      if (trials.length) await api("/api/drill/submit", { method: "POST", body: { student_id: s.student, session_id: st.session_id, skill_id: pr.skill_id, trials } });
      setSt({ ...st, mode: "reread" }); setScreen("reread");
    } catch (e) { toast(e.message, true); }
  }} />;
  return <div class="body center pat" style="justify-content:center;gap:12px"><Art n="mascot-cheer" w={210} /><h2 style="font-size:2rem">أحسنت</h2><Art n="plant-stages" w={260} /><LockButton big onExit={() => onExit(`report/${st.session_id}`)} /></div>;
}
