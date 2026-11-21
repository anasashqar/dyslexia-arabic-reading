// Evidence-grounded Arabic dyslexia specialized mini-game boards for Nabrah Bridge («جسر نبرة»).
// UX Principles (NN/g Children 6-8, W3C COGA, BDA Dyslexia):
// - Zero reading burden: iconic visual cards, no academic jargon, no math `+` signs, tap word to replay audio.
// - Authentic Arabic typography: NEVER break cursive joining with padded inner spans (e.g. ال + شمس stays unbroken!).
// - Positive orthographic mapping: never display misspelled non-words; generous >=72px touch targets.
import { useEffect, useMemo, useState } from "preact/hooks";
import { gameUrl, stripArabic } from "./assets.js";
import { playSfx, speakWord } from "./sfx.js";

const ARABIC_DIGITS = ["٠", "١", "٢", "٣", "٤", "٥", "٦"];
const arNum = (n) => ARABIC_DIGITS[n] || String(n);

// Visual chip renderer for phonological splits (replaces math `+` with fused vs split stepping-stone tiles!)
function ChunkOptionVisual({ text }) {
  const parts = String(text || "").split(/\s*\+\s*/).filter(Boolean);
  if (parts.length <= 1) {
    return <span class="nb-chunk-stone fused">{text}</span>;
  }
  return (
    <span class="nb-chunk-pair" dir="rtl">
      {parts.map((p, idx) => (
        <span key={idx} class="nb-chunk-stone split">{p}</span>
      ))}
    </span>
  );
}

// 1) Sun vs Moon Lam («الشمس والقمر» — Tibi & Kirby 2018; Saiegh-Haddad 2018)
// Preserves 100% unbroken Arabic cursive script (no inner padded span breaking الـ + ش)!
export function SunMoonBoard({ item, vocabEntry, okAns, wrong, onPick, onSpeak }) {
  const sm = item.sun_moon;
  if (!sm) return null;

  const choices = [
    { key: "sun", title: "شمسية", icon: "sun" },
    { key: "moon", title: "قمرية", icon: "moon" },
  ];

  return (
    <div class="nb-special-board" data-activity="sun_moon">
      <div class="nb-word-stage">
        <button
          type="button"
          class={`drill-word nb-card-word nb-word-tap ${okAns ? "solved" : ""}`}
          onClick={onSpeak}
          title="انقر للسماع"
        >
          {okAns ? (item.target_display || item.target) : (sm.masked_display || item.target)}
        </button>
        {okAns && vocabEntry && vocabEntry.svg && (
          <div class="nb-vocab-pic nb-semantic-pop">
            <img src={gameUrl(vocabEntry.svg)} alt="" class="nb-vocab-img" />
          </div>
        )}
      </div>

      {okAns && (
        <div class="nb-rule-chip">
          <b>{sm.phono_preview}</b>
        </div>
      )}

      <div class="nb-opt-row nb-dual-row" dir="rtl" role="group" aria-label="شمسية أم قمرية">
        {choices.map((c) => {
          const isRight = okAns && c.key === sm.lam_type;
          const isWrong = wrong.includes(c.key);
          return (
            <button
              key={c.key}
              type="button"
              class={`opt nb-opt nb-theme-opt ${c.key} ${isRight ? "right" : ""} ${isWrong ? "soft" : ""}`}
              disabled={okAns || isWrong}
              onClick={() => onPick(c.key)}
            >
              <span class="nb-theme-ico" aria-hidden="true">
                {c.icon === "sun" ? (
                  <svg viewBox="0 0 44 44" width="44" height="44">
                    <circle cx="22" cy="22" r="10" fill="#f2b449" stroke="#c98014" stroke-width="2.2" />
                    <g stroke="#e89a25" stroke-width="2.8" stroke-linecap="round">
                      <line x1="22" y1="3" x2="22" y2="8.5" />
                      <line x1="22" y1="35.5" x2="22" y2="41" />
                      <line x1="3" y1="22" x2="8.5" y2="22" />
                      <line x1="35.5" y1="22" x2="41" y2="22" />
                      <line x1="8.5" y1="8.5" x2="12.5" y2="12.5" />
                      <line x1="31.5" y1="31.5" x2="35.5" y2="35.5" />
                      <line x1="35.5" y1="8.5" x2="31.5" y2="12.5" />
                      <line x1="12.5" y1="31.5" x2="8.5" y2="35.5" />
                    </g>
                  </svg>
                ) : (
                  <svg viewBox="0 0 44 44" width="44" height="44">
                    <path
                      d="M28 8A14.5 14.5 0 1 0 36 30.5 11.5 11.5 0 0 1 28 8Z"
                      fill="#9a6ce0"
                      stroke="#5b2d9d"
                      stroke-width="2.2"
                      stroke-linejoin="round"
                    />
                    <circle cx="32" cy="14" r="2.4" fill="#f2b449" />
                  </svg>
                )}
              </span>
              <span class="nb-theme-title">{c.title}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// 2) Tanween vs Real Noon («تنوين أم نون؟» — Abu-Rabia & Taha 2004; Tibi & Kirby 2018)
export function TanweenBoard({ item, vocabEntry, okAns, wrong, onPick, onSpeak }) {
  const tw = item.tanween_info;
  if (!tw) return null;

  const choices = [
    { key: "tanween", badge: "ـًا", title: "تنوين", cls: "sun" },
    { key: "noon", badge: "ن", title: "نون", cls: "moon" },
  ];

  const parts = String(tw.masked_display || item.target).split("[؟]");

  return (
    <div class="nb-special-board" data-activity="tanween_check">
      <div class="nb-word-stage">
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
              {parts[0]}
              <span class="gap-pill">؟</span>
              {parts[1] || ""}
            </>
          )}
        </button>
        {okAns && vocabEntry && vocabEntry.svg && (
          <div class="nb-vocab-pic nb-semantic-pop">
            <img src={gameUrl(vocabEntry.svg)} alt="" class="nb-vocab-img" />
          </div>
        )}
      </div>

      {okAns && (
        <div class="nb-rule-chip">
          <b>{tw.label_ar}</b>
        </div>
      )}

      <div class="nb-opt-row nb-dual-row" dir="rtl" role="group" aria-label="تنوين أم نون">
        {choices.map((c) => {
          const isRight = okAns && c.key === tw.choice_answer;
          const isWrong = wrong.includes(c.key);
          return (
            <button
              key={c.key}
              type="button"
              class={`opt nb-opt nb-theme-opt ${c.cls} ${isRight ? "right" : ""} ${isWrong ? "soft" : ""}`}
              disabled={okAns || isWrong}
              onClick={() => onPick(c.key)}
            >
              <span class="nb-big-glyph" aria-hidden="true">{c.badge}</span>
              <span class="nb-theme-title">{c.title}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// 3) Shadda Gemination Split & Closed CVC Sukun Board (Saiegh-Haddad 2007; Tibi & Kirby 2018)
// Visual stepping-stone chips instead of math `+` formulas!
export function ShaddaSukunBoard({ item, mode, okAns, wrong, onPick, onSpeak }) {
  const isShadda = mode === "shadda_split";
  const info = isShadda ? item.shadda_info : item.sukun_info;
  if (!info) return null;

  return (
    <div class="nb-special-board" data-activity={mode}>
      <div class="nb-word-stage">
        <button
          type="button"
          class={`drill-word nb-card-word nb-word-tap ${okAns ? "solved" : ""}`}
          onClick={onSpeak}
          title="انقر للسماع"
        >
          {item.target_display || item.target}
        </button>
        <span class="nb-focus-badge" aria-hidden="true">
          {isShadda ? info.geminated : info.coda}
        </span>
      </div>

      {okAns && isShadda && info.word_split_display && (
        <div class="nb-rule-chip">
          <b>{info.word_split_display}</b>
        </div>
      )}

      <div class="nb-opt-row" dir="rtl" role="group" aria-label={isShadda ? "تفكيك الشدّة" : "المقطع الساكن"}>
        {(info.options || []).map((opt) => {
          const isRight = okAns && opt === info.correct_option;
          const isWrong = wrong.includes(opt);
          return (
            <button
              key={opt}
              type="button"
              class={`opt nb-opt nb-split-opt ${isRight ? "right" : ""} ${isWrong ? "soft" : ""}`}
              disabled={okAns || isWrong}
              onClick={() => onPick(opt)}
            >
              <ChunkOptionVisual text={opt} />
            </button>
          );
        })}
      </div>
    </div>
  );
}

// 4) Positional Allography & Non-Connectors Board (Taha, Ibrahim & Khateb 2013; Saiegh-Haddad 2018)
export function AllographBoard({ item, okAns, wrong, onPick, onSpeak }) {
  const ag = item.allograph_info;
  if (!ag) return null;

  const formOrder = [
    ["isolated", "منفرد"],
    ["initial", "أول"],
    ["medial", "وسط"],
    ["final", "آخر"],
  ];

  return (
    <div class="nb-special-board" data-activity="allograph_match">
      <div class="nb-allo-head">
        <div class="nb-allo-chip">
          <span class="nb-allo-iso">{ag.isolated}</span>
          <span class="nb-allo-pos">{ag.form_label_ar}</span>
          {ag.is_non_connector && <span class="nb-nonconn-tag">حرف رافس</span>}
        </div>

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
              {ag.prefix}
              <span class="gap-pill">؟</span>
              {ag.suffix}
            </>
          )}
        </button>
      </div>

      {okAns && ag.all_forms && (
        <div class="nb-allo-strip" dir="rtl" aria-label="أشكال الحرف الأربعة">
          {formOrder.map(([k, lbl]) => (
            <div key={k} class={`nb-allo-cell ${k === ag.form ? "cur" : ""}`}>
              <b>{ag.all_forms[k]}</b>
              <small>{lbl}</small>
            </div>
          ))}
        </div>
      )}

      <div class="nb-opt-row" dir="rtl" role="group" aria-label="أشكال الحرف">
        {(ag.options || []).map((shape) => {
          const isRight = okAns && shape === ag.contextual;
          const isWrong = wrong.includes(shape);
          return (
            <button
              key={shape}
              type="button"
              class={`opt nb-opt ${isRight ? "right" : ""} ${isWrong ? "soft" : ""}`}
              disabled={okAns || isWrong}
              onClick={() => onPick(shape)}
            >
              <span class="nb-opt-label">{shape}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// 5) Real 2-Slot Medial Letter Ordering for Arabic LPD (Friedmann & Haddad-Hanna 2012, 2014)
export function TranspositionSwapBoard({ item, okAns, onSolve, onMiss, onSpeak }) {
  const tr = item.transposition_info;
  const seq = (tr && tr.correct_seq) || [];
  const deck = useMemo(() => {
    if (seq.length !== 2) return seq.map((ch, idx) => ({ id: `${idx}:${ch}`, ch, order: idx }));
    return [
      { id: `1:${seq[1]}`, ch: seq[1], order: 1 },
      { id: `0:${seq[0]}`, ch: seq[0], order: 0 },
    ];
  }, [item]);

  const [picked, setPicked] = useState([]);
  const [shakeId, setShakeId] = useState("");
  const [wrongIds, setWrongIds] = useState([]);
  const [misses, setMisses] = useState(0);

  useEffect(() => {
    setPicked([]);
    setShakeId("");
    setWrongIds([]);
    setMisses(0);
  }, [item]);

  if (!tr || seq.length !== 2) return null;
  const nextOrder = picked.length;

  const tapLetter = (tile) => {
    if (okAns || picked.some((p) => p.id === tile.id) || wrongIds.includes(tile.id)) return;
    if (tile.order === nextOrder) {
      playSfx("option_select");
      speakWord(tile.ch, { rate: 0.78 });
      const next = [...picked, tile];
      setPicked(next);
      setShakeId("");
      setWrongIds([]);
      if (next.length === 2) {
        onSolve(item.target, misses === 0);
      }
    } else {
      playSfx("try_again_soft");
      setShakeId(tile.id);
      setWrongIds((prev) => (prev.includes(tile.id) ? prev : [...prev, tile.id]));
      const nextM = misses + 1;
      setMisses(nextM);
      onMiss(tile.ch, nextM);
      setTimeout(() => setShakeId(""), 440);
    }
  };

  return (
    <div class="nb-special-board" data-activity="transposition_swap">
      <div class="nb-word-stage">
        <img src={gameUrl("minigames/swap-arrows.svg")} alt="" class="nb-corner-prop" aria-hidden="true" />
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
              {tr.prefix_display}
              <span class={`gap-pill ${picked[0] ? "preview" : ""}`}>{picked[0] ? picked[0].ch : "١"}</span>
              <span class={`gap-pill ${picked[1] ? "preview" : ""}`}>{picked[1] ? picked[1].ch : "٢"}</span>
              {tr.suffix_display}
            </>
          )}
        </button>
      </div>

      <div class="nb-opt-row" dir="rtl" role="group" aria-label="ترتيب الحرفين">
        {deck.map((tile) => {
          const used = okAns || picked.some((p) => p.id === tile.id);
          const isWrongForSlot = !used && wrongIds.includes(tile.id);
          const isShake = shakeId === tile.id;
          const hintNext = !okAns && misses >= 1 && tile.order === nextOrder;
          return (
            <button
              key={tile.id}
              type="button"
              class={`opt nb-opt ${used ? "right" : ""} ${isShake || isWrongForSlot ? "soft" : ""} ${hintNext ? "hint-glow" : ""}`}
              disabled={used || isWrongForSlot}
              onClick={() => tapLetter(tile)}
            >
              <span class="nb-opt-label">{tile.ch}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// 6) Arabic Syllable Deletion («احذف المقطع» — Tibi & Kirby 2018; Saiegh-Haddad 2007)
export function SyllableDeleteBoard({ item, okAns, wrong, onPick, onSpeak }) {
  const sd = item.syllable_delete;
  if (!sd) return null;

  return (
    <div class="nb-special-board" data-activity="syllable_delete">
      <div class="nb-del-ribbon" dir="rtl" aria-label="حذف المقطع الأول">
        <button type="button" class="nb-del-word-btn" onClick={onSpeak} title="اسمع الكلمة">
          {item.target_display || item.target}
        </button>
        <span class="nb-del-minus" aria-hidden="true">−</span>
        <button
          type="button"
          class="nb-del-chip removed"
          onClick={() => { playSfx("ui_tap"); speakWord(sd.remove_chunk, { rate: 0.72 }); }}
          title="اسمع المقطع المحذوف"
        >
          <span>{sd.remove_chunk}</span>
        </button>
        <span class="nb-del-arrow" aria-hidden="true">=</span>
        <div class={`nb-del-rest ${okAns ? "solved" : ""}`}>
          {okAns ? sd.remainder : "؟"}
        </div>
      </div>

      <div class="nb-opt-row" dir="rtl" role="group" aria-label="الباقي بعد حذف المقطع">
        {(sd.options || []).map((opt) => {
          const isRight = okAns && opt === sd.remainder;
          const isWrong = wrong.includes(opt);
          return (
            <button
              key={opt}
              type="button"
              class={`opt nb-opt word-opt ${isRight ? "right" : ""} ${isWrong ? "soft" : ""}`}
              disabled={okAns || isWrong}
              onClick={() => onPick(opt)}
            >
              <span class="nb-opt-label">{opt}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// 7) Arabic Syllable Counting («عدّ المقاطع» — Saiegh-Haddad 2007; Tibi & Kirby 2018)
export function SyllableCountBoard({ item, okAns, wrong, onPick, onSpeak }) {
  const syls = item.phonological_syllables || item.syllable_chunks || [];
  const count = syls.length;
  const [taps, setTaps] = useState(0);

  useEffect(() => { setTaps(0); }, [item]);
  if (count < 2) return null;

  const opts = useMemo(() => {
    const base = new Set([count]);
    if (count > 2) base.add(count - 1);
    else base.add(count + 2);
    base.add(count + 1);
    return [...base].sort((a, b) => a - b);
  }, [count]);

  return (
    <div class="nb-special-board" data-activity="syllable_count">
      <div class="nb-word-stage">
        <button
          type="button"
          class={`drill-word nb-card-word nb-word-tap ${okAns ? "solved" : ""}`}
          onClick={onSpeak}
          title="انقر للسماع"
        >
          {item.target_display || item.target}
        </button>
        {!okAns && (
          <button
            type="button"
            class="nb-drum-tap"
            onClick={() => {
              playSfx("syllable_beat");
              setTaps((t) => (t >= 6 ? 1 : t + 1));
            }}
            aria-label="انقر مع الإيقاع"
            title="انقر مع الإيقاع"
          >
            <img src={gameUrl("minigames/sound-drum.svg")} alt="" width="34" height="34" />
            {taps > 0 && <b>{arNum(taps)}</b>}
          </button>
        )}
      </div>

      {okAns && (
        <div class="nb-syl-reveal" dir="rtl">
          {syls.map((s, idx) => (
            <span key={idx} class="nb-syl-pill">{s}</span>
          ))}
        </div>
      )}

      <div class="nb-opt-row" dir="rtl" role="group" aria-label="عدد المقاطع">
        {opts.map((n) => {
          const val = String(n);
          const isRight = okAns && n === count;
          const isWrong = wrong.includes(val);
          return (
            <button
              key={val}
              type="button"
              class={`opt nb-opt nb-cnt-opt ${isRight ? "right" : ""} ${isWrong ? "soft" : ""}`}
              disabled={okAns || isWrong}
              onClick={() => onPick(val)}
            >
              <span class="nb-cnt-dots" aria-hidden="true">
                {Array.from({ length: n }).map((_, k) => <i key={k} />)}
              </span>
              <span class="nb-opt-label">{arNum(n)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// 8) Arabic Rhyme Odd-One-Out («الكلمة المختلفة» — Phonological Awareness)
export function RhymeOddBoard({ item, okAns, wrong, onPick }) {
  const rh = item.rhyme_info;
  if (!rh || !(rh.options || []).length) return null;

  return (
    <div class="nb-special-board" data-activity="rhyme_odd">
      <div class="nb-opt-row" dir="rtl" role="group" aria-label="الكلمة المختلفة">
        {rh.options.map((word) => {
          const isRight = okAns && word === rh.odd_word;
          const isWrong = wrong.includes(word);
          return (
            <div key={word} class="nb-rhyme-card-wrap">
              <button
                type="button"
                class="nb-mini-spk"
                onClick={() => { playSfx("ui_tap"); speakWord(word, { rate: 0.8 }); }}
                aria-label={`اسمع ${stripArabic(word)}`}
                title="اسمع"
              >
                <img src={gameUrl("ui/icon-speaker.svg")} alt="" width="18" height="18" />
              </button>
              <button
                type="button"
                class={`opt nb-opt word-opt ${isRight ? "right" : ""} ${isWrong ? "soft" : ""}`}
                disabled={okAns || isWrong}
                onClick={() => { speakWord(word, { rate: 0.82 }); onPick(word); }}
              >
                <span class="nb-opt-label">{word}</span>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// 9) Dedicated Arabic Hamza Seat Board («كرسي الهمزة» — Abu-Rabia & Taha 2004; Saiegh-Haddad 2018)
// Masks only the Hamza slot while preserving exact Arabic cursive joining before/after the gap.
export function HamzaSeatBoard({ item, vocabEntry, okAns, wrong, onPick, onSpeak }) {
  const hz = item.hamza_info;
  if (!hz || !(hz.options || []).length) return null;

  return (
    <div class="nb-special-board" data-activity="hamza_seat">
      <div class="nb-word-stage">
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
              {hz.prefix_display}
              <span class="gap-pill">؟</span>
              {hz.suffix_display}
            </>
          )}
        </button>
        {okAns && vocabEntry && vocabEntry.svg && (
          <div class="nb-vocab-pic nb-semantic-pop">
            <img src={gameUrl(vocabEntry.svg)} alt="" class="nb-vocab-img" />
          </div>
        )}
      </div>

      {okAns && (
        <div class="nb-rule-chip">
          <b>{hz.target_hamza} · {hz.seat_label_ar}</b>
        </div>
      )}

      <div class="nb-opt-row" dir="rtl" role="group" aria-label="كرسي الهمزة">
        {hz.options.map((seat) => {
          const isRight = okAns && seat === hz.correct_option;
          const isWrong = wrong.includes(seat);
          return (
            <button
              key={seat}
              type="button"
              class={`opt nb-opt nb-hamza-opt ${isRight ? "right" : ""} ${isWrong ? "soft" : ""}`}
              disabled={okAns || isWrong}
              onClick={() => onPick(seat)}
            >
              <span class="nb-opt-label nb-hamza-glyph">{seat}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// 10) Dedicated Taa Marbuta / Taa Maftuha / Haa Board («ة أم ت أم ه؟» — Abu-Rabia & Taha 2004)
// Masks ONLY the final ending letter (e.g. مَدْرَسَـ[؟]) with the 3 iconic Arabic ending choices.
export function TaHaBoard({ item, vocabEntry, okAns, wrong, onPick, onSpeak }) {
  const th = item.ta_ha_info;
  if (!th) return null;
  const opts = (th.options && th.options.length) ? th.options : ["ة", "ت", "ه"];

  return (
    <div class="nb-special-board" data-activity="ta_ha_check">
      <div class="nb-word-stage">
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
              {th.prefix_display}
              <span class="gap-pill">؟</span>
            </>
          )}
        </button>
        {okAns && vocabEntry && vocabEntry.svg && (
          <div class="nb-vocab-pic nb-semantic-pop">
            <img src={gameUrl(vocabEntry.svg)} alt="" class="nb-vocab-img" />
          </div>
        )}
      </div>

      {okAns && (
        <div class="nb-rule-chip">
          <b>{th.ending_label_ar} ({th.target_ending})</b>
          {th.pause_sound && th.move_sound && (
            <span>عند الوقف: {th.pause_sound} · مع الحركة: {th.move_sound}</span>
          )}
        </div>
      )}

      <div class="nb-opt-row" dir="rtl" role="group" aria-label="ة أم ت أم ه">
        {opts.map((ch) => {
          const isRight = okAns && ch === th.correct_option;
          const isWrong = wrong.includes(ch);
          return (
            <button
              key={ch}
              type="button"
              class={`opt nb-opt nb-taha-opt ${isRight ? "right" : ""} ${isWrong ? "soft" : ""}`}
              disabled={okAns || isWrong}
              onClick={() => onPick(ch)}
            >
              <span class="nb-opt-label nb-taha-glyph">{ch}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
