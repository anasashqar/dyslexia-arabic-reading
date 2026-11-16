"""Arabic dyslexia error taxonomy (DECA-informed), skill map, and fixed curriculum interventions.

Maps detected reading/spelling discrepancies to structured Arabic confusion groups
(phonetic/emphatic vs visual dot-differentiated), skill IDs for BKT tracking,
focus letters for selective text adaptation, and targeted behavioral drill prompts.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Set, Tuple

# Arabic visual similarity groups (differing mainly by dots / shape)
VISUAL_GROUPS: Tuple[Set[str], ...] = (
    {"ب", "ت", "ث", "ن", "ي"},
    {"ج", "ح", "خ"},
    {"د", "ذ"},
    {"ر", "ز"},
    {"س", "ش"},
    {"ص", "ض"},
    {"ط", "ظ"},
    {"ع", "غ"},
    {"ف", "ق"},
    {"ه", "ة"},
)

# Arabic articulatory / phonetic proximity groups (emphatics, velars, dentals, glottals)
PHONETIC_GROUPS: Tuple[Set[str], ...] = (
    {"س", "ص"},
    {"ت", "ط"},
    {"د", "ض"},
    {"ذ", "ظ", "ز"},
    {"ق", "ك"},
    {"ه", "ح"},
    {"أ", "إ", "ا", "ع"},
    {"ث", "س"},
    {"ذ", "ز"},
)


@dataclass(frozen=True)
class SkillIntervention:
    """Fixed evidence-aligned curriculum recommendation (no free-form generation)."""

    skill_id: str
    title_ar: str
    strategy_ar: str
    drill_pairs: Tuple[Tuple[str, str], ...]


SKILL_CURRICULUM: Dict[str, SkillIntervention] = {
    "phonetic_emphatics": SkillIntervention(
        skill_id="phonetic_emphatics",
        title_ar="تمييز الحروف المفخّمة والمرقّقة",
        strategy_ar="مقارنة سمعية-نطقية مباشرة بين المخرج المرقّق والمفخّم (س/ص، ت/ط، د/ض) داخل كلمات مألوفة.",
        drill_pairs=(("سار", "صار"), ("تاب", "طاب"), ("درب", "ضرب"), ("سيف", "صيف")),
    ),
    "visual_dots": SkillIntervention(
        skill_id="visual_dots",
        title_ar="التمييز البصري للحروف المتشابهة بالنقاط",
        strategy_ar="تمييز موضع النقاط وعدّها بصرياً قبل نطق الكلمة (ب/ت/ث، ج/ح/خ، ف/ق).",
        drill_pairs=(("كتاب", "كباب"), ("بيت", "بنت"), ("نمر", "تمر"), ("فيل", "قيل")),
    ),
    "omission_tracking": SkillIntervention(
        skill_id="omission_tracking",
        title_ar="التتبّع البصري ومنع إسقاط الكلمات",
        strategy_ar="القراءة المتدرّجة مع تباعد الكلمات ومؤشر تتبّع سطري لإيقاف القفز البصري.",
        drill_pairs=(("صباحا", "صباح"), ("إلى", "على"), ("معه", "منه")),
    ),
    "fluency_hesitation": SkillIntervention(
        skill_id="fluency_hesitation",
        title_ar="تخفيف التردّد وفك البنية الصرفية",
        strategy_ar="تجزئة الكلمة الطويلة إلى سابقة + جذر مع تشكيل انتقائي لموضع الشدّة واللبس فقط.",
        drill_pairs=(("المختبر", "المخبر"), ("فاصطحب", "اصطحب"), ("مسرعة", "مسرعا")),
    ),
}


def letters_share_group(a: str, b: str, groups: Tuple[Set[str], ...]) -> bool:
    """Return True if two Arabic letters belong to the same confusion group."""
    return a != b and any(a in g and b in g for g in groups)


def classify_substitution(expected_word: str, observed_word: str) -> dict:
    """Classify a word-level substitution into phonetic, visual, or general decoding error."""
    exp_chars = list(expected_word)
    obs_chars = list(observed_word)

    import difflib

    matcher = difflib.SequenceMatcher(None, exp_chars, obs_chars)
    phonetic_hits: List[Tuple[str, str]] = []
    visual_hits: List[Tuple[str, str]] = []

    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "replace":
            for ea, ob in zip(exp_chars[i1:i2], obs_chars[j1:j2]):
                if letters_share_group(ea, ob, PHONETIC_GROUPS):
                    phonetic_hits.append((ea, ob))
                if letters_share_group(ea, ob, VISUAL_GROUPS):
                    visual_hits.append((ea, ob))

    if phonetic_hits:
        skill = "phonetic_emphatics"
        err_type = "phonetic_substitution"
        pairs = phonetic_hits
    elif visual_hits:
        skill = "visual_dots"
        err_type = "visual_dot_substitution"
        pairs = visual_hits
    else:
        skill = "fluency_hesitation"
        err_type = "decoding_substitution"
        pairs = []

    focus_letters = sorted({c for pair in pairs for c in pair})
    return {
        "error_type": err_type,
        "skill_id": skill,
        "confused_pairs": pairs,
        "focus_letters": focus_letters,
        "intervention": SKILL_CURRICULUM[skill],
    }


# Consonant map matching MostafaMaroof/wav2vec2-arabic-phoneme-asr tokens
PHONEME_TO_ARABIC: Dict[str, str] = {
    "<": "أ",
    "b": "ب",
    "t": "ت",
    "v": "ث",
    "j": "ج",
    "H": "ح",
    "x": "خ",
    "d": "د",
    "*": "ذ",
    "r": "ر",
    "z": "ز",
    "s": "س",
    "$": "ش",
    "S": "ص",
    "D": "ض",
    "T": "ط",
    "Z": "ظ",
    "E": "ع",
    "g": "غ",
    "f": "ف",
    "q": "ق",
    "k": "ك",
    "l": "ل",
    "m": "م",
    "n": "ن",
    "h": "ه",
    "w": "و",
    "y": "ي",
}

SHORT_VOWELS = {"a", "A", "i", "I", "u", "U"}
LONG_VOWEL_TO_ARABIC: Dict[str, str] = {
    "aa": "ا",
    "AA": "ا",
    "ii": "ي",
    "II": "ي",
    "uu": "و",
    "UU": "و",
}


def phonemes_to_approx_arabic(phoneme_str: str) -> str:
    """Convert space-separated phoneme tokens back to an approximate Arabic letter string."""
    chars: List[str] = []
    for tok in phoneme_str.split():
        if tok in SHORT_VOWELS:
            continue
        if tok in LONG_VOWEL_TO_ARABIC:
            chars.append(LONG_VOWEL_TO_ARABIC[tok])
            continue
        base = tok[0] if len(tok) == 2 and tok[0] == tok[1] else tok
        if base in PHONEME_TO_ARABIC:
            chars.append(PHONEME_TO_ARABIC[base])
    return "".join(chars)


def classify_event(event: dict, prev_word: str | None = None) -> dict | None:
    """Map one WordEvent from ReadingAligner to skill & intervention, or None if ok."""
    status = event.get("status", "ok")
    if status == "ok":
        return None

    word = event["word"]
    if status == "omitted":
        return {
            "word": word,
            "error_type": "omission",
            "skill_id": "omission_tracking",
            "confused_pairs": [],
            "focus_letters": [],
            "intervention": SKILL_CURRICULUM["omission_tracking"],
        }

    if status == "hesitation_or_repeat":
        gap_ph = event.get("gap_phonemes", "")
        approx = phonemes_to_approx_arabic(gap_ph) if gap_ph else ""
        if approx and prev_word and len(approx) >= 2:
            import difflib

            prev_r = difflib.SequenceMatcher(None, prev_word, approx).ratio()
            cur_r = difflib.SequenceMatcher(None, word, approx).ratio()
            if prev_r > cur_r and prev_r >= 0.45:
                sub = classify_substitution(prev_word, approx)
                sub["word"] = f"بعد {prev_word}"
                sub["observed_approx"] = approx
                sub["error_type"] = "hesitation_or_self_correction"
                return sub
        return {
            "word": word,
            "error_type": "hesitation_or_self_correction" if approx else "hesitation_pause",
            "skill_id": "fluency_hesitation",
            "confused_pairs": [],
            "focus_letters": [],
            "observed_approx": approx,
            "intervention": SKILL_CURRICULUM["fluency_hesitation"],
        }

    # mismatch_or_disfluent: compare expected Arabic word against observed phoneme consonants
    ph = event.get("phonemes", "")
    approx = phonemes_to_approx_arabic(ph) if ph else ""
    if approx:
        norm_exp = word.replace("إ", "أ").replace("آ", "ا").replace("ة", "ه").replace("ى", "ي")
        res = classify_substitution(norm_exp, approx)
        res["word"] = word
        res["observed_approx"] = approx
        return res

    return {
        "word": word,
        "error_type": "decoding_substitution",
        "skill_id": "fluency_hesitation",
        "confused_pairs": [],
        "focus_letters": [],
        "intervention": SKILL_CURRICULUM["fluency_hesitation"],
    }
