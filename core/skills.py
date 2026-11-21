"""Arabic dyslexia error taxonomy (evidence-informed), skill map, and targeted interventions.

Maps detected reading discrepancies to error patterns reported in peer-reviewed Arabic
dyslexia literature, skill IDs for BKT tracking, and targeted practice guidance without
diagnostic claims.

Verified peer-reviewed sources:
- Abu-Rabia & Taha (2004), Reading and Writing: reading & spelling error profiles of native
  Arabic dyslexic readers (phonetic, morphological, visual-orthographic: ta marbuta/ha,
  alif maqsura, hamza seats, tanween, shadda).
- Saiegh-Haddad (2007), Applied Psycholinguistics 28(4), 607-625: CV-body + C-coda Arabic
  syllable structure and linguistic constraints on phoneme isolation/deletion.
- Saiegh-Haddad (2018), MAWRID model & Schiff & Saiegh-Haddad (2017): diacritics,
  morphology, diglossia, allography, and connectivity in Arabic word reading.
- Taha, Ibrahim, & Khateb (2013), Writing Systems Research: internal orthographic
  connectivity (22 dual-connectors vs 6 right-only non-connectors) & positional allography.
- Friedmann & Haddad-Hanna (2012, 2014): Arabic Letter Position Dyslexia (form-preserving
  medial letter migrations) and vowel letter dyslexia.
- Tibi & Kirby (2018, 2019): phonological & morphological awareness predictors in Arabic
  (syllable deletion, gemination/shadda, tanween, sun/moon lam assimilation).
- Alamri & Teahan (2017), WANLP: DECA error annotation scheme (omission/addition/substitution/transposition).

STATUS: the rule tables below are literature-inspired heuristics. They were NOT validated on
children and NOT reviewed by a dyslexia specialist. Error type alone cannot identify dyslexia.
"""

from __future__ import annotations

import difflib
import re
from dataclasses import dataclass
from typing import Dict, FrozenSet, List, Set, Tuple

_STRIP_MARKS_RE = re.compile(r"[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED\u0640]")

# Verified Arabic orthographic-phonological letter sets (Saiegh-Haddad 2018; Taha et al. 2013; Tibi & Kirby 2018)
SUN_LETTERS: FrozenSet[str] = frozenset("تثدذرزسشصضطظلن")
MOON_LETTERS: FrozenSet[str] = frozenset("ابجحخعغفقكمهويأإآ")
NON_CONNECTORS: FrozenSet[str] = frozenset("اأإآدذرزوؤةىء")
HIGH_ALLOGRAPH_LETTERS: Tuple[str, ...] = ("ه", "ع", "غ", "ك", "م", "ي", "ق", "ف", "ج", "ح", "خ", "ن")

# Arabic visual & orthographic similarity groups (dots, allographic shapes, ta marbuta, alif maqsura, hamza)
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
    {"ة", "ت", "ه"},  # Taa Marbuta / Taa Maftuha / Haa (Abu-Rabia & Taha 2004)
    {"ى", "ي", "ا"},  # Alif Maqsura / Yaa / Alif (Abu-Rabia & Taha 2004)
    {"أ", "إ", "آ", "ؤ", "ئ", "ء", "ا"},  # Hamza seats & Alif forms (Abu-Rabia & Taha 2004)
    {"ك", "ل"},  # Cursive vertical-stem allograph similarity (Taha, Ibrahim & Khateb 2013)
    {"د", "ر"},  # Right-only non-connector curved shape similarity
    {"ف", "و"},  # Looped-head similarity in isolated/final form
)

# Arabic articulatory / phonetic proximity groups (emphatics, velars, dentals, glottals)
PHONETIC_GROUPS: Tuple[Set[str], ...] = (
    {"س", "ص"},
    {"ت", "ط"},
    {"د", "ض"},
    {"ذ", "ظ", "ز"},
    {"ق", "ك"},
    {"ه", "ح"},
    {"أ", "ع"},
    {"إ", "ع"},
    {"ا", "ع"},
    {"ث", "س"},
    {"ذ", "ز"},
)

# Kuwaiti dialect variants documented in sociophonetic work (qaf realized [g], jim realized [y]).
# The aligner has no [g] symbol for qaf, so [g] may surface as غ/ك/ج: those renderings are kept
# as an UNVALIDATED engineering assumption (check on Kuwaiti child recordings).
# Pairs without a source (ض/ظ, ذ/د, ث/ت) were removed. Teacher confirmation decides; no BKT update on alert.
DIALECT_NEUTRAL_PAIRS: Set[Tuple[str, str]] = {
    ("ق", "غ"),
    ("غ", "ق"),
    ("ق", "ك"),
    ("ق", "ج"),
    ("ج", "ي"),
}

_LONG_VOWEL_CHARS = {"ا", "و", "ي", "ى"}


@dataclass(frozen=True)
class SkillIntervention:
    """Fixed evidence-informed curriculum recommendation (no clinical/diagnostic claims)."""

    skill_id: str
    title_ar: str
    strategy_ar: str
    drill_pairs: Tuple[Tuple[str, str], ...]


SKILL_CURRICULUM: Dict[str, SkillIntervention] = {
    "phonetic_emphatics": SkillIntervention(
        skill_id="phonetic_emphatics",
        title_ar="التمييز الصوتي ومخارج الحروف الفصحى",
        strategy_ar="تدريب سمعي-بصري على المخارج المتقاربة والتفخيم والترقيق (س/ص، ت/ط، د/ض، ح/ه) مع مراعاة الفروق اللهجية.",
        drill_pairs=(("سار", "صار"), ("تاب", "طاب"), ("درب", "ضرب"), ("سيف", "صيف")),
    ),
    "vowel_diacritics": SkillIntervention(
        skill_id="vowel_diacritics",
        title_ar="ضبط الحركات القصيرة والمدود والتنوين",
        strategy_ar="تمييز طول الصائت بين الحركة القصيرة والمد الطويل والشدّة داخل كلمات مشكولة لمنع التقصير والتطويل (بحر/بحار).",
        drill_pairs=(("بَحْر", "بِحَار"), ("كَتَبَ", "كِتَاب"), ("عَمَ", "عَمَّ"), ("فَتَحَ", "فَتْحَة")),
    ),
    "visual_dots": SkillIntervention(
        skill_id="visual_dots",
        title_ar="التمييز الإملائي وموضع الحرف والنقاط",
        strategy_ar="تثبيت ترتيب الحروف الوسطى (يعملون/يعلمون) وتمييز النقاط والرسم داخل الكلمة المتصلة دون تشويه الصورة الصحيحة.",
        drill_pairs=(("كتاب", "كباب"), ("يعملون", "يعلمون"), ("بيت", "بنت"), ("فيل", "قيل")),
    ),
    "morphological_structure": SkillIntervention(
        skill_id="morphological_structure",
        title_ar="البنية الصرفية: الجذر والوزن والزوائد",
        strategy_ar="تمييز السوابق واللواحق والجذر المشترك (الـ، وـ، ـة، كتاب/مكتبة) لرفع دقة القراءة المتصلة.",
        drill_pairs=(("تفاحة", "تفاح"), ("المكتبة", "مكتبة"), ("فاصطحب", "اصطحب"), ("كاتب", "كتاب")),
    ),
    "omission_tracking": SkillIntervention(
        skill_id="omission_tracking",
        title_ar="التتبّع البصري ومنع الحذف والإضافة",
        strategy_ar="مؤشر تتبّع سطري من اليمين لليسار مع الانتباه لنهاية الكلمة (الجانب الأيسر) وسياق الجملة لمنع إسقاط الكلمات أو أواخرها.",
        drill_pairs=(("صباحا", "صباح"), ("بابا", "باب"), ("إلى", "على"), ("أكلت", "أت")),
    ),
    "fluency_hesitation": SkillIntervention(
        skill_id="fluency_hesitation",
        title_ar="الطلاقة والإيقاع القرائي وتخفيف التردد",
        strategy_ar="قراءة مقاطع الكلمة المتصلة بإيقاع هادئ ثم تثبيتها داخل عبارة الجملة نفسها لتسريع الاستدعاء دون ضغط زمني.",
        drill_pairs=(("معه", "حمل معه"), ("العلوم", "كتاب العلوم"), ("سالم", "ذهب سالم")),
    ),
}


# Unified error codes (the 8 standard early-grade oral-reading codes; see docs/framework.md).
ERROR_CODES: Tuple[str, ...] = (
    "hesitation", "omission", "self_correction", "substitution", "repetition", "insertion", "reversal", "unclear",
)

# error_type (finer, kept for backward compatibility) -> code. Simplification: every word-level
# substitution flavour (phonetic, dots, vowel, morphological, guessing) is "substitution".
ERROR_TYPE_TO_CODE: Dict[str, str] = {
    "omission": "omission", "intra_word_omission": "omission", "intra_word_addition": "insertion",
    "hesitation_pause": "hesitation", "hesitation_or_self_correction": "self_correction",
    "letter_transposition": "reversal", "vowel_migration": "reversal", "unclear_pronunciation": "unclear",
    "phonetic_substitution": "substitution", "visual_dot_substitution": "substitution",
    "vowel_length_or_diacritic": "substitution", "morphological_substitution": "substitution",
    "lexical_or_guessing_substitution": "substitution", "decoding_substitution": "substitution",
}

# core.phonetics WordPhonemes.kind -> code
PHONEME_KIND_TO_CODE: Dict[str, str] = {
    "swap": "reversal", "consonant": "substitution", "vowel": "substitution", "dialect": "substitution",
    "omission": "omission", "addition": "insertion", "unclear": "unclear",
}


def code_for_error_type(error_type: str) -> str:
    return ERROR_TYPE_TO_CODE.get(error_type, "unclear")


def code_for_phoneme_kind(kind: str) -> str | None:
    """Code of a phoneme-level verdict; None when the word was read correctly."""
    return PHONEME_KIND_TO_CODE.get(kind)


def letters_share_group(a: str, b: str, groups: Tuple[Set[str], ...]) -> bool:
    """Return True if two Arabic letters belong to the same confusion group."""
    return a != b and any(a in g and b in g for g in groups)


def _is_dialect_pair(pairs: List[Tuple[str, str]]) -> bool:
    """Return True when every substituted pair is a documented Gulf/Kuwaiti dialectal alternation."""
    return bool(pairs) and all((a, b) in DIALECT_NEUTRAL_PAIRS for a, b in pairs)


def _strip_marks_keep_orthography(word: str) -> str:
    """Strip diacritics and tatweel while PRESERVING ة/ه, ى/ي, and Hamza forms for error classification."""
    return _STRIP_MARKS_RE.sub("", word.strip())


def _is_lam_alif_reversal(exp_raw: str, obs_raw: str) -> bool:
    """Detect common Arabic ال <-> لا ligature reversal (e.g. الإسلام <-> لاسلام, العب <-> لاعب)."""
    e_lo = exp_raw.replace("أ", "ا").replace("إ", "ا").replace("آ", "ا")
    o_lo = obs_raw.replace("أ", "ا").replace("إ", "ا").replace("آ", "ا")
    if ("ال" in e_lo and "لا" in o_lo and e_lo.replace("ال", "لا", 1) == o_lo) or (
        "لا" in e_lo and "ال" in o_lo and e_lo.replace("لا", "ال", 1) == o_lo
    ):
        return True
    # Definite prefix ال + hamza-alif (الإسلام -> لاسلام)
    if e_lo.startswith("الا") and o_lo.startswith("لا") and e_lo[3:] == o_lo[2:]:
        return True
    return False


def classify_substitution(expected_word: str, observed_word: str) -> dict:
    """Classify a word-level reading discrepancy into evidence-based Arabic dyslexia skills."""
    exp_raw = _strip_marks_keep_orthography(expected_word)
    obs_raw = _strip_marks_keep_orthography(observed_word)
    exp_chars = list(exp_raw)
    obs_chars = list(obs_raw)

    # 0. Lam-Alif (ال <-> لا) ligature transposition
    if exp_raw != obs_raw and _is_lam_alif_reversal(exp_raw, obs_raw):
        return {
            "error_type": "letter_transposition",
            "skill_id": "visual_dots",
            "confused_pairs": [("ا", "ل")],
            "focus_letters": ["ا", "ل"],
            "dialect_alert": False,
            "dialect_note_ar": "",
            "intervention": SKILL_CURRICULUM["visual_dots"],
        }

    # 1. Letter-position transposition / vowel migration (same letter multiset, different order)
    if len(exp_chars) >= 3 and len(exp_chars) == len(obs_chars) and exp_chars != obs_chars and sorted(exp_chars) == sorted(obs_chars):
        diff_indices = [i for i, (ea, ob) in enumerate(zip(exp_chars, obs_chars)) if ea != ob]
        swapped_chars = sorted({exp_chars[i] for i in diff_indices})
        if any(ch in _LONG_VOWEL_CHARS for ch in swapped_chars):
            skill = "vowel_diacritics"
            err_type = "vowel_migration"
        else:
            skill = "visual_dots"
            err_type = "letter_transposition"
        return {
            "error_type": err_type,
            "skill_id": skill,
            "confused_pairs": [(exp_chars[i], obs_chars[i]) for i in diff_indices[:2]],
            "focus_letters": swapped_chars,
            "dialect_alert": False,
            "dialect_note_ar": "",
            "intervention": SKILL_CURRICULUM[skill],
        }

    # 1b. Tanween-as-Noon orthographic confusion (Abu-Rabia & Taha 2004; Tibi & Kirby 2018):
    # e.g. قلما -> قلمن, كتاب -> كتابن
    if len(exp_raw) >= 3 and obs_raw.endswith("ن") and not exp_raw.endswith("ن"):
        if (exp_raw.endswith("ا") and obs_raw[:-1] == exp_raw[:-1]) or obs_raw[:-1] == exp_raw:
            return {
                "error_type": "vowel_length_or_diacritic",
                "skill_id": "vowel_diacritics",
                "confused_pairs": [],
                "focus_letters": ["ن"],
                "dialect_alert": False,
                "dialect_note_ar": "",
                "intervention": SKILL_CURRICULUM["vowel_diacritics"],
            }

    matcher = difflib.SequenceMatcher(None, exp_chars, obs_chars)
    phonetic_hits: List[Tuple[str, str]] = []
    visual_hits: List[Tuple[str, str]] = []
    vowel_focus: List[str] = []
    morph_focus: List[str] = []
    omission_focus: List[str] = []
    unmapped_replaces: List[Tuple[str, str]] = []

    raw_exp_chars = exp_chars
    n_exp = len(exp_chars)

    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "replace":
            for ea, ob in zip(exp_chars[i1:i2], obs_chars[j1:j2]):
                if letters_share_group(ea, ob, PHONETIC_GROUPS):
                    phonetic_hits.append((ea, ob))
                elif letters_share_group(ea, ob, VISUAL_GROUPS):
                    visual_hits.append((ea, ob))
                else:
                    unmapped_replaces.append((ea, ob))
        elif tag in ("delete", "insert"):
            seg = exp_chars[i1:i2] if tag == "delete" else obs_chars[j1:j2]
            raw_seg = raw_exp_chars[i1:i2] if tag == "delete" else seg
            at_prefix = i1 == 0 and i2 <= 3
            at_suffix = i2 == n_exp and i1 >= max(1, n_exp - 2)
            is_medial = i1 > 0 and i2 < n_exp
            seg_str = "".join(seg)
            raw_str = "".join(raw_seg)

            # Sun-Lam assimilation / Moon-Lam omission inside initial ال
            is_lam_in_al = (
                tag == "delete"
                and i1 == 1
                and seg_str == "ل"
                and exp_raw.startswith("ال")
                and len(exp_raw) >= 4
                and exp_raw[2] in (SUN_LETTERS | MOON_LETTERS)
            )
            if is_lam_in_al:
                morph_focus.extend(["ل", exp_raw[2]])
            elif is_medial and all(ch in _LONG_VOWEL_CHARS for ch in seg):
                vowel_focus.extend(seg)
            elif at_prefix and seg_str in ("ا", "ال", "و", "ف", "ب", "ك", "ل") and (n_exp - len(seg)) >= 3:
                morph_focus.extend(seg)
            elif at_suffix and raw_str in ("ة", "ات", "ون", "ين", "ان", "ها", "هم", "ه") and (n_exp - len(seg)) >= 3:
                morph_focus.extend(raw_seg)
            elif tag == "delete":
                omission_focus.extend(seg)
            else:
                if all(ch in _LONG_VOWEL_CHARS for ch in seg):
                    vowel_focus.extend(seg)
                else:
                    morph_focus.extend(seg)

    dialect_alert = False
    dialect_note = ""

    if phonetic_hits:
        skill = "phonetic_emphatics"
        err_type = "phonetic_substitution"
        pairs = phonetic_hits
        focus_letters = sorted({c for pair in pairs for c in pair})
        if _is_dialect_pair(pairs):
            dialect_alert = True
            dialect_note = "قد يكون نطقاً لهجياً كويتياً (مثل ق تُنطق g، أو ج تُنطق ي) — تأكد بالسماع قبل التثبيت."
    elif visual_hits:
        skill = "visual_dots"
        err_type = "visual_dot_substitution"
        pairs = visual_hits
        focus_letters = sorted({c for pair in pairs for c in pair})
    elif unmapped_replaces and _is_dialect_pair(unmapped_replaces):
        skill = "phonetic_emphatics"
        err_type = "phonetic_substitution"
        pairs = unmapped_replaces
        focus_letters = sorted({c for pair in pairs for c in pair})
        dialect_alert = True
        dialect_note = "قد يكون نطقاً لهجياً كويتياً (مثل ق تُنطق g، أو ج تُنطق ي) — تأكد بالسماع قبل التثبيت."
    elif matcher.ratio() < 0.40:
        skill = "fluency_hesitation"
        err_type = "lexical_or_guessing_substitution"
        pairs = []
        focus_letters = []
    elif vowel_focus:
        skill = "vowel_diacritics"
        err_type = "vowel_length_or_diacritic"
        pairs = []
        focus_letters = sorted(set(vowel_focus))
    elif morph_focus:
        skill = "morphological_structure"
        err_type = "morphological_substitution"
        pairs = []
        focus_letters = sorted(set(morph_focus))
    elif omission_focus:
        skill = "omission_tracking"
        err_type = "intra_word_omission"
        pairs = []
        focus_letters = sorted(set(omission_focus))
    else:
        skill = "fluency_hesitation"
        err_type = "lexical_or_guessing_substitution" if matcher.ratio() < 0.35 else "decoding_substitution"
        pairs = []
        focus_letters = []

    return {
        "error_type": err_type,
        "skill_id": skill,
        "confused_pairs": pairs,
        "focus_letters": focus_letters,
        "dialect_alert": dialect_alert,
        "dialect_note_ar": dialect_note,
        "intervention": SKILL_CURRICULUM[skill],
    }


# Consonant map matching MostafaMaroof/wav2vec2-arabic-phoneme-asr tokens
PHONEME_TO_ARABIC: Dict[str, str] = {
    "<": "أ",
    "b": "ب",
    "t": "ت",
    "^": "ث",
    "th": "ث",
    "sh": "ش",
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


DIALECT_NOTE_AR = "قد يكون نطقاً لهجياً كويتياً (مثل ق تُنطق g، أو ج تُنطق ي) — تأكد بالسماع قبل التثبيت."


def classify_phoneme_result(word: str, ph: dict) -> dict:
    """Map a phoneme-level analysis (core.phonetics) to the error taxonomy and skills."""
    from core.phonetics import base_of, is_vowel, token_letter, tokens_to_arabic

    ops = ph.get("ops", [])
    expected = ph.get("expected", "").split()
    kind = ph.get("kind", "unclear")
    pairs: List[Tuple[str, str]] = []
    focus: List[str] = []
    dialect_alert = False

    def letter(tok: str) -> str:
        return token_letter(tok) if tok else ""

    def carrier(idx: int) -> str:
        """Consonant letter carrying a vowel at expected index idx."""
        for k in range(idx - 1, -1, -1):
            if not is_vowel(expected[k]):
                return letter(expected[k])
        return ""

    if kind == "swap":
        o = next(x for x in ops if x["op"] == "swap")
        a, b = expected[o["exp_idx"]], expected[o["exp_idx"] + 1]
        pairs = [(letter(a), letter(b))]
        focus = [letter(a), letter(b)]
        err_type, skill = "letter_transposition", "visual_dots"
    elif kind == "consonant":
        o = next(x for x in ops if x["op"] == "sub" and x["kind"] in ("consonant", "mixed"))
        a, b = letter(base_of(o["exp"])), letter(base_of(o["obs"]))
        pairs = [(a, b)]
        focus = [a, b]
        if letters_share_group(a, b, PHONETIC_GROUPS):
            err_type, skill = "phonetic_substitution", "phonetic_emphatics"
        elif letters_share_group(a, b, VISUAL_GROUPS):
            err_type, skill = "visual_dot_substitution", "visual_dots"
        else:
            err_type, skill = "decoding_substitution", "fluency_hesitation"
    elif kind == "omission":
        dels = [x for x in ops if x["op"] == "del" and not is_vowel(x["exp"])]
        focus = [letter(x["exp"]) for x in dels]
        err_type, skill = "intra_word_omission", "omission_tracking"
    elif kind == "addition":
        focus = [letter(x["obs"]) for x in ops if x["op"] == "ins"]
        err_type, skill = "intra_word_addition", "omission_tracking"
    elif kind == "vowel":
        focus = [carrier(x["exp_idx"]) if is_vowel(x["exp"]) else letter(x["exp"]) for x in ops if x["exp_idx"] >= 0]
        err_type, skill = "vowel_length_or_diacritic", "vowel_diacritics"
    elif kind == "dialect":
        o = next(x for x in ops if x["kind"] == "dialect")
        pairs = [(letter(base_of(o["exp"])), letter(base_of(o["obs"])))]
        focus = list(pairs[0])
        err_type, skill = "phonetic_substitution", "phonetic_emphatics"
        dialect_alert = True
    else:
        err_type, skill = "unclear_pronunciation", "fluency_hesitation"

    ops_view = [{"op": x["op"], "kind": x["kind"], "exp": tokens_to_arabic([x["exp"]]) if not is_vowel(x["exp"]) else letter(x["exp"]),
                 "obs": tokens_to_arabic([x["obs"]]) if x["obs"] and not is_vowel(x["obs"]) else letter(x["obs"])} for x in ops]
    return {
        "word": word,
        "error_type": err_type,
        "code": code_for_phoneme_kind(kind) or code_for_error_type(err_type),
        "skill_id": skill,
        "confused_pairs": pairs,
        "focus_letters": sorted({f for f in focus if f}),
        "dialect_alert": dialect_alert,
        "dialect_note_ar": DIALECT_NOTE_AR if dialect_alert else "",
        "observed_approx": tokens_to_arabic(ph.get("observed", "").split()),
        "expected_approx": tokens_to_arabic(expected),
        "confidence_band": ph.get("band", "low"),
        "phoneme_kind": kind,
        "phoneme_ops": ops_view,
        "intervention": SKILL_CURRICULUM[skill],
    }


def classify_event(event: dict, prev_word: str | None = None) -> dict | None:
    """Map one WordEvent from ReadingAligner to skill & intervention (with its error `code`), or None if ok."""
    res = _classify_event(event, prev_word)
    if res is not None and "code" not in res:
        res["code"] = code_for_error_type(res.get("error_type", ""))
    return res


def _classify_event(event: dict, prev_word: str | None = None) -> dict | None:
    status = event.get("status", "ok")
    if status == "ok":
        return None

    word = event["word"]
    if status == "omitted":
        return {
            "word": word,
            "error_type": "omission",
            "code": "omission",
            "skill_id": "omission_tracking",
            "confused_pairs": [],
            "focus_letters": [],
            "intervention": SKILL_CURRICULUM["omission_tracking"],
        }

    if status == "hesitation_or_repeat":
        gap_ph = event.get("gap_phonemes", "")
        approx = phonemes_to_approx_arabic(gap_ph) if gap_ph else ""
        code = "self_correction" if approx else "hesitation"
        if approx and len(approx) >= 2:
            import difflib

            prev_r = difflib.SequenceMatcher(None, prev_word, approx).ratio() if prev_word else 0.0
            cur_r = difflib.SequenceMatcher(None, word, approx).ratio()
            if prev_word and prev_r > cur_r and prev_r >= 0.45:
                sub = classify_substitution(prev_word, approx)
                sub["word"] = f"بعد {prev_word}"
                sub["observed_approx"] = approx
                sub["error_type"] = "hesitation_or_self_correction"
                sub["code"] = "self_correction"  # gap speech resembles the previous word
                return sub
            if cur_r > prev_r and cur_r >= 0.45:
                code = "repetition"  # gap speech repeats the word about to be read
            elif approx:
                code = "unclear"  # speech in the gap that matches neither neighbour
        return {
            "word": word,
            "error_type": "hesitation_or_self_correction" if approx else "hesitation_pause",
            "code": code,
            "skill_id": "fluency_hesitation",
            "confused_pairs": [],
            "focus_letters": [],
            "observed_approx": approx,
            "intervention": SKILL_CURRICULUM["fluency_hesitation"],
        }

    ph_res = event.get("ph")
    if ph_res and ph_res.get("kind", "ok") != "ok":
        return classify_phoneme_result(word, ph_res)

    # mismatch_or_disfluent: compare expected Arabic word against observed phoneme string
    ph = event.get("phonemes", "")
    approx = phonemes_to_approx_arabic(ph) if ph else ""
    if approx:
        res = classify_substitution(word, approx)
        res["word"] = word
        res["observed_approx"] = approx
        return res

    return {
        "word": word,
        "error_type": "decoding_substitution",
        "skill_id": "fluency_hesitation",
        "confused_pairs": [],
        "focus_letters": [],
        "dialect_alert": False,
        "dialect_note_ar": "",
        "intervention": SKILL_CURRICULUM["fluency_hesitation"],
    }
