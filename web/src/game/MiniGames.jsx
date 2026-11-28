// Calm BDA-compliant Arabic multisensory mini-game boards for Nabrah Bridge.
// Preserves authentic Arabic cursive joining (no broken letter boxes on preview) and eliminates visual clutter.
import { useEffect, useMemo, useState } from "preact/hooks";
import {
  LETTER_DOT_SPEC,
  allOptionsShareRasm,
  anchorsForLetter,
  gameUrl,
  lookupRasmGlyph,
  stripArabic,
} from "./assets.js";
import { joinPreviewWord } from "./arabic_guard.js";
import { phonemePositionsOf, scrambleSyllables } from "./planner.js";
import { playSfx, speakWord } from "./sfx.js";

function matchOptionByDots(options, pos, dots) {
  return (options || []).find((o) => {
    const b = stripArabic(o)[0] || "";
    const spec = LETTER_DOT_SPEC[b];
    if (!spec) return false;
    return spec.dots === dots && (dots === 0 || spec.pos === pos);
  }) || "";
}

// 1) Interactive Tactile Dot-Constructor on authentic IBM Plex Sans Arabic positional Rasm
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
          {anchors.map(([cx, cy], idx) => (
            <circle key={idx} cx={cx} cy={cy} r="13" fill="#4c2389" />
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
          <span>تحت</span>
        </button>
      )}

      {builtMatch && onPickOption && (
        <button type="button" class="nb-dot-confirm" onClick={() => onPickOption(builtMatch)}>
          اعتمد «{builtMatch}»
        </button>
      )}
    </div>
  );
}

// 2) Phonemic Awareness («أين الصوت؟»)
const PHONEME_ZONES = [
  { key: "start", label: "أول الكلمة", dots: [true, false, false] },
  { key: "middle", label: "وسط الكلمة", dots: [false, true, false] },
  { key: "end", label: "آخر الكلمة", dots: [false, false, true] },
];

export function PhonemeSpotterBoard({ item, okAns, wrong, onPick }) {
  const focusCh = item.target_letter || stripArabic(item.target)[0] || "";
  const expectedPositions = phonemePositionsOf(item.target, item.focus_index, focusCh);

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
      </div>

      {okAns && (
        <div class="drill-word nb-card-word solved">{item.target_display || item.target}</div>
      )}

      <div class="nb-opt-row" dir="rtl" role="group" aria-label="موضع الصوت">
        {PHONEME_ZONES.map((z) => {
          const isRight = okAns && expectedPositions.includes(z.key);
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

// 3) Active RTL Syllable Synthesis («ركّب المقاطع»)
export function SyllableBuilderBoard({ item, okAns, onSolve, onMiss }) {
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
      speakWord(tile.text, { rate: 0.78 });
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
      <div class="nb-build-header">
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
      </div>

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
              <span class="nb-opt-label">{tile.text}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// On-demand Syllable Breakdown Scaffolding Ribbon (clean text pills, no background rocks)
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
            class={`btn sm ${lit[idx] ? "sel" : ""}`}
            onClick={() => {
              playSfx("syllable_beat");
              setLit((prev) => ({ ...prev, [idx]: true }));
              speakWord(ch, { rate: 0.78 });
            }}
          >
            <span style="font-size:1.15rem;font-weight:700">{ch}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function MorphTrainRibbon({ segments, solved }) {
  const hasAffix = Array.isArray(segments) && segments.some((s) => s.role === "prefix" || s.role === "suffix");
  if (!hasAffix || segments.length < 2) return null;

  return (
    <div class={`nb-train-row ${solved ? "coupled" : ""}`} dir="rtl" aria-label="أجزاء الكلمة">
      {segments.map((seg, idx) => {
        const isAffix = seg.role === "prefix" || seg.role === "suffix";
        const masked = !solved && !isAffix;
        return (
          <button
            type="button"
            key={idx}
            class={`nb-train-car ${solved ? "lit" : ""} ${masked ? "mystery" : ""} role-${seg.role || "syllable"}`}
            onClick={() => {
              playSfx("ui_tap");
              if (!masked) speakWord(seg.text || seg.bare, { rate: 0.78 });
            }}
          >
            <span class="nb-car-txt">{masked ? "…" : (seg.display_chip || seg.text)}</span>
          </button>
        );
      })}
    </div>
  );
}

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
          ? (okAns ? <b key={k} class="nb-solved-hi">{w} </b> : <span key={k} class="gap-pill">؟</span>)
          : <span key={k}>{w} </span>
      ))}
    </div>
  );
}

// Main Word Stage: preserves unbroken cursive Arabic when previewing a candidate letter
export function WordStageCard({ item, activity, cfg, data, okAns, previewOpt, showSyllables, onPickOption, onPreviewOpt, onSpeak }) {
  const rasmForm = (item.dot_info && item.dot_info.form) || "isolated";
  const rasmLetter = item.target_letter || item.target;
  const hasRasm = (activity === "dot_builder" || activity === "letter_contrast")
    && allOptionsShareRasm(rasmLetter, cfg.opts, rasmForm);

  const joinedPreview = (!okAns && previewOpt && cfg.kind === "letter")
    ? joinPreviewWord(item.target_display || item.target, item.target, item.focus_index, previewOpt)
    : null;

  return (
    <div class={`nb-word-stage ${okAns ? "solved" : ""}`}>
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
              ) : joinedPreview ? (
                <>
                  {joinedPreview.pre}
                  <span class="nb-inline-ch">{joinedPreview.mid}</span>
                  {joinedPreview.suf}
                </>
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

export function OptionDeck({ cfg, okAns, wrong, onPick, onHoverOpt }) {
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
            <span class="nb-opt-label">{o}</span>
          </button>
        );
      })}
    </div>
  );
}
