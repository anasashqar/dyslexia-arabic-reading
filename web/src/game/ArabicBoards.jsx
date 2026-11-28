// Evidence-grounded Arabic dyslexia specialized boards for Nabrah Bridge («جسر نبرة»).
// Strictly follows BDA Dyslexia & Cognitive Load principles:
// - Calm solid paper surface, zero decorative clutter, single focal word.
// - 100% authentic Arabic orthography & grammar (never displays broken cursive, non-words, or false hamzat-qat').
import { useEffect, useMemo, useState } from "preact/hooks";
import { stripArabic } from "./assets.js";
import { playSfx, speakWord } from "./sfx.js";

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

// 1) Sun vs Moon Lam («اللام الشمسية والقمرية»)
export function SunMoonBoard({ item, okAns, wrong, onPick, onSpeak }) {
  const sm = item.sun_moon;
  if (!sm) return null;

  const choices = [
    {
      key: "sun",
      tone: "sun",
      title: "لام شمسية",
      icon: (
        <svg viewBox="0 0 36 36" width="30" height="30" aria-hidden="true">
          <circle cx="18" cy="18" r="8" fill="#f59e0b" />
          <g stroke="#f59e0b" stroke-width="2.4" stroke-linecap="round">
            <line x1="18" y1="4" x2="18" y2="7" /><line x1="18" y1="29" x2="18" y2="32" />
            <line x1="4" y1="18" x2="7" y2="18" /><line x1="29" y1="18" x2="32" y2="18" />
            <line x1="8" y1="8" x2="10.2" y2="10.2" /><line x1="25.8" y1="25.8" x2="28" y2="28" />
            <line x1="28" y1="8" x2="25.8" y2="10.2" /><line x1="10.2" y1="25.8" x2="8" y2="28" />
          </g>
        </svg>
      ),
    },
    {
      key: "moon",
      tone: "moon",
      title: "لام قمرية",
      icon: (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <path d="M24.5 22.8A10.5 10.5 0 0 1 13.2 11.5a10.5 10.5 0 1 0 11.3 11.3Z" fill="#7a3dc8" />
        </svg>
      ),
    },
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
      </div>

      {okAns && (
        <div class="nb-rule-chip">
          <b>{sm.rule_ar || sm.lam_label_ar}</b>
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
              class={`opt nb-opt nb-theme-opt ${c.tone} ${isRight ? "right" : ""} ${isWrong ? "soft" : ""}`}
              disabled={okAns || isWrong}
              onClick={() => onPick(c.key)}
            >
              <span class="nb-theme-ico">{c.icon}</span>
              <span class="nb-theme-title">{c.title}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// 2) Tanween vs Real Noon («تنوين أم نون أصلية؟» — clean masked slot, never mutilated non-word or blank prompt)
export function TanweenBoard({ item, okAns, wrong, onPick, onSpeak }) {
  const tw = item.tanween_info;
  if (!tw) return null;

  const badge = tw.badge_ar || (tw.kind === "damm" ? "ـٌ" : tw.kind === "kasr" ? "ـٍ" : "ـً");
  const choices = [
    { key: "tanween", tone: "sun", badge, title: "تنوين" },
    { key: "noon", tone: "moon", badge: "ن", title: "نون أصلية" },
  ];

  const maskedParts = String(tw.masked_display || "").split("[؟]");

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
          ) : maskedParts.length === 2 ? (
            <>
              {maskedParts[0]}
              <span class="gap-pill">؟</span>
              {maskedParts[1]}
            </>
          ) : (
            "اسمع نهاية الكلمة"
          )}
        </button>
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
              class={`opt nb-opt nb-theme-opt ${c.tone} ${isRight ? "right" : ""} ${isWrong ? "soft" : ""}`}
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

// 3) Shadda Gemination Split & Closed CVC Sukun Board (authentic Arabic orthography, zero false hamzat-qat')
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
      </div>

      {okAns && isShadda && (info.rule_ar || info.cue_ar) && (
        <div class="nb-rule-chip">
          <b>{info.rule_ar || info.cue_ar}</b>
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

// 4) Positional Allography & Non-Connectors Board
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
          {ag.is_non_connector && <span class="nb-nonconn-tag">لا يتصل بما بعده</span>}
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

// 5) Real 2-Slot Medial Letter Ordering for Arabic LPD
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
              <span class={`gap-pill ${picked[0] ? "preview" : ""}`}>{picked[0] ? picked[0].ch : "1"}</span>
              <span class={`gap-pill ${picked[1] ? "preview" : ""}`}>{picked[1] ? picked[1].ch : "2"}</span>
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

// 6) Arabic Syllable Counting (revealed pills match exact counted phonological syllables 1-to-1)
export function SyllableCountBoard({ item, okAns, wrong, onPick, onSpeak }) {
  const phono = item.phonological_syllables || item.syllable_chunks || [];
  const count = phono.length;
  if (count < 2) return null;
  const displayPills = phono.map((s, idx) => (idx === 0 && s === "أَلْ" ? "الْـ" : s));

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
      </div>

      {okAns && (
        <div class="nb-syl-reveal" dir="rtl">
          {displayPills.map((s, idx) => (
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
              <span class="nb-opt-label">{val}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// 7) Arabic Rhyme Odd-One-Out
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

// 8) Dedicated Arabic Hamza Seat Board
export function HamzaSeatBoard({ item, okAns, wrong, onPick, onSpeak }) {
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
      </div>

      {okAns && (
        <div class="nb-rule-chip">
          <b>{hz.cue_ar || `${hz.target_hamza} · ${hz.seat_label_ar}`}</b>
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

// 9) Dedicated Taa Marbuta / Taa Maftuha / Haa Board
export function TaHaBoard({ item, okAns, wrong, onPick, onSpeak }) {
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
      </div>

      {okAns && (
        <div class="nb-rule-chip">
          <b>{th.ending_label_ar} ({th.target_ending})</b>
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
