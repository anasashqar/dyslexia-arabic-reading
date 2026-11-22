// Nabrah Bridge («جسر نبرة»): Pedagogically varied Arabic dyslexia-friendly training game.
// Supports 7 distinct multisensory mechanics, spaced retrieval on missed words, anti-guessing semantic reveal,
// oral self-read cue, and optional multi-angle Deep Practice cycle («جولة تعميق»).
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
  plantStageAsset,
} from "./assets.js";
import {
  ACTIVITY_META,
  buildDeepCycleRounds,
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
  SyllableDeleteBoard,
  TaHaBoard,
  TanweenBoard,
  TranspositionSwapBoard,
} from "./ArabicBoards.jsx";
import { TraceCanvas } from "./TraceCanvas.jsx";
import "./game.css";

const SAFE_WORDS = ["اليوم", "هنا", "جميل"];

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
  const [mood, setMood] = useState("listen");
  const [leaping, setLeaping] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [burstKey, setBurstKey] = useState(0);
  const [chestOpen, setChestOpen] = useState(false);
  const [deepDone, setDeepDone] = useState(false);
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
  const leapTimer = useRef(null);

  useEffect(() => {
    preloadCoreSfx();
    loadGameData().then(setGData);
    return () => {
      clearTimeout(leapTimer.current);
      stopVoice();
    };
  }, []);

  useEffect(() => {
    let live = true;
    setPrErr("");
    api(`/api/practice/${sid}?student_id=${s.student}`)
      .then((d) => {
        if (!live) return;
        setPr(d);
        setRounds(buildInitialRounds(d.items || []));
        setI(0);
        setSolvedMap({});
        setChestOpen(false);
        setDeepDone(false);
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
    setMood("listen");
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

  // Keyboard ergonomics for classroom laptops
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
          <img src={gameUrl("mascot/bird-encourage.svg")} alt="" width="128" height="128" />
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
          <img src={gameUrl("mascot/bird-fly.svg")} alt="" width="136" height="116" />
          <div class="muted">نجهّز الجسر…</div>
        </div>
      </Chrome>
    );
  }

  if (!rounds.length || !round || !it) {
    return (
      <Chrome name={name} lock={lock}>
        <div class="calm-board" style="padding:28px 24px">
          <img src={gameUrl("mascot/bird-cheer.svg")} alt="" width="150" height="150" />
          <h2>لا كلمات تحتاج تدريباً</h2>
          <button class="btn g lg" onClick={() => onFinish(pr, [])}>التالي</button>
        </div>
      </Chrome>
    );
  }

  const biome = biomeFor(it.confusion || pr.skill_id, it.practice_mode, activity);
  const vocabEntry = lookupVocabWord(gData, it.target);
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

  // Schedule 1 spaced retrieval round from a complementary Arabic angle if the child missed Attempt 1
  // (capped cleanly to 1 extra review on short sessions so the child stays calm and focused)
  const queueSpacedRetrievalIfNeeded = () => {
    if (round.isReview || round.isDeep || reviewAdded.current.size >= 1 || rounds.length >= 2) return;
    if (reviewAdded.current.has(it.item_id)) return;
    reviewAdded.current.add(it.item_id);
    const rev = buildSpacedReviewRound(it, activity, reviewAdded.current.size);
    setRounds((prev) => [...prev, rev]);
  };

  const markSolved = (chosen, firstTry, isDotSound = false) => {
    setOkAns(true);
    setPreviewOpt(chosen);
    setSolvedMap((m) => ({ ...m, [i]: true }));
    setMood(i + 1 === rounds.length ? "cheer" : "jump");
    setBurstKey((k) => k + 1);
    if (activity === "shadda_split") {
      playSfx("syllable_beat");
      setTimeout(() => playSfx("syllable_beat"), 180);
    } else {
      playSfx(isDotSound ? "dot_place" : "option_select");
    }
    setTimeout(() => playSfx("plank_lit"), 130);
    setTimeout(() => playSfx(i + 1 === rounds.length ? "reward_twinkle" : "plant_grow"), 320);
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
        setMood("encourage");
        playSfx("word_complete");
        setFeedback(pickFeedback(gData, "gentle_reveal", i));
      } else if (w.length === 2) {
        setShowHelp(true);
        setShowHint(true);
        setMood("think");
        playSfx("hint_open");
        if (hintMsg) speakWord(hintMsg, { rate: 0.88 });
        setFeedback(pickFeedback(gData, "gentle_retry_2", i));
      } else {
        setMood("encourage");
        setFeedback(pickFeedback(gData, "gentle_retry_1", i));
      }
    }
  };

  const handleSyllableMiss = (chosenChunk, missCount) => {
    if (missCount === 1) {
      recordTrial(chosenChunk, false);
      queueSpacedRetrievalIfNeeded();
      setMood("encourage");
      setFeedback("ابدأ بالمقطع الأول من اليمين بهدوء");
    } else if (missCount >= 2) {
      setMood("think");
      setFeedback("اتبع المقطع المضيء من اليمين إلى اليسار");
    }
    sayTarget(0.74);
  };

  function handleNext() {
    if (chestOpen) {
      playSfx("card_transition");
      onFinish(pr, trials.current);
      return;
    }
    if (i + 1 >= rounds.length) {
      setLeaping(true);
      setChestOpen(true);
      setMood("cheer");
      playSfx("chest_open");
      setTimeout(() => playSfx("session_complete"), 260);
      clearTimeout(leapTimer.current);
      leapTimer.current = setTimeout(() => setLeaping(false), 540);
    } else {
      setLeaping(true);
      playSfx("bird_hop");
      setI(i + 1);
      clearTimeout(leapTimer.current);
      leapTimer.current = setTimeout(() => setLeaping(false), 520);
    }
  }

  const startDeepCycle = () => {
    const deep = buildDeepCycleRounds(pr.items || []);
    if (!deep.length) return;
    playSfx("bird_hop");
    setDeepDone(true);
    setRounds(deep);
    setI(0);
    setSolvedMap({});
    setChestOpen(false);
    setMood("listen");
  };

  const deepPreview = !deepDone ? buildDeepCycleRounds(pr.items || []) : [];
  const SPECIAL_BOARDS = new Set([
    "phoneme_spotter", "syllable_builder", "sun_moon", "tanween_check",
    "shadda_split", "sukun_coda", "allograph_match", "transposition_swap",
    "syllable_delete", "syllable_count", "rhyme_odd", "hamza_seat", "ta_ha_check",
  ]);
  const canSyllables = (it.syllable_chunks || []).length > 1 && !SPECIAL_BOARDS.has(activity);
  const canTrace = !!traceChar && [
    "dot_builder", "letter_cloze", "letter_contrast", "allograph_match",
    "transposition_swap", "hamza_seat", "ta_ha_check",
  ].includes(activity);
  const canHint = !okAns && !!hintMsg && activity !== "phoneme_spotter" && activity !== "syllable_builder";
  const hasHelpTools = canSyllables || canTrace || canHint;
  const nextStepHint = (pr.transfer_words || []).length > 0
    ? "الخطوة القادمة: كلمات جديدة"
    : pr.kind === "letter_drill" ? "أتممت تدريب الحروف!" : "الخطوة القادمة: اقرأ الجملة مرة ثانية";

  const onTapWord = () => {
    playSfx("ui_tap");
    sayTarget(0.82, false);
  };

  return (
    <Chrome name={name} lock={lock} steps="">
      <div
        class={`nb-world-frame ${chestOpen ? "celebrate" : ""}`}
        style={`--nb-bg: url(${gameUrl(chestOpen ? "bg/bg-celebration.png" : biome.bg)})`}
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
          onTapBird={onTapWord}
        />

        {chestOpen ? (
          <div class="nb-play-board nb-chest-climax" data-sec="bridge-chest">
            <img src={gameUrl("rewards/badge-stars.svg")} alt="" width="172" height="70" class="nb-climax-stars" />
            <div class="nb-reward-trio">
              <img src={gameUrl("rewards/treasure-chest-open.svg")} alt="" width="146" height="134" class="nb-chest-pop" />
              <img src={gameUrl(plantStageAsset(rounds.length, rounds.length))} alt="" width="132" height="132" />
            </div>
            <h2 class="nb-climax-title">أحسنت! عبرت جسر نبرة</h2>
            <div class="muted">{nextStepHint}</div>
            <div class="row" style="justify-content:center;gap:12px">
              <button type="button" class="btn g lg nb-next-btn" onClick={handleNext}>
                <span>التالي</span>
                <img src={gameUrl("ui/icon-next.svg")} alt="" width="20" height="20" />
              </button>
              {deepPreview.length > 0 && (
                <button type="button" class="btn lg nb-deep-btn" onClick={startDeepCycle} data-act="deep-practice">
                  <span>جولة تعميق ({deepPreview.length} أنشطة)</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div class="nb-play-board">
            {burstKey > 0 && okAns && (
              <div class="nb-burst" key={burstKey} aria-hidden="true">
                <img src={gameUrl("rewards/reward-gem.png")} alt="" class="nb-burst-gem" />
                <span class="nb-spark s1" />
                <span class="nb-spark s2" />
                <span class="nb-spark s3" />
              </div>
            )}

            {/* Ultra-short 2-word title + clean 2-button audio bar (1 focus · 1 primary action) */}
            <div class="nb-board-top">
              <div class="nb-act-prompt">
                {round.isReview ? `مراجعة · ${actMeta.prompt}` : actMeta.prompt}
              </div>

              <div class="nb-tools-row">
                <button
                  type="button"
                  class={`btn nb-pill-btn listen ${speaking ? "speaking" : ""}`}
                  onClick={() => { playSfx("ui_tap"); sayTarget(0.85, false); }}
                  aria-label="اسمع"
                >
                  <img src={gameUrl("ui/icon-speaker.svg")} alt="" width="24" height="24" />
                  <span>اسمع</span>
                </button>

                <button
                  type="button"
                  class="btn sm nb-pill-btn"
                  onClick={() => { playSfx("ui_tap"); sayTarget(0.62, false); }}
                  aria-label="اسمع ببطء"
                  title="نطق بطيء وواضح"
                >
                  <span>بطيء</span>
                </button>

                {hasHelpTools && (
                  <button
                    type="button"
                    class={`btn sm nb-pill-btn nb-help-toggle ${showHelp ? "sel" : ""}`}
                    onClick={() => { playSfx("ui_tap"); setShowHelp((v) => !v); }}
                    aria-expanded={showHelp}
                    data-act="toggle-help"
                  >
                    <img src={gameUrl("ui/icon-hint.svg")} alt="" width="18" height="18" />
                    <span>مساعدة</span>
                  </button>
                )}
              </div>
            </div>

            {/* Progressive-disclosure scaffolding tray (only shown when child/teacher taps «مساعدة») */}
            {showHelp && hasHelpTools && (
              <div class="nb-help-tray" role="group" aria-label="أدوات المساعدة">
                {canSyllables && (
                  <button
                    type="button"
                    class={`btn sm nb-pill-btn ${showSyl ? "sel" : ""}`}
                    onClick={() => { playSfx("hint_open"); setShowSyl((v) => !v); }}
                    aria-pressed={showSyl}
                  >
                    <img src={gameUrl("ui/icon-syllables.svg")} alt="" width="18" height="18" />
                    <span>المقاطع</span>
                  </button>
                )}
                {canTrace && (
                  <button
                    type="button"
                    class={`btn sm nb-pill-btn ${showTrace ? "sel" : ""}`}
                    onClick={() => { playSfx("ui_tap"); setShowTrace((v) => !v); }}
                    aria-pressed={showTrace}
                    data-act="toggle-trace"
                  >
                    <span>تتبّع بالإصبع</span>
                  </button>
                )}
                {canHint && (
                  <button
                    type="button"
                    class={`btn sm nb-pill-btn ${showHint ? "sel" : ""}`}
                    onClick={() => {
                      playSfx("hint_open");
                      const next = !showHint;
                      setShowHint(next);
                      setMood("think");
                      if (next && hintMsg) speakWord(hintMsg, { rate: 0.88 });
                    }}
                    aria-pressed={showHint}
                  >
                    <img src={gameUrl("ui/icon-hint.svg")} alt="" width="18" height="18" />
                    <span>تلميح صوتي</span>
                  </button>
                )}
              </div>
            )}

            {/* Dispatch to the round's genuinely distinct peer-reviewed Arabic mechanic */}
            {activity === "phoneme_spotter" ? (
              <PhonemeSpotterBoard
                item={it}
                vocabEntry={vocabEntry}
                okAns={okAns}
                wrong={wrong}
                onPick={handleChoicePick}
              />
            ) : activity === "syllable_builder" ? (
              <SyllableBuilderBoard
                item={it}
                vocabEntry={vocabEntry}
                okAns={okAns}
                onSolve={(chosen, firstTry) => markSolved(chosen, firstTry, false)}
                onMiss={handleSyllableMiss}
              />
            ) : activity === "sun_moon" ? (
              <SunMoonBoard
                item={it}
                vocabEntry={vocabEntry}
                okAns={okAns}
                wrong={wrong}
                onPick={handleChoicePick}
                onSpeak={onTapWord}
              />
            ) : activity === "tanween_check" ? (
              <TanweenBoard
                item={it}
                vocabEntry={vocabEntry}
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
            ) : activity === "syllable_delete" ? (
              <SyllableDeleteBoard
                item={it}
                okAns={okAns}
                wrong={wrong}
                onPick={handleChoicePick}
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
                vocabEntry={vocabEntry}
                okAns={okAns}
                wrong={wrong}
                onPick={handleChoicePick}
                onSpeak={onTapWord}
              />
            ) : activity === "ta_ha_check" ? (
              <TaHaBoard
                item={it}
                vocabEntry={vocabEntry}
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
                  vocabEntry={vocabEntry}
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
                title="انقر لإعادة سماع التلميح"
              >
                <img src={gameUrl("ui/icon-hint.svg")} alt="" width="18" height="18" />
                <span>{hintMsg}</span>
              </button>
            )}

            {/* Overlay HVAM Finger-Tracing Drawer (zero layout shift — never pushes word card off-screen!) */}
            {showTrace && canTrace && (
              <div class="nb-trace-overlay" onClick={(e) => { if (e.target === e.currentTarget) setShowTrace(false); }}>
                <TraceCanvas letter={traceChar} onClose={() => setShowTrace(false)} />
              </div>
            )}

            <div class="nb-foot-zone">
              <div class={`nb-feedback ${okAns ? "ok" : wrong.length ? "try" : ""}`} role="status">
                {feedback}
              </div>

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
                        {ev && ev.svg && <img src={gameUrl(ev.svg)} alt="" width="22" height="22" />}
                        <span>{w}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Oral Articulation & Connected Phrase Consolidation (Production Effect!) */}
              {okAns && (it.phrase_context || it.sentence) && (
                <div class="nb-sentence-reveal">
                  <button
                    type="button"
                    class="btn sm ico"
                    onClick={() => speakWord(it.phrase_context || it.sentence, { rate: 0.82 })}
                    aria-label="اسمع العبارة"
                    title="اسمع العبارة"
                  >
                    <Icon n="spk" s={16} />
                  </button>
                  <span class="nb-read-aloud-tag">اقرأها بصوتك:</span>
                  <span>{it.phrase_context || it.sentence}</span>
                </div>
              )}

              {okAns && (
                <button type="button" class="btn g lg nb-next-btn" onClick={handleNext}>
                  <span>التالي</span>
                  <img src={gameUrl("ui/icon-next.svg")} alt="" width="20" height="20" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </Chrome>
  );
}
