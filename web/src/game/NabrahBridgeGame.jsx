// Nabrah Bridge («جسر نبرة»): Evidence-grounded, calm Arabic dyslexia training board.
// Follows BDA & Cognitive Load principles: solid warm paper, single word focal point, zero visual crowding.
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { api } from "../lib/api.js";
import { Icon } from "../components/ui.jsx";
import {
  biomeFor,
  gameUrl,
  hintTextForItem,
  loadGameData,
  lookupVocabWord,
  pickFeedback,
} from "./assets.js";
import { sanitizePracticePayload } from "./arabic_guard.js";
import {
  ACTIVITY_META,
  buildInitialRounds,
  buildSpacedReviewRound,
  expectedAnswerFor,
} from "./planner.js";
import { isMuted, playSfx, preloadCoreSfx, setMuted, speakSequence, speakWord, stopVoice } from "./sfx.js";
import { BridgeStage } from "./BridgeStage.jsx";
import {
  OptionDeck,
  PhonemeSpotterBoard,
  SyllableBuilderBoard,
  WordStageCard,
} from "./MiniGames.jsx";
import {
  AllographBoard,
  HamzaSeatBoard,
  RhymeOddBoard,
  ShaddaSukunBoard,
  SunMoonBoard,
  SyllableCountBoard,
  TaHaBoard,
  TanweenBoard,
  TranspositionSwapBoard,
} from "./ArabicBoards.jsx";
import { TraceCanvas } from "./TraceCanvas.jsx";
import "./game.css";

const SAFE_WORDS = ["الْيَوْمَ", "هُنَا", "كَثِيرًا"];

function buildChoiceConfig(it, activity, rng) {
  const vc = it.vowel_contrast;
  let kind = "word";
  let opts = [];
  let answer = it.target;
  let stem = null;
  let prompt = "";

  if ((activity === "letter_contrast" || activity === "letter_vowel") && (it.letter_options || []).length >= 2) {
    kind = "letter_probe";
    opts = [...it.letter_options];
    answer = it.target_letter || it.target_display || it.target;
    prompt = it.prompt_ar || "اختر الحرف الصحيح";
  } else if (activity === "vowel_balance" && vc && (vc.options || []).length >= 2) {
    kind = "vowel";
    opts = [...vc.options];
    answer = vc.target_option;
    stem = [vc.prefix_display, vc.suffix_display];
  } else if ((activity === "dot_builder" || activity === "letter_cloze" || activity === "position_match") && (it.letter_options || []).length >= 2) {
    kind = "letter";
    opts = [...it.letter_options];
    answer = it.target_letter;
    stem = [it.prefix_display, it.suffix_display];
  } else {
    opts = [...(it.real_context_options || [])];
    if (!opts.includes(it.target)) opts.push(it.target);
    for (const w of SAFE_WORDS) {
      if (opts.length >= 3) break;
      if (!opts.includes(w)) opts.push(w);
    }
  }
  if (!opts.includes(answer)) opts.push(answer);
  const shuffled = [...opts].sort(() => rng() - 0.5);
  return { kind, opts: shuffled, answer, stem, prompt };
}

export function NabrahBridgeGame({ s, name, sid, lock, Chrome, onFinish }) {
  const [pr, setPr] = useState(null);
  const [prErr, setPrErr] = useState("");
  const [retryN, setRetryN] = useState(0);
  const [gData, setGData] = useState(null);
  const [muted, setMutedState] = useState(() => isMuted());

  const [rounds, setRounds] = useState([]);
  const [i, setI] = useState(0);
  const [wrong, setWrong] = useState([]);
  const [okAns, setOkAns] = useState(false);
  const [solvedMap, setSolvedMap] = useState({});
  const [speaking, setSpeaking] = useState(false);
  const [leaping, setLeaping] = useState(false);
  const [chestOpen, setChestOpen] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [showHelp, setShowHelp] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [showSyl, setShowSyl] = useState(false);
  const [showTrace, setShowTrace] = useState(false);
  const [previewOpt, setPreviewOpt] = useState("");

  const trials = useRef([]);
  const reviewAdded = useRef(new Set());
  const lastSpokenAct = useRef("");
  const t0 = useRef(Date.now());

  useEffect(() => {
    preloadCoreSfx();
    loadGameData().then(setGData);
    return () => { stopVoice(); };
  }, []);

  useEffect(() => {
    let live = true;
    setPrErr("");
    api(`/api/practice/${sid}?student_id=${s.student}`)
      .then((raw) => {
        if (!live) return;
        const d = sanitizePracticePayload(raw);
        setPr(d);
        setRounds(buildInitialRounds(d.items || []));
        setI(0);
        setSolvedMap({});
        setChestOpen(false);
        trials.current = [];
        reviewAdded.current = new Set();
      })
      .catch((e) => { if (live) setPrErr(e.message || "تعذّر تحميل التدريب"); });
    return () => { live = false; };
  }, [sid, retryN]);

  const round = rounds[i] || null;
  const it = round ? round.item : null;
  const activity = round ? round.activity : "letter_cloze";
  const cfg = useMemo(() => (it ? buildChoiceConfig(it, activity, Math.random) : null), [round]);

  const sayTarget = (rate = 0.85, withCue = false) => {
    if (!it) return;
    const wordText = it.audio_cue_text || it.target_display || it.target;
    const meta = ACTIVITY_META[activity] || {};
    const callbacks = {
      rate,
      onStart: () => setSpeaking(true),
      onEnd: () => setSpeaking(false),
    };
    if (withCue && meta.spoken) {
      speakSequence(activity === "rhyme_odd" ? [meta.spoken] : [meta.spoken, wordText], callbacks);
    } else if (activity === "rhyme_odd") {
      speakWord(meta.spoken || "اختر الكلمة المختلفة", callbacks);
    } else {
      speakWord(wordText, callbacks);
    }
  };

  useEffect(() => {
    if (!round || chestOpen) return;
    setWrong([]);
    setOkAns(false);
    setShowHelp(false);
    setShowHint(false);
    setShowSyl(false);
    setShowTrace(false);
    setPreviewOpt("");
    setFeedback("");
    t0.current = Date.now();
    const isNewKind = lastSpokenAct.current !== round.activity;
    lastSpokenAct.current = round.activity;
    sayTarget(0.85, isNewKind);
  }, [i, rounds.length && rounds[0]?.roundId, chestOpen]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.target && ["BUTTON", "INPUT", "TEXTAREA"].includes(e.target.tagName)) return;
      if (e.code === "Space" && it && !chestOpen) {
        e.preventDefault();
        playSfx("ui_tap");
        sayTarget(0.85);
      } else if (e.key === "Enter" && (okAns || chestOpen)) {
        e.preventDefault();
        handleNext();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const toggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    setMutedState(nextMuted);
    if (!nextMuted) playSfx("ui_tap");
  };

  if (prErr) {
    return (
      <Chrome name={name} lock={lock}>
        <div class="calm-board" style="padding:32px 24px">
          <h2>تعذّر تحميل التدريب</h2>
          <div class="muted">{prErr}</div>
          <button class="btn p lg" onClick={() => setRetryN((n) => n + 1)}>إعادة المحاولة</button>
        </div>
      </Chrome>
    );
  }

  if (!pr) {
    return (
      <Chrome name={name} lock={lock}>
        <div class="calm-board" style="padding:36px 24px">
          <div class="muted">نجهّز التدريب…</div>
        </div>
      </Chrome>
    );
  }

  if (!rounds.length || !round || !it) {
    return (
      <Chrome name={name} lock={lock}>
        <div class="calm-board" style="padding:28px 24px">
          <h2>لا كلمات تحتاج تدريباً</h2>
          <button class="btn g lg" onClick={() => onFinish(pr, [])}>التالي</button>
        </div>
      </Chrome>
    );
  }

  const hintMsg = (activity === "hamza_seat" && it.hamza_info?.cue_ar)
    || (activity === "ta_ha_check" && it.ta_ha_info?.cue_ar)
    || hintTextForItem(gData, it, activity);
  const actMeta = ACTIVITY_META[activity] || ACTIVITY_META.letter_cloze;
  const traceChar = (activity === "allograph_match" && it.allograph_info?.isolated)
    || (activity === "hamza_seat" && it.hamza_info?.target_hamza)
    || (activity === "ta_ha_check" && it.ta_ha_info?.target_ending)
    || (it.target_letter ? String(it.target_letter).replace(/[\u064B-\u065F]/g, "")[0] : "")
    || (it.target ? String(it.target)[0] : "");

  const recordTrial = (chosen, correctFirst) => {
    if (!round.logTrial) return;
    if (!trials.current.some((t) => t.item_id === it.item_id)) {
      trials.current.push({
        target: it.target,
        chosen,
        correct: correctFirst,
        rt_ms: Math.max(1, Date.now() - t0.current),
        item_id: it.item_id,
        skill_id: it.confusion,
      });
    }
  };

  const queueSpacedRetrievalIfNeeded = () => {
    if (round.isReview || reviewAdded.current.size >= 1 || rounds.length >= 7) return;
    if (reviewAdded.current.has(it.item_id)) return;
    reviewAdded.current.add(it.item_id);
    const rev = buildSpacedReviewRound(it, activity, reviewAdded.current.size);
    setRounds((prev) => [...prev, rev]);
  };

  const markSolved = (chosen, firstTry, isDotSound = false) => {
    setOkAns(true);
    setPreviewOpt(chosen);
    setSolvedMap((m) => ({ ...m, [i]: true }));
    playSfx(isDotSound ? "dot_place" : "option_select");
    setFeedback(pickFeedback(gData, firstTry ? "success_first_try" : "success_after_try", i));
    recordTrial(chosen, firstTry);
  };

  const handleChoicePick = (o) => {
    if (okAns || wrong.includes(o)) return;
    const first = wrong.length === 0;
    const expected = expectedAnswerFor(it, activity, cfg);

    if (o === expected) {
      markSolved(o, first, activity === "dot_builder" || activity === "letter_contrast");
    } else {
      const w = [...wrong, o];
      setWrong(w);
      playSfx("try_again_soft");
      if (first) {
        recordTrial(o, false);
        queueSpacedRetrievalIfNeeded();
      }
      if (activity !== "rhyme_odd") sayTarget(0.74);
      const maxWrong = (activity === "sun_moon" || activity === "tanween_check") ? 1 : 3;
      if (w.length >= maxWrong) {
        setOkAns(true);
        setPreviewOpt(expected);
        setSolvedMap((m) => ({ ...m, [i]: true }));
        playSfx("word_complete");
        if (activity !== "rhyme_odd") sayTarget(0.80);
        setFeedback(pickFeedback(gData, "gentle_reveal", i));
      } else if (w.length === 2) {
        setShowHelp(true);
        setShowHint(true);
        playSfx("hint_open");
        if (hintMsg) speakWord(hintMsg, { rate: 0.88 });
        setFeedback(pickFeedback(gData, "gentle_retry_2", i));
      } else {
        setFeedback(pickFeedback(gData, "gentle_retry_1", i));
      }
    }
  };

  const handleSyllableMiss = (chosenChunk, missCount) => {
    if (missCount === 1) {
      recordTrial(chosenChunk, false);
      queueSpacedRetrievalIfNeeded();
      setFeedback("ابدأ بالمقطع الأول من اليمين");
    } else if (missCount >= 2) {
      setFeedback("اتبع الترتيب من اليمين إلى اليسار");
    }
    sayTarget(0.74);
  };

  function handleNext() {
    if (chestOpen) {
      playSfx("card_transition");
      onFinish(pr, trials.current);
      return;
    }
    setLeaping(true);
    setTimeout(() => setLeaping(false), 500);
    if (i + 1 >= rounds.length) {
      setChestOpen(true);
      playSfx("session_complete");
    } else {
      playSfx("bird_hop");
      setI(i + 1);
    }
  }

  const SPECIAL_BOARDS = new Set([
    "phoneme_spotter", "syllable_builder", "sun_moon", "tanween_check",
    "shadda_split", "sukun_coda", "allograph_match", "transposition_swap",
    "syllable_count", "rhyme_odd", "hamza_seat", "ta_ha_check",
  ]);
  const canSyllables = (it.syllable_chunks || []).length > 1 && !SPECIAL_BOARDS.has(activity);
  const canTrace = !!traceChar && [
    "dot_builder", "letter_cloze", "letter_contrast", "allograph_match",
    "transposition_swap", "hamza_seat", "ta_ha_check",
  ].includes(activity);
  const canHint = !okAns && !!hintMsg && activity !== "phoneme_spotter" && activity !== "syllable_builder";
  const hasHelpTools = canSyllables || canHint;
  const nextStepHint = (pr.transfer_words || []).length > 0
    ? "الخطوة القادمة: كلمات جديدة"
    : pr.kind === "letter_drill" ? "اكتمل تدريب الحروف" : "الخطوة القادمة: إعادة قراءة الجملة";

  const biome = biomeFor(it.confusion, it.practice_mode, activity);
  const bgUrl = gameUrl(chestOpen ? "bg/bg-celebration.png" : biome.bg);
  const mood = chestOpen ? "cheer" : speaking ? "listen" : okAns ? "cheer" : wrong.length ? "encourage" : "idle";
  const hasOwnSolvedChip = okAns && [
    "sun_moon", "tanween_check", "shadda_split", "hamza_seat", "ta_ha_check", "allograph_match", "syllable_count",
  ].includes(activity);

  const onTapWord = () => {
    playSfx("ui_tap");
    sayTarget(0.82, false);
  };

  return (
    <Chrome name={name} lock={lock} steps="تمارين نبرة">
      <div
        class={`nb-world-frame ${chestOpen ? "celebrate" : ""}`}
        style={`--nb-bg: url(${bgUrl})`}
        data-game="nabrah-bridge"
        data-mode={chestOpen ? "bridge_complete" : activity}
      >
        <BridgeStage
          total={rounds.length}
          activeIdx={i}
          solvedMap={solvedMap}
          trying={wrong.length > 0 && !okAns}
          finished={chestOpen}
          leaping={leaping}
          mood={mood}
          muted={muted}
          onToggleMute={toggleMute}
          onTapBird={() => { playSfx("bird_hop"); sayTarget(0.85, false); }}
        />

        {chestOpen ? (
          <div class="nb-play-board nb-chest-climax" data-sec="bridge-chest">
            <img src={gameUrl("rewards/treasure-chest-open.svg")} alt="" width="116" height="108" class="nb-chest-pop" />
            <h2 class="nb-climax-title">أحسنت، اكتمل التدريب</h2>
            <div class="muted">{nextStepHint}</div>
            <div class="row" style="justify-content:center;gap:12px;margin-top:4px">
              <button type="button" class="btn g lg nb-next-btn" onClick={handleNext}>
                <span>متابعة</span>
                <Icon n="next" s={18} />
              </button>
            </div>
          </div>
        ) : (
          <div class="nb-play-board">
            <div class="nb-board-top">
              <div class="nb-act-prompt">
                {round.isReview ? `مراجعة · ${actMeta.prompt}` : actMeta.prompt}
              </div>

              <div class="nb-tools-row">
                <button
                  type="button"
                  class={`btn sm nb-pill-btn listen ${speaking ? "speaking" : ""}`}
                  onClick={() => { playSfx("ui_tap"); sayTarget(0.85, false); }}
                  aria-label="اسمع"
                >
                  <Icon n="spk" s={16} />
                  <span>اسمع</span>
                </button>

                <button
                  type="button"
                  class="btn sm nb-pill-btn"
                  onClick={() => { playSfx("ui_tap"); sayTarget(0.62, false); }}
                  aria-label="اسمع ببطء"
                >
                  <span>بطيء</span>
                </button>

                {canTrace && (
                  <button
                    type="button"
                    class={`btn sm nb-pill-btn ${showTrace ? "sel" : ""}`}
                    onClick={() => { playSfx("ui_tap"); setShowTrace((v) => !v); }}
                    aria-pressed={showTrace}
                    data-act="toggle-trace"
                  >
                    <Icon n="pencil" s={15} />
                    <span>تتبّع الحرف</span>
                  </button>
                )}

                {hasHelpTools && (
                  <button
                    type="button"
                    class={`btn sm nb-pill-btn ${showHelp ? "sel" : ""}`}
                    onClick={() => { playSfx("ui_tap"); setShowHelp((v) => !v); }}
                    aria-expanded={showHelp}
                    data-act="toggle-help"
                  >
                    <span>مساعدة</span>
                  </button>
                )}
              </div>
            </div>

            {showHelp && hasHelpTools && (
              <div class="nb-help-tray" role="group" aria-label="أدوات المساعدة">
                {canSyllables && (
                  <button
                    type="button"
                    class={`btn sm ${showSyl ? "sel" : ""}`}
                    onClick={() => { playSfx("hint_open"); setShowSyl((v) => !v); }}
                    aria-pressed={showSyl}
                  >
                    <span>المقاطع</span>
                  </button>
                )}
                {canHint && (
                  <button
                    type="button"
                    class={`btn sm ${showHint ? "sel" : ""}`}
                    onClick={() => {
                      playSfx("hint_open");
                      const next = !showHint;
                      setShowHint(next);
                      if (next && hintMsg) speakWord(hintMsg, { rate: 0.88 });
                    }}
                    aria-pressed={showHint}
                  >
                    <span>تلميح</span>
                  </button>
                )}
              </div>
            )}

            {activity === "phoneme_spotter" ? (
              <PhonemeSpotterBoard
                item={it}
                okAns={okAns}
                wrong={wrong}
                onPick={handleChoicePick}
              />
            ) : activity === "syllable_builder" ? (
              <SyllableBuilderBoard
                item={it}
                okAns={okAns}
                onSolve={(chosen, firstTry) => markSolved(chosen, firstTry, false)}
                onMiss={handleSyllableMiss}
              />
            ) : activity === "sun_moon" ? (
              <SunMoonBoard
                item={it}
                okAns={okAns}
                wrong={wrong}
                onPick={handleChoicePick}
                onSpeak={onTapWord}
              />
            ) : activity === "tanween_check" ? (
              <TanweenBoard
                item={it}
                okAns={okAns}
                wrong={wrong}
                onPick={handleChoicePick}
                onSpeak={onTapWord}
              />
            ) : activity === "shadda_split" || activity === "sukun_coda" ? (
              <ShaddaSukunBoard
                item={it}
                mode={activity}
                okAns={okAns}
                wrong={wrong}
                onPick={handleChoicePick}
                onSpeak={onTapWord}
              />
            ) : activity === "allograph_match" ? (
              <AllographBoard
                item={it}
                okAns={okAns}
                wrong={wrong}
                onPick={handleChoicePick}
                onSpeak={onTapWord}
              />
            ) : activity === "transposition_swap" ? (
              <TranspositionSwapBoard
                item={it}
                okAns={okAns}
                onSolve={(chosen, firstTry) => markSolved(chosen, firstTry, false)}
                onMiss={handleSyllableMiss}
                onSpeak={onTapWord}
              />
            ) : activity === "syllable_count" ? (
              <SyllableCountBoard
                item={it}
                okAns={okAns}
                wrong={wrong}
                onPick={handleChoicePick}
                onSpeak={onTapWord}
              />
            ) : activity === "rhyme_odd" ? (
              <RhymeOddBoard
                item={it}
                okAns={okAns}
                wrong={wrong}
                onPick={handleChoicePick}
              />
            ) : activity === "hamza_seat" ? (
              <HamzaSeatBoard
                item={it}
                okAns={okAns}
                wrong={wrong}
                onPick={handleChoicePick}
                onSpeak={onTapWord}
              />
            ) : activity === "ta_ha_check" ? (
              <TaHaBoard
                item={it}
                okAns={okAns}
                wrong={wrong}
                onPick={handleChoicePick}
                onSpeak={onTapWord}
              />
            ) : (
              <>
                <WordStageCard
                  item={it}
                  activity={activity}
                  cfg={cfg}
                  data={gData}
                  okAns={okAns}
                  previewOpt={previewOpt}
                  showSyllables={showSyl}
                  onPickOption={handleChoicePick}
                  onPreviewOpt={setPreviewOpt}
                  onSpeak={onTapWord}
                />

                <OptionDeck
                  cfg={cfg}
                  activity={activity}
                  okAns={okAns}
                  wrong={wrong}
                  onPick={handleChoicePick}
                  onHoverOpt={setPreviewOpt}
                />
              </>
            )}

            {showHint && !okAns && hintMsg && (
              <button
                type="button"
                class="nb-hint-strip"
                role="status"
                onClick={() => speakWord(hintMsg, { rate: 0.88 })}
              >
                <span>{hintMsg}</span>
              </button>
            )}

            {showTrace && canTrace && (
              <div class="nb-trace-overlay" onClick={(e) => { if (e.target === e.currentTarget) setShowTrace(false); }}>
                <TraceCanvas letter={traceChar} onClose={() => setShowTrace(false)} />
              </div>
            )}

            <div class="nb-foot-zone">
              {!hasOwnSolvedChip && (
                <div class={`nb-feedback ${okAns ? "ok" : wrong.length ? "try" : ""}`} role="status">
                  {feedback}
                </div>
              )}

              {okAns && cfg.kind === "letter_probe" && (it.unseen_words || []).length > 0 && (
                <div class="nb-examples-row">
                  <span class="muted">أمثلة:</span>
                  {it.unseen_words.map((w) => {
                    const ev = lookupVocabWord(gData, w);
                    return (
                      <button
                        type="button"
                        key={w}
                        class="btn sm nb-ex-btn"
                        onClick={() => { playSfx("ui_tap"); speakWord(w); }}
                      >
                        {ev && ev.svg && <img src={gameUrl(ev.svg)} alt="" width="20" height="20" />}
                        <span>{w}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {okAns && (
                <button type="button" class="btn g lg nb-next-btn" onClick={handleNext}>
                  <span>التالي</span>
                  <Icon n="next" s={18} />
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </Chrome>
  );
}
