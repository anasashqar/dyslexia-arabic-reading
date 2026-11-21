// Runtime loader & lookup helpers for Nabrah Bridge game assets and educational JSON data.
// Uses /static/art/game/ exclusively (never touches static/art/ teacher assets).

export const GAME_BASE = "/static/art/game/";
export const gameUrl = (rel) => `${GAME_BASE}${rel}`;

const DIACRITICS_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED\u0640]/g;
const PUNCT_RE = /^[\s،.؟!؛:"'()\[\]\-–—«»]+|[\s،.؟!؛:"'()\[\]\-–—«»]+$/g;

export function stripArabic(str) {
  return String(str || "")
    .replace(DIACRITICS_RE, "")
    .replace(PUNCT_RE, "")
    .replace(/[أإآ]/g, "ا")
    .trim();
}

export const BIOME_BY_SKILL = {
  visual_dots: { bg: "bg/bg-world.png", title: "جسر النقاط والحروف" },
  phonetic_emphatics: { bg: "bg/bg-world.png", title: "جسر الأصوات الفصحى" },
  vowel_diacritics: { bg: "bg/bg-biome-stars.svg", title: "سماء الحركات والمدود" },
  morphological_structure: { bg: "bg/bg-biome-train.svg", title: "قطار المقاطع والجذر" },
  omission_tracking: { bg: "bg/bg-biome-clouds.svg", title: "مسار الكلمة والجملة" },
  fluency_hesitation: { bg: "bg/bg-biome-clouds.svg", title: "غيوم الإيقاع والطلاقة" },
};

export function biomeFor(skillId, mode, activity = "") {
  if (activity === "sun_moon" || activity === "shadda_split" || activity === "sukun_coda" || activity === "tanween_check") {
    return BIOME_BY_SKILL.vowel_diacritics;
  }
  if (activity === "syllable_delete" || activity === "syllable_count" || activity === "rhyme_odd" || activity === "phoneme_spotter") {
    return BIOME_BY_SKILL.fluency_hesitation;
  }
  if (activity === "allograph_match" || activity === "transposition_swap" || activity === "hamza_seat" || activity === "ta_ha_check") {
    return BIOME_BY_SKILL.visual_dots;
  }
  if (mode === "morph_pick") return BIOME_BY_SKILL.morphological_structure;
  if (mode === "vowel_contrast" || mode === "letter_vowel") return BIOME_BY_SKILL.vowel_diacritics;
  if (mode === "syllable_chunk" || mode === "context_word_pick") return BIOME_BY_SKILL.fluency_hesitation;
  return BIOME_BY_SKILL[skillId] || BIOME_BY_SKILL.visual_dots;
}

export const PLANT_STAGES = [
  "rewards/reward-plant-1.png",
  "rewards/reward-plant-2.svg",
  "rewards/reward-plant-3.svg",
  "rewards/reward-plant-4.svg",
  "rewards/reward-plant-5.svg",
];

export function plantStageAsset(solvedCount, totalCount) {
  if (!totalCount || solvedCount <= 0) return PLANT_STAGES[0];
  const ratio = Math.min(1, solvedCount / totalCount);
  const idx = Math.min(PLANT_STAGES.length - 1, Math.floor(ratio * (PLANT_STAGES.length - 1) + 0.001));
  return PLANT_STAGES[idx];
}

// Mapping from Arabic letter (base char) to our 40-glyph IBM Plex Sans Arabic rasm families
const LETTER_RASM_FAMILY = {
  "ب": "ba", "ت": "ba", "ث": "ba",
  "ن": "nun", "ي": "ya",
  "ج": "jim", "ح": "jim", "خ": "jim",
  "د": "dal", "ذ": "dal",
  "ر": "ra", "ز": "ra",
  "س": "sin", "ش": "sin",
  "ص": "sad", "ض": "sad",
  "ط": "ta", "ظ": "ta",
  "ع": "ain", "غ": "ain",
  "ف": "fa", "ق": "qaf",
  "ه": "ha", "ة": "ha",
};

export const LETTER_DOT_SPEC = {
  "ب": { dots: 1, pos: "below" }, "ت": { dots: 2, pos: "above" }, "ث": { dots: 3, pos: "above" },
  "ن": { dots: 1, pos: "above" }, "ي": { dots: 2, pos: "below" },
  "ج": { dots: 1, pos: "middle" }, "ح": { dots: 0, pos: "none" }, "خ": { dots: 1, pos: "above" },
  "د": { dots: 0, pos: "none" }, "ذ": { dots: 1, pos: "above" },
  "ر": { dots: 0, pos: "none" }, "ز": { dots: 1, pos: "above" },
  "س": { dots: 0, pos: "none" }, "ش": { dots: 3, pos: "above" },
  "ص": { dots: 0, pos: "none" }, "ض": { dots: 1, pos: "above" },
  "ط": { dots: 0, pos: "none" }, "ظ": { dots: 1, pos: "above" },
  "ع": { dots: 0, pos: "none" }, "غ": { dots: 1, pos: "above" },
  "ف": { dots: 1, pos: "above" }, "ق": { dots: 2, pos: "above" },
  "ه": { dots: 0, pos: "none" }, "ة": { dots: 2, pos: "above" },
};

const DEFAULT_DOT_CUES = {
  "ب": "نقطة واحدة تحت السِّن", "ت": "نقطتان فوق السِّن", "ث": "ثلاث نقاط فوق السِّن",
  "ن": "نقطة واحدة فوق الطبق", "ي": "نقطتان تحت الحرف", "ج": "نقطة واحدة في الوسط",
  "ح": "بلا نقاط", "خ": "نقطة واحدة في الأعلى", "د": "بلا نقاط", "ذ": "نقطة واحدة فوق الدال",
  "ر": "بلا نقاط", "ز": "نقطة واحدة فوق الراء", "س": "بلا نقاط", "ش": "ثلاث نقاط فوق السين",
  "ص": "بلا نقاط", "ض": "نقطة واحدة فوق الصاد", "ط": "بلا نقاط", "ظ": "نقطة واحدة فوق الطاء",
  "ع": "بلا نقاط", "غ": "نقطة واحدة فوق العين", "ف": "نقطة واحدة فوق الرأس", "ق": "نقطتان فوق الرأس",
  "ه": "بلا نقاط", "ة": "نقطتان فوق التاء المربوطة",
};

let dataPromise = null;
let cachedData = null;

async function fetchJson(rel) {
  try {
    const r = await fetch(gameUrl(rel));
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

export function loadGameData() {
  if (cachedData) return Promise.resolve(cachedData);
  if (!dataPromise) {
    dataPromise = Promise.all([
      fetchJson("data/vocabulary_bank.json"),
      fetchJson("data/rasm_atlas.json"),
      fetchJson("data/phonetic_cues.json"),
      fetchJson("data/micro_feedback_ar.json"),
    ]).then(([vocab, rasm, cues, fb]) => {
      const vocabMap = new Map();
      if (vocab && Array.isArray(vocab.words)) {
        for (const w of vocab.words) {
          const b = stripArabic(w.bare || w.vocalized);
          if (b) vocabMap.set(b, w);
        }
      }
      cachedData = { vocabMap, rasm: (rasm && rasm.glyphs) || {}, cues: cues || {}, fb: fb || {} };
      return cachedData;
    });
  }
  return dataPromise;
}

export function lookupVocabWord(data, rawWord) {
  if (!data || !data.vocabMap || !rawWord) return null;
  const bare = stripArabic(rawWord);
  if (!bare) return null;
  const check = (cand) => (cand && data.vocabMap.has(cand) ? data.vocabMap.get(cand) : null);

  // Direct hit
  const direct = check(bare);
  if (direct) return direct;

  // Generate clean Arabic inflection candidates (definite prefixes, proclitics, tanween-fath alif, possessives)
  const stems = new Set([bare]);
  for (const pref of ["وال", "فال", "بال", "كال", "لل", "ال"]) {
    if (bare.startsWith(pref) && bare.length - pref.length >= 3) stems.add(bare.slice(pref.length));
  }
  for (const cl of ["و", "ف", "ب", "ك", "ل"]) {
    if (bare.startsWith(cl) && bare.length >= 4) stems.add(bare.slice(1));
  }

  for (const s of [...stems]) {
    if (s.endsWith("ا") && s.length >= 4) stems.add(s.slice(0, -1)); // Tanween-fath carrier Alif (كتابا -> كتاب)
    for (const suf of ["ها", "هم", "هما", "كم", "نا", "ه", "ي"]) {
      if (s.endsWith(suf) && s.length - suf.length >= 3) {
        const base = s.slice(0, -suf.length);
        stems.add(base);
        if (base.endsWith("ت")) stems.add(`${base.slice(0, -1)}ة`); // حقيبتها -> حقيبة
      }
    }
  }

  for (const cand of stems) {
    const hit = check(cand);
    if (hit) return hit;
  }
  return null;
}

export function lookupRasmGlyph(data, letter, form = "isolated") {
  if (!data || !data.rasm || !letter) return null;
  const base = stripArabic(letter)[0] || "";
  let family = LETTER_RASM_FAMILY[base];
  if (!family) return null;
  // In Arabic cursive joining, medial/initial ن and ي share the ba tooth rasm (ٮ), and medial/initial ق shares fa head (ڡ)
  if ((family === "nun" || family === "ya") && (form === "initial" || form === "medial")) family = "ba";
  if (family === "qaf" && (form === "initial" || form === "medial")) family = "fa";
  const key = `${family}_${form}`;
  return data.rasm[key] || data.rasm[`${family}_isolated`] || null;
}

// Only display the dotless rasm tile when ALL answer choices share that exact rasm family
// (prevents giving away the answer on phonetic pairs with different shapes like د vs ض).
export function allOptionsShareRasm(letter, options, form = "isolated") {
  if (!letter || !Array.isArray(options) || options.length < 2) return false;
  const famOf = (ch) => {
    const b = stripArabic(ch)[0] || "";
    let f = LETTER_RASM_FAMILY[b];
    if (!f) return null;
    if ((f === "nun" || f === "ya") && (form === "initial" || form === "medial")) f = "ba";
    if (f === "qaf" && (form === "initial" || form === "medial")) f = "fa";
    return f;
  };
  const targetFam = famOf(letter);
  if (!targetFam) return false;
  return options.every((o) => famOf(o) === targetFam);
}

export function anchorsForLetter(glyph, letter) {
  if (!glyph || !glyph.anchors) return [];
  const base = stripArabic(letter)[0] || "";
  const spec = LETTER_DOT_SPEC[base];
  if (!spec || spec.dots === 0) return [];
  const k = `${spec.pos}_${spec.dots}`;
  return glyph.anchors[k] || [];
}

export function hintTextForItem(data, item, activity = "") {
  if (!item) return "";
  if (activity === "sun_moon" && item.sun_moon) return item.sun_moon.cue_ar;
  if (activity === "tanween_check" && item.tanween_info) return item.tanween_info.cue_ar;
  if (activity === "shadda_split" && item.shadda_info) return item.shadda_info.cue_ar;
  if (activity === "sukun_coda" && item.sukun_info) return item.sukun_info.cue_ar;
  if (activity === "allograph_match" && item.allograph_info) return item.allograph_info.cue_ar;
  if (activity === "transposition_swap" && item.transposition_info) return item.transposition_info.cue_ar;
  if (activity === "syllable_delete" && item.syllable_delete) return item.syllable_delete.cue_ar;
  if (activity === "rhyme_odd" && item.rhyme_info) return item.rhyme_info.cue_ar;
  if (activity === "hamza_seat" && item.hamza_info) return item.hamza_info.cue_ar;
  if (activity === "ta_ha_check" && item.ta_ha_info) return item.ta_ha_info.cue_ar;
  if (activity === "syllable_count") return "انقر على الطبلة مع كل مقطع تسمعه من اليمين إلى اليسار";

  const cues = (data && data.cues) || {};
  const dotCues = cues.dot_family_cues || DEFAULT_DOT_CUES;
  const baseLetter = stripArabic(item.target_letter || "")[0] || "";

  if (item.practice_mode === "vowel_contrast" || item.practice_mode === "letter_vowel") {
    const disp = item.vowel_contrast ? item.vowel_contrast.target_option : (item.target_display || "");
    if (/[اوي]$/.test(stripArabic(disp)) && stripArabic(disp).length >= 2) {
      return "صوت ممدود طويل — اسمع الامتداد بهدوء";
    }
    if (disp.includes("ّ")) return "شدّة: نضغط على الحرف بلطف";
    if (disp.includes("َ")) return "فتحة: صوت قصير مفتوح لأعلى";
    if (disp.includes("ُ")) return "ضمة: صوت قصير بضمّ الشفتين";
    if (disp.includes("ِ")) return "كسرة: صوت قصير خفيف لأسفل";
    return "ميّز بين الحركة القصيرة والمد الطويل";
  }

  if (item.confusion === "phonetic_emphatics" && cues.emphatic_vs_soft_pairs) {
    for (const p of cues.emphatic_vs_soft_pairs) {
      if (p.emphatic === baseLetter) return p.emphatic_cue_ar;
      if (p.soft === baseLetter) return p.soft_cue_ar;
    }
  }

  if (baseLetter && dotCues[baseLetter]) {
    return dotCues[baseLetter];
  }
  if (item.left_end_focus) {
    return "انظر جيداً إلى آخر حرف في يسار الكلمة";
  }
  if ((item.syllable_chunks || []).length > 1) {
    return `اقرأها مقاطع: ${(item.syllable_chunks || []).join(" · ")}`;
  }
  return "استمع للكلمة مرة أخرى بهدوء";
}

export function pickFeedback(data, bucket, idx = 0) {
  const fb = (data && data.fb) || {};
  const list = fb[bucket];
  if (Array.isArray(list) && list.length) return list[idx % list.length];
  const fallback = {
    success_first_try: "رائع! عبرت الجسر بنجاح",
    success_after_try: "أحسنت! نجحت بالمحاولة",
    gentle_retry_1: "محاولة قريبة! اسمعها مرة أخرى",
    gentle_retry_2: "لا بأس، إليك تلميحاً يساعدك",
    gentle_reveal: "انظر إلى الكلمة الصحيحة واسمعها معي",
  };
  return fallback[bucket] || "";
}
