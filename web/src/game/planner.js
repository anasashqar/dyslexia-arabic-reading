// Pedagogical Session & Activity Planner for Nabrah Bridge («جسر نبرة»).
// Peer-reviewed Arabic literacy mechanics:
// - Tactile dot construction (`dot_builder` on authentic IBM Plex positional rasm)
// - Positional allography & non-connectors (`allograph_match` — Taha, Ibrahim & Khateb 2013)
// - Real 2-slot medial letter ordering for LPD (`transposition_swap` — Friedmann & Haddad-Hanna 2012)
// - Sun vs Moon Lam assimilation (`sun_moon` — Tibi & Kirby 2018; Saiegh-Haddad 2018)
// - Tanween vs Real Noon (`tanween_check` — Abu-Rabia & Taha 2004; Tibi & Kirby 2018)
// - Shadda gemination split & Closed CVC Sukun (`shadda_split`, `sukun_coda` — Saiegh-Haddad 2007)
// - Hierarchical Phonological Awareness (`phoneme_spotter`, `syllable_delete`, `syllable_count`, `rhyme_odd`)
// - Active RTL syllable synthesis (`syllable_builder`), Vowel scale (`vowel_balance`),
//   No-spoiler morphology train (`morph_train`), Connected phrase fluency (`phrase_bridge`).
import { allOptionsShareRasm, stripArabic } from "./assets.js";

export const ACTIVITY_META = {
  dot_builder: { badge: "ضع النقاط", prompt: "ضع النقاط", spoken: "ضع النقاط الصحيحة" },
  letter_cloze: { badge: "أكمل الحرف", prompt: "اختر الحرف", spoken: "اسمع واختر الحرف" },
  position_match: { badge: "رتّب الحروف", prompt: "رتّب الحروف", spoken: "رتّب الحروف" },
  transposition_swap: { badge: "رتّب الحرفين", prompt: "رتّب الحرفين", spoken: "رتّب الحرفين من اليمين" },
  phoneme_spotter: { badge: "أين الصوت؟", prompt: "أين الصوت؟", spoken: "أين تسمع الصوت؟" },
  syllable_builder: { badge: "ركّب الكلمة", prompt: "ركّب المقاطع", spoken: "ركّب المقاطع من اليمين" },
  vowel_balance: { badge: "قصير أم طويل؟", prompt: "قصير أم طويل؟", spoken: "صوت قصير أم طويل؟" },
  morph_train: { badge: "قطار الكلمة", prompt: "أكمل القطار", spoken: "اختر الكلمة" },
  phrase_bridge: { badge: "أكمل العبارة", prompt: "أكمل العبارة", spoken: "اختر الكلمة" },
  letter_contrast: { badge: "ميّز الحرف", prompt: "اختر الحرف", spoken: "اسمع واختر الحرف" },
  letter_vowel: { badge: "حركة الحرف", prompt: "اختر الحركة", spoken: "اسمع حركة أول حرف" },
  sun_moon: { badge: "الشمس والقمر", prompt: "شمسية أم قمرية؟", spoken: "لام شمسية أم قمرية؟" },
  tanween_check: { badge: "تنوين أم نون؟", prompt: "تنوين أم نون؟", spoken: "تنوين أم حرف النون؟" },
  shadda_split: { badge: "فكّ الشدّة", prompt: "فكّ الشدّة", spoken: "فكّ الحرف المشدّد" },
  sukun_coda: { badge: "المقطع الساكن", prompt: "معاً أم منفصل؟", spoken: "اختر المقطع الصحيح" },
  allograph_match: { badge: "شكل الحرف", prompt: "اختر شكله", spoken: "اختر شكل الحرف" },
  syllable_delete: { badge: "احذف المقطع", prompt: "ماذا يتبقى؟", spoken: "احذف المقطع الأول، ماذا يتبقى؟" },
  syllable_count: { badge: "عدّ المقاطع", prompt: "كم مقطعاً؟", spoken: "كم مقطعاً في الكلمة؟" },
  rhyme_odd: { badge: "الكلمة المختلفة", prompt: "أيّها مختلفة؟", spoken: "اختر الكلمة المختلفة" },
  hamza_seat: { badge: "كرسي الهمزة", prompt: "كرسي الهمزة", spoken: "اختر شكل الهمزة" },
  ta_ha_check: { badge: "ة أم ت أم ه؟", prompt: "ة أم ت أم ه؟", spoken: "اختر الحرف الأخير" },
  letter_trace: { badge: "رسم الحرف", prompt: "ارسم الحرف", spoken: "ارسم الحرف فوق الخط المنقّط" },
};

const PRONOUN_HA_WORDS = new Set(["معه", "عنه", "فيه", "إليه", "عليه", "به", "منه", "أصدقائه", "كتابه", "صاحبه", "جده", "بيته", "قلمه", "عمله", "أخته", "والده", "فأبعده", "فأجابه", "وجعله", "رفاقه", "غلافه", "قصته", "كلماته", "خطه", "ورقته", "صديقه", "ابنه", "سفينته", "ملاحظاته", "زملائه"]);

const HAMZA_CHARS = new Set(["أ", "إ", "آ", "ؤ", "ئ", "ء"]);
const TA_HA_CHARS = new Set(["ة", "ت", "ه"]);

// Determine exact RTL phoneme position bucket (start / middle / end) for phonemic awareness
export function phonemePositionOf(bareWord, focusIdx) {
  const bare = stripArabic(bareWord);
  if (!bare || bare.length < 2) return "start";
  const idx = Math.max(0, Math.min(bare.length - 1, Number(focusIdx) || 0));
  if (idx === 0) return "start";
  if (idx === bare.length - 1) return "end";
  return "middle";
}

// Shuffle syllables deterministically so the child MUST actively sequence them RTL (never already in order!)
export function scrambleSyllables(chunks, seedKey = "") {
  const arr = (chunks || []).map((text, idx) => ({ id: `${idx}:${text}`, text, order: idx }));
  if (arr.length <= 1) return arr;
  let h = 2166136261;
  for (let i = 0; i < seedKey.length; i++) {
    h ^= seedKey.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    const j = h % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  // Guarantee at least one out-of-order position so blending is a real active task
  if (out.every((x, idx) => x.order === idx)) {
    [out[0], out[out.length - 1]] = [out[out.length - 1], out[0]];
  }
  return out;
}

export function activityKindForItem(it) {
  const mode = it.practice_mode;
  if (mode === "letter_contrast") return "letter_contrast";
  if (mode === "letter_vowel") return "letter_vowel";
  if (mode === "position_match") {
    if (it.transposition_info && (it.transposition_info.correct_seq || []).length === 2) {
      return "transposition_swap";
    }
    return "position_match";
  }
  if (mode === "vowel_contrast" && it.vowel_contrast && (it.vowel_contrast.options || []).length >= 2) {
    const tgt = String(it.vowel_contrast.target_option || "");
    if (it.shadda_info && tgt.includes("ّ")) return "shadda_split";
    if (it.tanween_info && it.tanween_info.is_tanween && /[\u064B\u064C\u064D]/.test(tgt)) return "tanween_check";
    return "vowel_balance";
  }
  if (mode === "morph_pick") {
    if (it.sun_moon && Array.isArray(it.focus_letters) && it.focus_letters.includes("ل")) {
      return "sun_moon";
    }
    return "morph_train";
  }
  if (mode === "syllable_chunk" && (it.syllable_chunks || []).length >= 2) {
    return "syllable_builder";
  }
  if (mode === "letter_cloze" && (it.letter_options || []).length >= 2) {
    const bareTarget = String(it.target || "");
    const focusIdx = Number(it.focus_index);
    const tgtCh = String(it.target_letter || "");
    if (it.hamza_info && HAMZA_CHARS.has(tgtCh)) {
      return "hamza_seat";
    }
    if (it.ta_ha_info && TA_HA_CHARS.has(tgtCh) && bareTarget.length >= 3 && focusIdx === bareTarget.length - 1 && !PRONOUN_HA_WORDS.has(bareTarget)) {
      return "ta_ha_check";
    }
    const form = (it.dot_info && it.dot_info.form) || "isolated";
    if (it.dot_info && allOptionsShareRasm(it.target_letter, it.letter_options, form)) {
      return "dot_builder";
    }
    if (
      it.confusion === "visual_dots"
      && !it.dot_info
      && it.allograph_info
      && it.allograph_info.letter === it.target_letter
    ) {
      return "allograph_match";
    }
    return "letter_cloze";
  }
  return "phrase_bridge";
}

// Expected answer value for choice-based boards (null for multi-step constructive boards)
export function expectedAnswerFor(item, activity, cfg) {
  if (!item) return "";
  if (activity === "phoneme_spotter") return phonemePositionOf(item.target, item.focus_index);
  if (activity === "sun_moon") return item.sun_moon?.lam_type || "moon";
  if (activity === "tanween_check") return item.tanween_info?.choice_answer || "tanween";
  if (activity === "shadda_split") return item.shadda_info?.correct_option || "";
  if (activity === "sukun_coda") return item.sukun_info?.correct_option || "";
  if (activity === "allograph_match") return item.allograph_info?.contextual || "";
  if (activity === "hamza_seat") return item.hamza_info?.correct_option || item.hamza_info?.target_hamza || "";
  if (activity === "ta_ha_check") return item.ta_ha_info?.correct_option || item.ta_ha_info?.target_ending || "";
  if (activity === "syllable_delete") return item.syllable_delete?.remainder || "";
  if (activity === "syllable_count") {
    const syls = item.phonological_syllables || item.syllable_chunks || [];
    return String(syls.length);
  }
  if (activity === "rhyme_odd") return item.rhyme_info?.odd_word || "";
  return cfg ? cfg.answer : item.target;
}

// Primary pass rounds: 1 tailored activity per API item + 1 dedicated standalone «رسم الحرف» stage when a focus letter exists.
export function buildInitialRounds(items) {
  const base = (items || []).map((it, idx) => ({
    roundId: `r0_${idx}_${it.item_id}`,
    item: it,
    activity: activityKindForItem(it),
    isReview: false,
    logTrial: true,
  }));
  const traceSource = (items || []).find((it) => {
    const ch = (it.allograph_info && it.allograph_info.isolated)
      || (it.hamza_info && it.hamza_info.target_hamza)
      || (it.ta_ha_info && it.ta_ha_info.target_ending)
      || (it.target_letter ? String(it.target_letter).replace(/[\u064B-\u065F]/g, "")[0] : "");
    return !!ch && /^[\u0621-\u064A]$/.test(ch);
  });
  if (traceSource) {
    base.push({
      roundId: `trace_${traceSource.item_id}`,
      item: traceSource,
      activity: "letter_trace",
      isReview: false,
      isTrace: true,
      logTrial: false,
    });
  }
  return base;
}

// Spaced retrieval round when a child misses a word on Attempt 1:
// brings the same trouble word back at the end of the bridge from a complementary peer-reviewed angle!
export function buildSpacedReviewRound(item, primaryActivity, reviewSeq = 1) {
  const bare = stripArabic(item.target);
  const phonoCount = (item.phonological_syllables || item.syllable_chunks || []).length;
  let nextAct = "phrase_bridge";

  if (primaryActivity !== "hamza_seat" && item.hamza_info) {
    nextAct = "hamza_seat";
  } else if (primaryActivity !== "ta_ha_check" && item.ta_ha_info && !PRONOUN_HA_WORDS.has(bare)) {
    nextAct = "ta_ha_check";
  } else if (primaryActivity !== "sun_moon" && item.sun_moon) {
    nextAct = "sun_moon";
  } else if (primaryActivity !== "tanween_check" && item.tanween_info) {
    nextAct = "tanween_check";
  } else if (primaryActivity !== "shadda_split" && item.shadda_info) {
    nextAct = "shadda_split";
  } else if (primaryActivity !== "sukun_coda" && item.sukun_info) {
    nextAct = "sukun_coda";
  } else if (primaryActivity !== "allograph_match" && item.allograph_info) {
    nextAct = "allograph_match";
  } else if (primaryActivity !== "syllable_builder" && (item.syllable_chunks || []).length >= 2) {
    nextAct = "syllable_builder";
  } else if (primaryActivity !== "syllable_count" && phonoCount >= 2) {
    nextAct = "syllable_count";
  } else if (primaryActivity !== "phoneme_spotter" && bare.length >= 3 && item.target_letter) {
    nextAct = "phoneme_spotter";
  } else if (primaryActivity === "phrase_bridge" && (item.letter_options || []).length >= 2) {
    nextAct = "letter_cloze";
  }

  return {
    roundId: `rev_${reviewSeq}_${item.item_id}`,
    item,
    activity: nextAct,
    isReview: true,
    logTrial: false, // BKT already logged the primary first-attempt verdict cleanly
  };
}

// Optional Deep Practice Cycle («جولة تعميق»): turns 1-3 struggled words into a rich, evidence-based
// Arabic phonological & orthographic workout covering Hamza seats, Ta-Marbuta/Ha, Sun/Moon, Tanween,
// Shadda/Sukun, Allographs, Syllable Deletion, Syllable Counting, Rhyme, Phoneme Isolation, Active Blending, and Phrase Fluency!
export function buildDeepCycleRounds(items) {
  const valid = (items || []).filter((it) => stripArabic(it.target).length >= 2);
  if (!valid.length) return [];
  const rounds = [];
  const used = new Set();
  const usedAct = new Set();

  const pushUnique = (it, activity) => {
    const key = `${it.item_id}:${activity}`;
    if (used.has(key) || usedAct.has(activity)) return;
    used.add(key);
    usedAct.add(activity);
    rounds.push({
      roundId: `deep_${rounds.length}_${it.item_id}_${activity}`,
      item: it,
      activity,
      isReview: false,
      isDeep: true,
      logTrial: false,
    });
  };

  // Priority 1: Distinctive Arabic orthographic-phonological structures present in the child's own words
  for (const it of valid) {
    if (it.hamza_info) pushUnique(it, "hamza_seat");
    if (it.ta_ha_info) pushUnique(it, "ta_ha_check");
    if (it.sun_moon) pushUnique(it, "sun_moon");
    if (it.tanween_info) pushUnique(it, "tanween_check");
    if (it.shadda_info) pushUnique(it, "shadda_split");
    if (it.sukun_info) pushUnique(it, "sukun_coda");
    if (it.allograph_info) pushUnique(it, "allograph_match");
  }

  // Priority 2: Hierarchical Arabic Phonological Awareness (Saiegh-Haddad 2007; Tibi & Kirby 2018)
  for (const it of valid) {
    if ((it.phonological_syllables || it.syllable_chunks || []).length >= 2) pushUnique(it, "syllable_count");
    if (it.rhyme_info) pushUnique(it, "rhyme_odd");
    if (stripArabic(it.target).length >= 3 && it.target_letter) pushUnique(it, "phoneme_spotter");
    if ((it.syllable_chunks || []).length >= 2) pushUnique(it, "syllable_builder");
  }

  // Priority 3: Connected phrase fluency anchor
  for (const it of valid) {
    if (it.sentence || it.phrase_context) pushUnique(it, "phrase_bridge");
  }

  return rounds.slice(0, 6);
}
