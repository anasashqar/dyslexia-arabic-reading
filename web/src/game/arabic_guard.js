// Frontend Arabic linguistic & orthographic guard for Nabrah Bridge («جسر نبرة»).
// Ensures 100% authentic Arabic grammar, cursive connectivity, and zero non-word / case-ending artifacts
// even when rendering pre-seeded or remote session payloads.

const DIAC_RE = /[\u0610-\u061A\u064B-\u065F\u0670]/g;
const HARAKA_SET = new Set(["\u064B", "\u064C", "\u064D", "\u064E", "\u064F", "\u0650", "\u0651", "\u0652", "\u0670"]);

// Verbs, particles, and invariables whose final Fatha/Kasra is lexical/grammatical build (بناء/فعل) and must stay intact
const KEEP_FINAL_VOWEL = new Set([
  "ذهب", "حمل", "وحمل", "سلم", "وسلم", "زار", "رأى", "فرأى", "شرب", "فرح", "ضحك", "وضحك",
  "سار", "قفز", "شاهد", "أكل", "مشى", "جرى", "وقف", "طار", "نام", "دخل", "رتب", "جلس", "وجلس",
  "رسم", "ورسم", "قص", "علق", "وعلق", "صفق", "فصفق", "وجد", "هطل", "فتح", "أشعل", "وأشعل",
  "ركب", "نظر", "قدم", "سمع", "وسمع", "كتب", "وعد", "خرج", "سأل", "أحضر", "أبحر", "اصطحب",
  "فاصطحب", "واصطحب", "استبشر", "كان", "ليس", "أبصر", "ألقى", "أخرج", "وأخرج", "لعب",
  "يعلمون", "يعملون", "يتعلمون", "فوق", "تحت", "أمام", "خلف", "حول", "عند", "بين", "بعد",
  "قبل", "مع", "نحو", "كيف", "أين", "متى", "الآن", "هناك", "هنا", "ثم", "لكن", "أن", "إن",
  "منذ", "حيث", "هذه", "تلك", "ذلك", "الذي", "التي", "هو", "هي",
]);

function splitPairs(word) {
  const pairs = [];
  for (const ch of String(word || "")) {
    if (HARAKA_SET.has(ch)) {
      if (pairs.length) pairs[pairs.length - 1][1] += ch;
    } else {
      pairs.push([ch, ""]);
    }
  }
  return pairs;
}

function bareOf(s) {
  return String(s || "").replace(DIAC_RE, "").replace(/\u0640/g, "").trim();
}

const NON_LEFT = new Set(["ا", "أ", "إ", "آ", "د", "ذ", "ر", "ز", "و", "ؤ", "ى", "ة", "ء"]);

// Fix contextual case pollution on isolated card display (e.g. كِتَابَ -> كِتَابٌ, الْمَدْرَسَةِ -> الْمَدْرَسَةُ)
export function normalizeStandaloneArabicWord(vocalized, bareWord) {
  const bare = bareOf(bareWord || vocalized);
  let voc = String(vocalized || bare).replace(/أَا/g, "آ");
  if (!bare || bare.length < 2 || KEEP_FINAL_VOWEL.has(bare)) return voc;

  // Attached pronoun suffixes (-ه / -ها / -هم / -هن / -ك / -ي / -نا) keep their natural vowel
  if (/(?:ها|هم|هما|هن|كم|نا)$/.test(bare)) return voc;
  if (bare.endsWith("ه") && bare.length >= 3 && !["وجه", "مياه", "فواكه", "متنزه", "منبه", "شبه"].includes(bare)) {
    return voc;
  }

  const pairs = splitPairs(voc);
  if (pairs.length !== bare.length) return voc;

  const [lastBase, lastMarks] = pairs[pairs.length - 1];
  // Tanween words (قَلَمًا, كِتَابٌ, مَدْرَسَةٍ) or unvocalized endings or Alif/Ya/Waw endings stay as-is
  if (/[\u064B\u064C\u064D\u0652]/.test(lastMarks) || ["ا", "ى", "و", "ي"].includes(lastBase)) {
    return voc;
  }

  const isDefinite = /^(?:وال|فال|بال|كال|لل|ال)/.test(bare);
  const isDiptote = /^(?:أحمر|أزرق|أخضر|أصفر|أبيض|أسود|أكبر|أصغر|أجمل|بيضاء|حمراء|خضراء|صفراء|سوداء|زرقاء|ملساء|عصافير|مفاتيح|مصابيح|حدائق)$/.test(bare);

  // Only normalize bare contextual Fatha/Kasra on standalone nouns
  if (lastMarks === "\u064E" || lastMarks === "\u0650" || (lastMarks.includes("\u0651") && (/[\u064E\u0650]/.test(lastMarks)))) {
    const shadda = lastMarks.includes("\u0651") ? "\u0651" : "";
    const neutralEnd = (isDefinite || isDiptote) ? "\u064F" : "\u064C";
    pairs[pairs.length - 1][1] = shadda + neutralEnd;
    return pairs.map(([b, m]) => b + m).join("");
  }
  return voc;
}

export function rebuildConnectedCloze(vocalized, bare, focusIdx) {
  const pairs = splitPairs(vocalized);
  const n = bare.length;
  if (!n || pairs.length !== n || focusIdx < 0 || focusIdx >= n) {
    return { prefix_display: "", suffix_display: "", masked_display: vocalized || bare };
  }
  const rawPre = pairs.slice(0, focusIdx).map(([b, m]) => b + m).join("");
  const rawSuf = pairs.slice(focusIdx + 1).map(([b, m]) => b + m).join("");
  const pre = (focusIdx > 0 && !NON_LEFT.has(pairs[focusIdx - 1][0])) ? `${rawPre}\u0640` : rawPre;
  const suf = (focusIdx + 1 < n && !NON_LEFT.has(pairs[focusIdx][0])) ? `\u0640${rawSuf}` : rawSuf;
  return { prefix_display: pre, suffix_display: suf, masked_display: `${pre}[؟]${suf}` };
}

// Build a natural connected preview word when a candidate letter is hovered or selected (zero broken cursive!)
export function joinPreviewWord(vocalized, bare, focusIdx, chosenLetter) {
  if (!chosenLetter) return null;
  const pairs = splitPairs(vocalized);
  if (pairs.length !== bare.length || focusIdx < 0 || focusIdx >= pairs.length) return null;
  const cleanCh = bareOf(chosenLetter)[0] || chosenLetter;
  const origMarks = pairs[focusIdx][1] || "";
  const pre = pairs.slice(0, focusIdx).map(([b, m]) => b + m).join("");
  const suf = pairs.slice(focusIdx + 1).map(([b, m]) => b + m).join("");
  return { pre, mid: cleanCh + origMarks, suf };
}

export function sanitizePracticePayload(payload) {
  if (!payload || !Array.isArray(payload.items)) return payload;
  const items = payload.items.map((raw) => {
    const it = { ...raw };
    const bare = bareOf(it.target);
    const cleanDisp = normalizeStandaloneArabicWord(it.target_display || it.target, bare);
    it.target_display = cleanDisp;

    // Rebuild cloze stems from the grammatically clean standalone display
    if (typeof it.focus_index === "number" && it.focus_index >= 0 && it.focus_index < bare.length) {
      const cloze = rebuildConnectedCloze(cleanDisp, bare, it.focus_index);
      it.prefix_display = cloze.prefix_display;
      it.suffix_display = cloze.suffix_display;
      it.masked_display = cloze.masked_display;
    }

    // Repair awkward legacy c3 sentence if served from cached remote DB
    if (typeof it.sentence === "string" && it.sentence.includes("وهم يعلمون الدرس من كتاب")) {
      it.sentence = it.sentence.replace("وهم يعلمون الدرس من كتاب", "وهم يعلمون الخير ويقرؤون في كتاب");
    }
    if (typeof it.phrase_context === "string" && it.phrase_context.includes("يعلمون الدرس من كتاب")) {
      it.phrase_context = it.phrase_context.replace("يعلمون الدرس من كتاب", "يقرؤون في كتاب");
    }
    if (typeof it.phrase_context === "string" && it.phrase_context === "وهم يعلمون الدرس") {
      it.phrase_context = "وهم يعلمون الخير";
    }

    // Fix impossible أَا sequence in any vowel or sukun option
    if (it.vowel_contrast && Array.isArray(it.vowel_contrast.options)) {
      it.vowel_contrast = {
        ...it.vowel_contrast,
        target_option: String(it.vowel_contrast.target_option || "").replace(/أَا/g, "آ"),
        options: it.vowel_contrast.options.map((o) => String(o).replace(/أَا/g, "آ")),
      };
    }
    if (it.sukun_info && Array.isArray(it.sukun_info.options)) {
      it.sukun_info = {
        ...it.sukun_info,
        options: it.sukun_info.options.map((o) => String(o).replace(/أَا/g, "آ")),
      };
    }

    // Clean Sun/Moon rule display (never show hamzat-qat' أَشْ / أَلْ on screen!)
    if (it.sun_moon) {
      const sunCh = it.sun_moon.target_letter || "";
      it.sun_moon = {
        ...it.sun_moon,
        rule_ar: it.sun_moon.lam_type === "sun"
          ? `لام شمسية: تُكتب ولا تُنطق، و«${sunCh}» بعدها مشدَّدة`
          : `لام قمرية: تُكتب وتُنطق ساكنة (الْـ)`,
      };
    }

    // Clean Tanween metadata: exact tanween badge (no false Alif on Taa Marbuta) & unbroken stem
    if (it.tanween_info) {
      const kind = it.tanween_info.kind;
      const badge = kind === "damm" ? "ـٌ" : kind === "kasr" ? "ـٍ" : "ـً";
      it.tanween_info = {
        ...it.tanween_info,
        badge_ar: badge,
        pause_word: it.tanween_info.stem_plain || bare,
      };
    }

    // Clean Hamza final-seat explanation (شاطئ / هادئ: written on Ya because preceded by Kasra)
    if (it.hamza_info) {
      const hIdx = it.hamza_info.index;
      const hCh = it.hamza_info.target_hamza;
      let cue = it.hamza_info.cue_ar || "";
      if (hCh === "ئ" && hIdx === bare.length - 1) {
        cue = "الهمزة متطرفة على الياء (ئ) لأن ما قبلها مكسور";
      } else if (hCh === "ئ") {
        cue = "الهمزة متوسطة على نبرة (ئ) لمناسبة الكسرة";
      }
      it.hamza_info = { ...it.hamza_info, cue_ar: cue };
    }

    // Clean Shadda rule display (avoid أَشْ orthography distortion)
    if (it.shadda_info) {
      const sp = it.shadda_info.split_pair || [];
      it.shadda_info = {
        ...it.shadda_info,
        rule_ar: sp.length === 2
          ? `الحرف المشدَّد (${it.shadda_info.geminated}) = ${sp[0]} + ${sp[1]}`
          : it.shadda_info.cue_ar,
      };
    }

    // Clean colloquial "الحروف الرافسة" in allograph cues
    if (it.allograph_info && typeof it.allograph_info.cue_ar === "string" && it.allograph_info.cue_ar.includes("الرافسة")) {
      it.allograph_info = {
        ...it.allograph_info,
        cue_ar: `الحرف «${it.allograph_info.letter}» يتصل بما قبله فقط ولا يتصل بالحرف الذي بعده`,
      };
    }

    return it;
  });

  return { ...payload, items };
}
