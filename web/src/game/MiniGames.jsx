// Specialized dyslexia-friendly Arabic multisensory mini-game boards for Nabrah Bridge.
// Includes: Tactile Dot-Constructor, Phonemic Awareness («أين الصوت؟»), Active RTL Syllable Assembly
// («ركّب المقاطع»), Vowel Scale, No-Spoiler Morphology Train, and Anti-Guessing Phrase Fluency!
import { useEffect, useMemo, useState } from "preact/hooks";
import {
  LETTER_DOT_SPEC,
  allOptionsShareRasm,
  anchorsForLetter,
  gameUrl,
  lookupRasmGlyph,
  stripArabic,
} from "./assets.js";
import { phonemePositionOf, scrambleSyllables } from "./planner.js";
import { playSfx, speakWord } from "./sfx.js";

function matchOptionByDots(options, pos, dots) {
  return (options || []).find((o) => {
    const b = stripArabic(o)[0] || "";
    const spec = LETTER_DOT_SPEC[b];
    if (!spec) return false;
    return spec.dots === dots && (dots === 0 || spec.pos === pos);
  }) || "";
}

// 1) Interactive Tactile Dot-Constructor Canvas on authentic IBM Plex Sans Arabic positional Rasm
export function RasmDotBuilder({ data, letter, form = "isolated", options = [], previewLetter = "", solved = false, onPickOption, onPreviewOpt }) {
  const glyph = lookupRasmGlyph(data, letter, form);
  const [placed, setPlaced] = useState({ pos: "none", dots: 0 });

  useEffect(() => { setPlaced({ pos: "none", dots: 0 }); }, [letter, form]);
  if (!glyph) return null;

  const zoneOptions = { above: [], below: [], middle: [] };
  let hasZeroOpt = false;
  (options || []).forEach((o) => {
    const b = stripArabic(o)[0] || "";
    const sp = LETTER_DOT_SPEC[b];
    if (!sp) return;
    if (sp.dots === 0) hasZeroOpt = true;
    else if (zoneOptions[sp.pos]) zoneOptions[sp.pos].push(sp.dots);
  });

  const cycleZone = (pos) => {
    if (solved) return;
    const allowed = [...new Set(zoneOptions[pos])].sort((a, b) => a - b);
    if (!allowed.length) return;
    playSfx("dot_place");
    const nextDots = placed.pos !== pos
      ? allowed[0]
      : (allowed.find((d) => d > placed.dots) ?? (hasZeroOpt ? 0 : allowed[0]));
    const nextPos = nextDots === 0 ? "none" : pos;
    setPlaced({ pos: nextPos, dots: nextDots });
    if (onPreviewOpt) onPreviewOpt(matchOptionByDots(options, nextPos, nextDots));
  };

  const shownChar = solved ? letter : (previewLetter || matchOptionByDots(options, placed.pos, placed.dots));
  const anchors = shownChar
    ? anchorsForLetter(glyph, shownChar)
    : (placed.dots > 0 ? (glyph.anchors[`${placed.pos}_${placed.dots}`] || []) : []);

  const builtMatch = !solved ? matchOptionByDots(options, placed.pos, placed.dots) : "";
  const canTapAbove = !solved && zoneOptions.above.length > 0;
  const canTapBelow = !solved && zoneOptions.below.length > 0;
  const canTapMiddle = !solved && zoneOptions.middle.length > 0;

  return (
    <div class={`nb-rasm-builder ${solved ? "solved" : ""}`}>
      {canTapAbove && (
        <button
          type="button"
          class={`nb-dot-zone top ${placed.pos === "above" ? "has" : ""}`}
          onClick={() => cycleZone("above")}
          aria-label="ضع نقطة فوق الحرف"
        >
          <img src={gameUrl("minigames/dot-gem.png")} alt="" width="16" height="16" />
          <span>فوق</span>
        </button>
      )}

      <div
        class={`nb-rasm-box ${solved ? "solved" : ""} ${canTapMiddle ? "clickable" : ""}`}
        onClick={() => { if (canTapMiddle) cycleZone("middle"); else if (canTapAbove && !canTapBelow) cycleZone("above"); }}
        title={!solved ? "انقر لوضع النقاط" : undefined}
      >
        <svg viewBox="0 0 240 240" class="nb-rasm-svg">
          <image href={gameUrl(glyph.svg)} x="0" y="0" width="240" height="240" />
          {!solved && anchors.length === 0 && (canTapAbove || canTapBelow || canTapMiddle) && (
            <circle cx="120" cy={canTapMiddle ? 136 : canTapAbove ? 64 : 182} r="14" fill="none" stroke="#9A6CE0" stroke-width="3" stroke-dasharray="5 5" opacity=".55" />
          )}
          {anchors.map(([cx, cy], idx) => (
            <g key={idx} class="nb-dot-pearl">
              <image href={gameUrl("minigames/dot-gem.png")} x={cx - 17} y={cy - 17} width="34" height="34" />
            </g>
          ))}
        </svg>
      </div>

      {canTapBelow && (
        <button
          type="button"
          class={`nb-dot-zone bot ${placed.pos === "below" ? "has" : ""}`}
          onClick={() => cycleZone("below")}
          aria-label="ضع نقطة تحت الحرف"
        >
          <img src={gameUrl("minigames/dot-gem.png")} alt="" width="16" height="16" />
          <span>تحت</span>
        </button>
      )}

      {builtMatch && onPickOption && (
        <button type="button" class="nb-dot-confirm" onClick={() => onPickOption(builtMatch)}>
          جرّب «{builtMatch}»
        </button>
      )}
    </div>
  );
}

// 2) Phonemic Awareness Mini-Game («أين الصوت؟» — Strongest evidence-based predictor of Arabic reading growth!)
// Child listens to the focus phoneme + whole word, then chooses Beginning / Middle / End on an RTL 3-slot bar.
const PHONEME_ZONES = [
  { key: "start", label: "أول الكلمة", dots: [true, false, false] },
  { key: "middle", label: "وسط الكلمة", dots: [false, true, false] },
  { key: "end", label: "آخر الكلمة", dots: [false, false, true] },
];

export function PhonemeSpotterBoard({ item, vocabEntry, okAns, wrong, onPick }) {
  const expectedPos = phonemePositionOf(item.target, item.focus_index);
  const focusCh = item.target_letter || stripArabic(item.target)[0] || "";

  return (
    <div class="nb-special-board" data-activity="phoneme_spotter">
      <div class="nb-phoneme-head">
        <button
          type="button"
          class="nb-sound-badge"
          onClick={() => { playSfx("ui_tap"); speakWord(focusCh, { rate: 0.72 }); }}
          title="اسمع الصوت المستهدف"
        >
          <span class="nb-sound-letter">{focusCh}</span>
          <span class="nb-sound-sub">أين تسمع هذا الصوت؟</span>
        </button>
        {okAns && vocabEntry && vocabEntry.svg && (
          <div class="nb-vocab-pic nb-semantic-pop">
            <img src={gameUrl(vocabEntry.svg)} alt="" class="nb-vocab-img" />
          </div>
        )}
      </div>

      {/* Before solving: calm auditory 3-part bar (no written spoiler!). After solving: full vocalized word! */}
      {okAns ? (
        <div class="drill-word nb-card-word solved">{item.target_display || item.target}</div>
      ) : (
        <div class="nb-audio-word-bar" aria-hidden="true" dir="rtl">
          <span class="nb-seg-pill">1</span>
          <span class="nb-seg-pill">2</span>
          <span class="nb-seg-pill">3</span>
        </div>
      )}

      <div class="nb-opt-row" dir="rtl" role="group" aria-label="موضع الصوت">
        {PHONEME_ZONES.map((z) => {
          const isRight = okAns && z.key === expectedPos;
          const isWrong = wrong.includes(z.key);
          return (
            <button
              key={z.key}
              type="button"
              class={`opt nb-opt nb-pos-opt ${isRight ? "right" : ""} ${isWrong ? "soft" : ""}`}
              disabled={okAns || isWrong}
              onClick={() => onPick(z.key)}
            >
              <span class="nb-pos-dots" dir="rtl" aria-hidden="true">
                {z.dots.map((on, idx) => <i key={idx} class={on ? "on" : ""} />)}
              </span>
              <span class="nb-pos-lbl">{z.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// 3) Active RTL Syllable Synthesis («ركّب المقاطع» — real constructive word blending, NOT 3-button recognition!)
// Child taps scrambled connected Arabic syllable stepping stones in exact right-to-left order to construct the word.
export function SyllableBuilderBoard({ item, vocabEntry, okAns, onSolve, onMiss }) {
  const chunks = item.syllable_chunks || [];
  const scrambled = useMemo(() => scrambleSyllables(chunks, `${item.item_id}:${item.target}`), [item]);
  const [built, setBuilt] = useState([]);
  const [shakeId, setShakeId] = useState("");
  const [wrongIds, setWrongIds] = useState([]);
  const [missCount, setMissCount] = useState(0);

  useEffect(() => {
    setBuilt([]);
    setShakeId("");
    setWrongIds([]);
    setMissCount(0);
  }, [item]);

  const nextOrder = built.length;

  const tapTile = (tile) => {
    if (okAns || built.some((b) => b.id === tile.id) || wrongIds.includes(tile.id)) return;
    if (tile.order === nextOrder) {
      playSfx("syllable_beat");
      speakWord(tile.text.replace(/\u0640/g, ""), { rate: 0.78 });
      const nextBuilt = [...built, tile];
      setBuilt(nextBuilt);
      setShakeId("");
      setWrongIds([]);
      if (nextBuilt.length >= chunks.length) {
        onSolve(item.target, missCount === 0);
      }
    } else {
      playSfx("try_again_soft");
      setShakeId(tile.id);
      setWrongIds((prev) => (prev.includes(tile.id) ? prev : [...prev, tile.id]));
      const nextMiss = missCount + 1;
      setMissCount(nextMiss);
      onMiss(tile.text, nextMiss);
      setTimeout(() => setShakeId(""), 460);
    }
  };

  return (
    <div class="nb-special-board" data-activity="syllable_builder">
      {/* Assembly Tray: shows glowing RTL slots filling up as the child builds the word! */}
      <div class="nb-build-header">
        <img src={gameUrl("minigames/sound-drum.svg")} alt="" class="nb-prop-ico" />
        {okAns ? (
          <div class="drill-word nb-card-word solved">{item.target_display || item.target}</div>
        ) : (
          <div class="nb-assembly-tray" dir="rtl" aria-label="منصة تركيب المقاطع">
            {chunks.map((_, idx) => {
              const placed = built[idx];
              const isCurrent = idx === nextOrder;
              return (
                <span key={idx} class={`nb-slot-box ${placed ? "filled" : ""} ${isCurrent ? "cur" : ""}`}>
                  {placed ? placed.text : (idx + 1)}
                </span>
              );
            })}
          </div>
        )}
        {/* Anti-guessing: picture pops in AFTER the child synthesizes the word! */}
        {okAns && vocabEntry && vocabEntry.svg && (
          <div class="nb-vocab-pic nb-semantic-pop">
            <img src={gameUrl(vocabEntry.svg)} alt="" class="nb-vocab-img" />
          </div>
        )}
      </div>

      {/* Scrambled syllable stepping stones (each carries `.opt` for seamless touch, keyboard & E2E parity) */}
      <div class="nb-opt-row nb-syl-deck" dir="rtl" role="group" aria-label="مقاطع للتركيب">
        {scrambled.map((tile) => {
          const used = okAns || built.some((b) => b.id === tile.id);
          const isWrongForSlot = !used && wrongIds.includes(tile.id);
          const isShaking = shakeId === tile.id;
          const hintNext = !okAns && missCount >= 1 && tile.order === nextOrder;
          return (
            <button
              key={tile.id}
              type="button"
              class={`opt nb-opt nb-syl-opt ${used ? "right" : ""} ${isShaking || isWrongForSlot ? "soft" : ""} ${hintNext ? "hint-glow" : ""}`}
              disabled={used || isWrongForSlot}
              onClick={() => tapTile(tile)}
            >
              <img
                src={gameUrl(used ? "bridge/step-stone-lit.svg" : "bridge/step-stone.png")}
                alt=""
                class="nb-opt-stone-ico"
                aria-hidden="true"
              />
              <span class="nb-opt-label">{tile.text}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// Visual short vs long vowel wave indicator inside vowel contrast buttons
function VowelWaveBadge({ text }) {
  const bare = stripArabic(text);
  const isLong = bare.length >= 2 || String(text || "").includes("ّ");
  return (
    <img
      src={gameUrl(isLong ? "minigames/vowel-wave-long.svg" : "minigames/vowel-wave-short.svg")}
      alt=""
      class="nb-wave-ico"
      aria-hidden="true"
    />
  );
}

// On-demand Syllable Breakdown Scaffolding Ribbon (opened via «المقاطع» button)
export function SyllableScaffoldRibbon({ chunks }) {
  const [lit, setLit] = useState({});
  useEffect(() => { setLit({}); }, [chunks]);
  if (!chunks || chunks.length < 2) return null;

  return (
    <div class="nb-syl-bar" role="group" aria-label="تقطيع صوتي مساعد">
      <div class="nb-syl-stones" dir="rtl">
        {chunks.map((ch, idx) => (
          <button
            type="button"
            key={`${ch}-${idx}`}
            class={`nb-syl-stone ${lit[idx] ? "lit" : ""}`}
            onClick={() => {
              playSfx("syllable_beat");
              setLit((prev) => ({ ...prev, [idx]: true }));
              speakWord(ch.replace(/\u0640/g, ""), { rate: 0.78 });
            }}
          >
            <img
              src={gameUrl(lit[idx] ? "bridge/step-stone-lit.svg" : "bridge/step-stone.png")}
              alt=""
              class="nb-stone-bg"
              aria-hidden="true"
            />
            <span class="nb-syl-txt">{ch}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// No-Spoiler Word Train for morphological_structure (morph_train)
export function MorphTrainRibbon({ segments, solved }) {
  if (!segments || segments.length < 2) return null;
  const hasAffix = segments.some((s) => s.role === "prefix" || s.role === "suffix");

  return (
    <div class={`nb-train-row ${solved ? "coupled" : ""}`} dir="rtl" aria-label="قطار المقاطع">
      <img src={gameUrl("minigames/word-train-engine.svg")} alt="" class="nb-train-eng" />
      {segments.map((seg, idx) => {
        const isAffix = seg.role === "prefix" || seg.role === "suffix";
        const masked = !solved && (hasAffix ? !isAffix : idx > 0);
        return (
          <button
            type="button"
            key={idx}
            class={`nb-train-car ${solved ? "lit" : ""} ${masked ? "mystery" : ""} role-${seg.role || "syllable"}`}
            onClick={() => {
              playSfx("rtl_swipe");
              if (!masked) speakWord(seg.text || seg.bare, { rate: 0.78 });
            }}
          >
            <span class="nb-car-txt">{masked ? "؟" : (seg.display_chip || seg.text)}</span>
          </button>
        );
      })}
    </div>
  );
}

// Render either the connected 2-3 word Begeny Phrase (`phrase_context`) or full sentence with exact gap matching
// (handles Arabic tanween-fath trailing Alif e.g. مصباحا vs مصباح, definite Al-, and attached waw/ba prefixes).
function matchesArabicTarget(word, bareTarget) {
  const b = stripArabic(word);
  if (!b || !bareTarget) return false;
  if (b === bareTarget || b === `${bareTarget}ا` || `${b}ا` === bareTarget) return true;
  if (b.startsWith("ال") && (b.slice(2) === bareTarget || b.slice(2) === `${bareTarget}ا`)) return true;
  if (bareTarget.startsWith("ال") && b === bareTarget.slice(2)) return true;
  return false;
}

function PhraseGapDisplay({ item, okAns }) {
  const bareTarget = stripArabic(item.target);
  const phraseWords = (item.phrase_context || "").split(/\s+/).filter(Boolean);
  const phraseGap = phraseWords.findIndex((w) => matchesArabicTarget(w, bareTarget));

  const usePhrase = phraseWords.length >= 2 && phraseGap >= 0;
  const words = usePhrase ? phraseWords : (item.sentence || "").split(/\s+/).filter(Boolean);
  let gapIdx = usePhrase ? phraseGap : words.findIndex((w) => matchesArabicTarget(w, bareTarget));
  if (gapIdx < 0) gapIdx = item.sentence_word_index;

  return (
    <div class={`drill-word sent nb-card-word ${okAns ? "solved" : ""}`}>
      {words.map((w, k) => (
        k === gapIdx
          ? (okAns ? <b key={k} class="nb-solved-hi">{item.target_display || w} </b> : <span key={k} class="gap-pill">؟</span>)
          : <span key={k}>{w} </span>
      ))}
    </div>
  );
}

// Main Word / Prompt Stage for choice-based activities (dot_builder, letter_cloze, vowel_balance, morph_train, phrase_bridge, letter_contrast/vowel)
export function WordStageCard({ item, activity, cfg, data, vocabEntry, okAns, previewOpt, showSyllables, onPickOption, onPreviewOpt, onSpeak }) {
  const rasmForm = (item.dot_info && item.dot_info.form) || "isolated";
  const rasmLetter = item.target_letter || item.target;
  const hasRasm = (activity === "dot_builder" || activity === "letter_contrast")
    && allOptionsShareRasm(rasmLetter, cfg.opts, rasmForm);

  // Science-of-Reading Anti-Guessing Rule:
  // On whole-word selection (`phrase_bridge`, `morph_train`), HIDE the vocab picture until solved
  // so the child decodes Arabic letters first, then enjoys the semantic confirmation picture!
  // On single-letter / vowel cloze, showing the picture clarifies the spoken word without revealing spelling.
  const isWholeWordChoice = activity === "phrase_bridge" || activity === "morph_train";
  const showVocabPic = !!(vocabEntry && vocabEntry.svg && (!isWholeWordChoice || okAns));

  return (
    <div class={`nb-word-stage ${okAns ? "solved" : ""}`}>
      {showVocabPic && (
        <div class={`nb-vocab-pic ${isWholeWordChoice && okAns ? "nb-semantic-pop" : ""}`} title={vocabEntry.vocalized}>
          <img src={gameUrl(vocabEntry.svg)} alt="" class="nb-vocab-img" />
        </div>
      )}

      {activity === "vowel_balance" && (
        <img src={gameUrl("minigames/vowel-scale-beam.svg")} alt="" class="nb-corner-prop" aria-hidden="true" />
      )}

      {item.left_end_focus && !okAns && activity === "phrase_bridge" && (
        <img src={gameUrl("minigames/magnifier-focus.svg")} alt="" class="nb-corner-prop" aria-hidden="true" />
      )}

      {activity === "position_match" && !okAns && (
        <img src={gameUrl("minigames/swap-arrows.svg")} alt="" class="nb-corner-prop" aria-hidden="true" />
      )}

      <div class="nb-word-core">
        {cfg.kind === "letter_probe" ? (
          <div class="nb-probe-wrap">
            {hasRasm && (
              <RasmDotBuilder
                data={data}
                letter={rasmLetter}
                form="isolated"
                options={cfg.opts}
                previewLetter={okAns ? rasmLetter : previewOpt}
                solved={okAns}
                onPickOption={onPickOption}
                onPreviewOpt={onPreviewOpt}
              />
            )}
            <div class={`drill-word nb-card-word ${okAns ? "solved" : ""}`}>
              {okAns ? (item.target_display || item.target) : <span class="nb-probe-prompt">{cfg.prompt}</span>}
            </div>
          </div>
        ) : cfg.stem ? (
          <div class="nb-cloze-wrap">
            {hasRasm && (
              <RasmDotBuilder
                data={data}
                letter={rasmLetter}
                form={rasmForm}
                options={cfg.opts}
                previewLetter={okAns ? rasmLetter : previewOpt}
                solved={okAns}
                onPickOption={onPickOption}
                onPreviewOpt={onPreviewOpt}
              />
            )}
            <button
              type="button"
              class={`drill-word nb-card-word nb-word-tap ${okAns ? "solved" : ""}`}
              onClick={onSpeak}
              title="انقر للسماع"
            >
              {okAns ? (
                item.target_display || item.target
              ) : (
                <>
                  {cfg.stem[0]}
                  <span class={`gap-pill ${previewOpt ? "preview" : ""}`}>{previewOpt || "؟"}</span>
                  {cfg.stem[1]}
                </>
              )}
            </button>
          </div>
        ) : (
          <PhraseGapDisplay item={item} okAns={okAns} />
        )}

        {activity === "morph_train" && <MorphTrainRibbon segments={item.morph_segments} solved={okAns} />}

        {showSyllables && <SyllableScaffoldRibbon chunks={item.syllable_chunks} />}
      </div>
    </div>
  );
}

// Choice buttons row with multisensory visual indicators while preserving `.opt` contract
export function OptionDeck({ cfg, activity, okAns, wrong, onPick, onHoverOpt }) {
  const isVowel = cfg.kind === "vowel" || activity === "vowel_balance" || activity === "letter_vowel";
  const isWord = cfg.kind === "word";

  return (
    <div class="nb-opt-row" role="group" aria-label="الخيارات">
      {cfg.opts.map((o) => {
        const isRight = okAns && o === cfg.answer;
        const isWrong = wrong.includes(o);
        return (
          <button
            key={o}
            type="button"
            class={`opt nb-opt ${isWord ? "word-opt" : ""} ${isRight ? "right" : ""} ${isWrong ? "soft" : ""}`}
            disabled={okAns || isWrong}
            onPointerEnter={() => onHoverOpt && !okAns && !isWrong && onHoverOpt(o)}
            onPointerLeave={() => onHoverOpt && onHoverOpt("")}
            onClick={() => onPick(o)}
          >
            {isVowel && <VowelWaveBadge text={o} />}
            <span class="nb-opt-label">{o}</span>
          </button>
        );
      })}
    </div>
  );
}
