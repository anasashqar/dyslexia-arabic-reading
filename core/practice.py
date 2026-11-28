"""Generate personalized, peer-reviewed Arabic dyslexia practice items from confirmed errors.

Pedagogical & scientific principles enforced here:
1. Positive orthographic mapping: avoid exposing dyslexic learners to misspelled non-words in UI drills;
   instead provide connected letter-cloze slots (`masked_word`, `letter_options`), Arabic dot metadata
   (`dot_info`), positional allographs (`allograph_info`), and real-word passage choices.
2. Peer-reviewed Arabic phonological & orthographic features:
   - Saiegh-Haddad (2007, 2018): CV-body + C-coda syllabification (Sukun closed syllables, Shadda splitting),
     diglossia-aware cues, allography, and connectivity.
   - Taha, Ibrahim, & Khateb (2013): 4 positional letter allographs & 6 right-only non-connectors (ا د ذ ر ز و).
   - Friedmann & Haddad-Hanna (2012, 2014): form-preserving medial letter transpositions (`transposition_info`).
   - Abu-Rabia & Taha (2004): ta marbuta/ha, alif maqsura, hamza seats, tanween vs noon, shadda.
   - Tibi & Kirby (2018, 2019): Sun/Moon Lam assimilation, syllable deletion, gemination, nunation.
"""

from __future__ import annotations

import random
import re
from typing import Callable, Dict, List, Optional, Set, Tuple

from core.adapter import DAMMA, FATHA, KASRA, SHADDA, SUKUN, TANWEEN_FATH, split_base_and_marks
from core.curriculum import HIGH_FREQ_SIGHT_WORDS
from core.skills import (
    HIGH_ALLOGRAPH_LETTERS,
    MOON_LETTERS,
    NON_CONNECTORS,
    PHONETIC_GROUPS,
    SUN_LETTERS,
    VISUAL_GROUPS,
    code_for_error_type,
)

TANWEEN_DAM = "\u064C"
TANWEEN_KASR = "\u064D"
TANWEEN_MARKS = {TANWEEN_FATH, TANWEEN_DAM, TANWEEN_KASR}
HAMZA_SEAT_CHARS: Tuple[str, ...] = ("أ", "إ", "آ", "ؤ", "ئ", "ء")
TA_HA_ENDINGS: Tuple[str, ...] = ("ة", "ت", "ه")

# Curated Arabic high-frequency functional / sight words bank (36 vocalized words from core.curriculum)
SIGHT_WORDS_BANK: Tuple[str, ...] = HIGH_FREQ_SIGHT_WORDS

_ALL_GROUPS: Tuple[Set[str], ...] = VISUAL_GROUPS + PHONETIC_GROUPS
_DIACRITICS = re.compile(r"[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED]")
_EDGE_PUNCT = re.compile(r"^[\s،.؟!؛:\"'()\[\]\-–—«»]+|[\s،.؟!؛:\"'()\[\]\-–—«»]+$")
_NON_LEFT_JOINERS = set(NON_CONNECTORS)
_DEFINITE_PREFIXES = ("وال", "فال", "بال", "كال", "لل", "ال")
_ATTACHED_SUFFIXES = ("ات", "ون", "ين", "ان", "ها", "هم", "ة")

# Contextual positional allograph table (Taha, Ibrahim & Khateb 2013; Saiegh-Haddad 2018)
# Right-only non-connectors (ا د ذ ر ز و + variants) never join to the left.
def _allograph_forms_for(ch: str) -> Dict[str, str]:
    if ch in _NON_LEFT_JOINERS:
        return {"isolated": ch, "initial": ch, "medial": f"\u0640{ch}", "final": f"\u0640{ch}"}
    return {"isolated": ch, "initial": f"{ch}\u0640", "medial": f"\u0640{ch}\u0640", "final": f"\u0640{ch}"}


_ALLOGRAPH_CONFUSABLES: Dict[str, Tuple[str, ...]] = {
    "ه": ("م", "ع", "ف"),
    "ع": ("غ", "ح", "م"),
    "غ": ("ع", "خ", "ف"),
    "ك": ("ل", "د", "ت"),
    "ل": ("ك", "ا", "ن"),
    "م": ("ه", "ع", "و"),
    "ي": ("ب", "ن", "ت"),
    "ق": ("ف", "و", "ع"),
    "ف": ("ق", "و", "ب"),
    "ج": ("ح", "خ", "ع"),
    "ح": ("ج", "خ", "ع"),
    "خ": ("ح", "ج", "غ"),
    "ن": ("ب", "ت", "ي"),
    "ب": ("ت", "ن", "ي"),
    "ت": ("ب", "ث", "ة"),
    "ث": ("ت", "ش", "ب"),
    "س": ("ش", "ص", "ن"),
    "ش": ("س", "ث", "ض"),
    "ص": ("ض", "س", "ط"),
    "ض": ("ص", "ظ", "د"),
    "ط": ("ظ", "ص", "د"),
    "ظ": ("ط", "ض", "ذ"),
    "د": ("ذ", "ر", "و"),
    "ذ": ("د", "ز", "ر"),
    "ر": ("ز", "د", "و"),
    "ز": ("ر", "ذ", "و"),
    "و": ("ر", "ف", "د"),
    "ا": ("ل", "د", "أ"),
    "أ": ("إ", "آ", "ا"),
    "إ": ("أ", "آ", "ا"),
    "ة": ("ه", "ت", "و"),
    "ى": ("ي", "ا", "و"),
}

_FORM_LABELS_AR: Dict[str, str] = {
    "isolated": "منفرد",
    "initial": "أول الكلمة",
    "medial": "وسط الكلمة",
    "final": "آخر الكلمة",
}

# Curated MSA Grade 1-4 rhyme & final-rime families (42 families / 126 vocalized words; Saiegh-Haddad 2007; Tibi & Kirby 2018)
# Strict phonological rule: rhyme_a and rhyme_b share the EXACT final Arabic rime (-VC/-VVC + ending letter),
# while odd_one_out has a completely distinct final consonant and rime.
RHYME_FAMILIES: Tuple[Tuple[Tuple[str, ...], Tuple[str, str, str]], ...] = (
    (("قلم", "علم", "قلما", "وقلما"), ("قَلَمٌ", "عَلَمٌ", "سَمَكٌ")),
    (("كتاب", "سحاب", "باب", "بابا"), ("كِتَابٌ", "سَحَابٌ", "قَمَرٌ")),
    (("المدرسة", "مدرسة", "المكتبة", "مكتبة"), ("مَدْرَسَةٌ", "مِكْنَسَةٌ", "قِطَارٌ")),
    (("بحر", "نهر", "زهر"), ("نَهْرٌ", "زَهْرٌ", "شَمْسٌ")),
    (("بيت", "زيت"), ("بَيْتٌ", "زَيْتٌ", "قَمَرٌ")),
    (("جمل", "جبل", "عسل"), ("جَمَلٌ", "عَمَلٌ", "دِيكٌ")),
    (("صباح", "صباحا", "مصباح", "مفتاح"), ("صَبَاحٌ", "مِفْتَاحٌ", "دَفْتَرٌ")),
    (("العلوم", "علوم", "نجوم", "غيوم"), ("عُلُومٌ", "نُجُومٌ", "جِسْرٌ")),
    (("حصان", "بستان", "رمان", "فنجان"), ("حِصَانٌ", "بُسْتَانٌ", "زَهْرَةٌ")),
    (("ملعب", "ثعلب"), ("مَرْكَبٌ", "كَوْكَبٌ", "سَفِينَةٌ")),
    (("طبل", "حبل"), ("طَبْلٌ", "حَبْلٌ", "نَجْمَةٌ")),
    (("الشارع", "شارع", "مزارع"), ("شَارِعٌ", "مُزَارِعٌ", "تُفَّاحٌ")),
    (("سالم", "عالم", "حالم"), ("سَالِمٌ", "عَالِمٌ", "خَرُوفٌ")),
    (("صديق", "طريق", "عميق"), ("صَدِيقٌ", "طَرِيقٌ", "غَزَالٌ")),
    (("قطار", "نهار", "منار"), ("قِطَارٌ", "نَهَارٌ", "ضِفْدَعٌ")),
    (("شمس", "همس", "خمس"), ("شَمْسٌ", "هَمْسٌ", "قَلَمٌ")),
    (("قمر", "ثمر", "مطر"), ("قَمَرٌ", "ثَمَرٌ", "كِتَابٌ")),
    (("رمل", "نمل"), ("رَمْلٌ", "نَمْلٌ", "فَانُوسٌ")),
    (("فراشة", "شاشة"), ("فَرَاشَةٌ", "شَاشَةٌ", "طَائِرٌ")),
    (("نحلة", "رحلة"), ("نَحْلَةٌ", "رِحْلَةٌ", "صَقْرٌ")),
    (("شجرة", "ثمرة", "بقرة"), ("شَجَرَةٌ", "ثَمَرَةٌ", "مِفْتَاحٌ")),
    (("وردة", "زهرة", "شجرة"), ("زَهْرَةٌ", "شَجَرَةٌ", "قَارِبٌ")),
    (("توت", "حوت", "بيوت"), ("تُوتٌ", "حُوتٌ", "عَسَلٌ")),
    (("فيل", "نيل", "جميل"), ("فِيلٌ", "نِيلٌ", "بَابٌ")),
    (("ديك", "شريك"), ("دِيكٌ", "شَرِيكٌ", "وَرْدَةٌ")),
    (("بطة", "قطة", "محطة"), ("بَطَّةٌ", "قِطَّةٌ", "جَمَلٌ")),
    (("سفينة", "مدينة", "ثمين"), ("سَفِينَةٌ", "مَدِينَةٌ", "كُرْسِيٌّ")),
    (("حقيبة", "قريبة", "طبيبة"), ("حَقِيبَةٌ", "قَرِيبَةٌ", "عُصْفُورٌ")),
    (("حديقة", "صديقة", "دقيقة"), ("حَدِيقَةٌ", "صَدِيقَةٌ", "مَطَرٌ")),
    (("خروف", "ظروف", "حروف"), ("خَرُوفٌ", "حُرُوفٌ", "نَجْمَةٌ")),
    (("غزال", "جبال", "رمال"), ("غَزَالٌ", "جِبَالٌ", "ثَلْجٌ")),
    (("غراب", "تراب", "شراب"), ("غُرَابٌ", "تُرَابٌ", "مِقَصٌّ")),
    (("طائر", "زائر", "سائر"), ("طَائِرٌ", "زَائِرٌ", "حِصَانٌ")),
    (("صقر", "بدر", "فجر"), ("بَدْرٌ", "صَدْرٌ", "تُفَّاحٌ")),
    (("ثلج", "برج", "درج"), ("بُرْجٌ", "دُرْجٌ", "قَمَرٌ")),
    (("جسر", "نسر", "قصر"), ("جِسْرٌ", "نَسْرٌ", "زَيْتُونٌ")),
    (("فانوس", "طاووس", "قاموس"), ("فَانُوسٌ", "قَامُوسٌ", "رَمْلٌ")),
    (("عصفور", "نور", "طيور"), ("عُصْفُورٌ", "طُيُورٌ", "بَيْتٌ")),
    (("مصباح", "تفاح", "نجاح"), ("مِصْبَاحٌ", "تُفَّاحٌ", "سَمَكٌ")),
    (("رمان", "أمان", "مكان"), ("رُمَّانٌ", "مَكَانٌ", "دَفْتَرٌ")),
    (("ولد", "بلد", "شاطئ", "هادئ"), ("وَلَدٌ", "بَلَدٌ", "قَلْعَةٌ")),
    (("مسرح", "فرح", "مرح"), ("فَرَحٌ", "مَرَحٌ", "نَهْرٌ")),
)

# Arabic dot (I'jam) metadata for multisensory Dot-Constructor game mechanics
LETTER_DOT_INFO: Dict[str, dict] = {
    "ب": {"rasm": "ٮ", "dots": 1, "pos": "below"},
    "ت": {"rasm": "ٮ", "dots": 2, "pos": "above"},
    "ث": {"rasm": "ٮ", "dots": 3, "pos": "above"},
    "ن": {"rasm": "ں", "dots": 1, "pos": "above"},
    "ي": {"rasm": "ى", "dots": 2, "pos": "below"},
    "ج": {"rasm": "ح", "dots": 1, "pos": "middle"},
    "ح": {"rasm": "ح", "dots": 0, "pos": "none"},
    "خ": {"rasm": "ح", "dots": 1, "pos": "above"},
    "د": {"rasm": "د", "dots": 0, "pos": "none"},
    "ذ": {"rasm": "د", "dots": 1, "pos": "above"},
    "ر": {"rasm": "ر", "dots": 0, "pos": "none"},
    "ز": {"rasm": "ر", "dots": 1, "pos": "above"},
    "س": {"rasm": "س", "dots": 0, "pos": "none"},
    "ش": {"rasm": "س", "dots": 3, "pos": "above"},
    "ص": {"rasm": "ص", "dots": 0, "pos": "none"},
    "ض": {"rasm": "ص", "dots": 1, "pos": "above"},
    "ط": {"rasm": "ط", "dots": 0, "pos": "none"},
    "ظ": {"rasm": "ط", "dots": 1, "pos": "above"},
    "ع": {"rasm": "ع", "dots": 0, "pos": "none"},
    "غ": {"rasm": "ع", "dots": 1, "pos": "above"},
    "ف": {"rasm": "ڡ", "dots": 1, "pos": "above"},
    "ق": {"rasm": "ٯ", "dots": 2, "pos": "above"},
    "ة": {"rasm": "ه", "dots": 2, "pos": "above"},
    "ه": {"rasm": "ه", "dots": 0, "pos": "none"},
}


def _strip_tashkeel(text: str) -> str:
    return _DIACRITICS.sub("", text)


def _normalize_passage_token(word: str) -> str:
    """Strip diacritics and surrounding punctuation from a passage token."""
    return _EDGE_PUNCT.sub("", _strip_tashkeel(word.strip()))


def clean_target_word(word: str) -> str:
    """Normalize a diagnostic word label (e.g. 'بعد كتاب' -> 'كتاب')."""
    w = word.strip()
    if w.startswith("بعد "):
        w = w[4:].strip()
    return _normalize_passage_token(w)


def _groups_for_letter(letter: str, prefer: str = "any") -> List[Set[str]]:
    """Return confusion groups containing *letter*, ordered by preference."""
    if prefer == "visual":
        ordered = VISUAL_GROUPS + PHONETIC_GROUPS
    elif prefer == "phonetic":
        ordered = PHONETIC_GROUPS + VISUAL_GROUPS
    else:
        ordered = _ALL_GROUPS
    return [g for g in ordered if letter in g]


def _swap_letter(word: str, index: int, replacement: str) -> str:
    chars = list(word)
    chars[index] = replacement
    return "".join(chars)


def find_focus_index(
    word: str,
    confused_pairs: List[Tuple[str, str]],
    focus_letters: List[str],
) -> int:
    """Return the index of the primary confusable letter in *word*, or 0 as fallback."""
    bare = clean_target_word(word)
    if not bare:
        return -1

    for expected_char, _ in confused_pairs:
        idx = bare.find(expected_char)
        if idx >= 0:
            return idx

    for fl in focus_letters:
        idx = bare.find(fl)
        if idx >= 0:
            return idx

    start_pos = 2 if bare.startswith("ال") and len(bare) > 2 else 0
    for idx in range(start_pos, len(bare)):
        if _groups_for_letter(bare[idx]):
            return idx
    for idx in range(0, start_pos):
        if _groups_for_letter(bare[idx]):
            return idx
    return 0


def build_connected_cloze(bare_word: str, focus_idx: int) -> Tuple[str, str, str]:
    """Split *bare_word* at *focus_idx* preserving natural Arabic joining tatweels."""
    if not bare_word or focus_idx < 0 or focus_idx >= len(bare_word):
        return bare_word, "", f"[{bare_word}]"
    raw_pre = bare_word[:focus_idx]
    raw_suf = bare_word[focus_idx + 1 :]
    pre = f"{raw_pre}\u0640" if (raw_pre and raw_pre[-1] not in _NON_LEFT_JOINERS) else raw_pre
    suf = f"\u0640{raw_suf}" if (raw_suf and bare_word[focus_idx] not in _NON_LEFT_JOINERS) else raw_suf
    return pre, suf, f"{pre}[؟]{suf}"


def build_diacritized_cloze(
    target_display: str,
    bare_word: str,
    focus_idx: int,
) -> Tuple[str, str, str]:
    """Split diacritized *target_display* at *focus_idx* while preserving harakat and joining."""
    pairs = split_base_and_marks(target_display)
    if len(pairs) != len(bare_word) or focus_idx < 0 or focus_idx >= len(bare_word):
        return build_connected_cloze(bare_word, focus_idx)
    raw_pre = "".join(b + m for b, m in pairs[:focus_idx])
    raw_suf = "".join(b + m for b, m in pairs[focus_idx + 1 :])
    pre = f"{raw_pre}\u0640" if (focus_idx > 0 and pairs[focus_idx - 1][0] not in _NON_LEFT_JOINERS) else raw_pre
    suf = f"\u0640{raw_suf}" if (focus_idx + 1 < len(pairs) and pairs[focus_idx][0] not in _NON_LEFT_JOINERS) else raw_suf
    return pre, suf, f"{pre}[؟]{suf}"


def build_positional_dot_info(bare_word: str, focus_idx: int) -> Optional[dict]:
    """Return `LETTER_DOT_INFO` enriched with positional Arabic form and tooth-safe rasm."""
    if not bare_word or focus_idx < 0 or focus_idx >= len(bare_word):
        return None
    ch = bare_word[focus_idx]
    base_info = LETTER_DOT_INFO.get(ch)
    if base_info is None:
        return None
    joins_right = focus_idx > 0 and bare_word[focus_idx - 1] not in _NON_LEFT_JOINERS
    joins_left = focus_idx + 1 < len(bare_word) and ch not in _NON_LEFT_JOINERS
    if joins_right and joins_left:
        form = "medial"
    elif joins_left:
        form = "initial"
    elif joins_right:
        form = "final"
    else:
        form = "isolated"
    rasm_pos = "ٮ" if (ch in ("ن", "ي") and form in ("initial", "medial")) else base_info["rasm"]
    return {**base_info, "form": form, "rasm_positional": rasm_pos}


def _with_tatweel_joins(bare_word: str, text_slice: str, start: int, end: int) -> str:
    """Wrap *text_slice* with joining tatweels matching its word boundaries."""
    joins_right = start > 0 and bare_word[start - 1] not in _NON_LEFT_JOINERS
    joins_left = end < len(bare_word) and bare_word[end - 1] not in _NON_LEFT_JOINERS
    pre = "\u0640" if joins_right else ""
    suf = "\u0640" if joins_left else ""
    return f"{pre}{text_slice}{suf}"


def _detect_definite_prefix(bare_word: str) -> Tuple[str, Optional[str]]:
    """Detect definite prefix and classify Arabic Sun vs Moon Lam (Tibi & Kirby 2018; Saiegh-Haddad 2018)."""
    for pref in _DEFINITE_PREFIXES:
        if bare_word.startswith(pref) and len(bare_word) - len(pref) >= 3:
            if pref.endswith("ال"):
                nxt = bare_word[len(pref)]
                if nxt in SUN_LETTERS:
                    return pref, "sun"
                if nxt in MOON_LETTERS:
                    return pref, "moon"
            return pref, None
    return "", None


def build_phonological_syllables(target_display: str, bare_word: str) -> List[str]:
    """Build true spoken Arabic CV/CVC/CVV syllables with Shadda split & Sun-Lam assimilation.

    Grounded in Saiegh-Haddad (2007) CV-body + C-coda structure and Tibi & Kirby (2018):
    - Shadda consonant CّV expands phonologically into Cْ (closing prior syllable) + CV (opening next).
    - Sun-Lam (الشَّمْسُ) assimilates /l/ into geminated Sun onset: [أَشْ, شَمْ, سُ].
    - Moon-Lam (الْمَدْرَسَةِ) keeps audible /l/: [أَلْ, مَدْ, رَ, سَ, ةِ].
    """
    pairs = split_base_and_marks(target_display)
    n = len(bare_word)
    if not bare_word or len(pairs) != n:
        return [target_display or bare_word] if (target_display or bare_word) else []

    marked_count = sum(1 for _, m in pairs if m)
    if marked_count == 0:
        out: List[str] = []
        i = 0
        while i < n:
            e = min(n, i + 2 if (n - i) > 3 else n)
            out.append(bare_word[i:e])
            i = e
        return out

    stream: List[Tuple[str, str]] = []
    idx = 0
    pref, lam_type = _detect_definite_prefix(bare_word)
    if pref and lam_type in ("sun", "moon"):
        # Handle attached proclitic (و/ف/ب/ك) before ال
        lead_len = len(pref) - 2
        if lead_len == 1:
            lead_b, lead_m = pairs[0]
            lead_v = lead_m.replace(SHADDA, "").replace(SUKUN, "") or (KASRA if lead_b == "ب" else FATHA)
            stream.append((lead_b, lead_v))
        else:
            stream.append(("أ", FATHA))

        if lam_type == "sun":
            sun_b, sun_m = pairs[len(pref)]
            sun_v = sun_m.replace(SHADDA, "").replace(SUKUN, "") or FATHA
            stream.append((sun_b, SUKUN))
            stream.append((sun_b, sun_v))
            idx = len(pref) + 1
        else:
            stream.append(("ل", SUKUN))
            idx = len(pref)

    while idx < n:
        ch, marks = pairs[idx]
        # Drop silent Hamza Wasl 'ا' after proclitic (و/ف/ب/ك/ل) when followed by a sukun consonant
        # e.g. وَاشْتَدَّ -> وَشْ · تَدْ · دَ, فَاصْطَحَبَ -> فَصْ · طَ · حَ · بَ, بِابْتِسَامَةٍ -> بِبْ · تِ · سَا · مَ · ةٍ
        if (
            idx == 1
            and ch == "ا"
            and not marks
            and pairs[0][0] in ("و", "ف", "ب", "ك", "ل")
            and idx + 1 < n
            and SUKUN in pairs[idx + 1][1]
        ):
            idx += 1
            continue
        if SHADDA in marks:
            vowel = marks.replace(SHADDA, "").replace(SUKUN, "") or FATHA
            stream.append((ch, SUKUN))
            stream.append((ch, vowel))
        else:
            stream.append((ch, marks))
        idx += 1

    # Group expanded stream into CV / CVC / CVV / CVVC syllables
    syls: List[str] = []
    i = 0
    m = len(stream)
    while i < m:
        cur_b, cur_m = stream[i]
        buf = cur_b + cur_m
        i += 1
        while i < m:
            nb, nm = stream[i]
            is_coda = SUKUN in nm
            is_tanween_alif = (i == m - 1) and nb == "ا" and (not nm or TANWEEN_FATH in nm) and (TANWEEN_FATH in buf or not cur_m or FATHA in cur_m)
            is_long_v = (not nm) and (nb in ("ا", "ى", "و", "ي"))
            is_bare_final = (i == m - 1) and (not nm)
            if is_coda:
                buf += nb + nm
                i += 1
                # Handle final CVCC pause form (e.g. بَحْرْ)
                if i == m - 1 and SUKUN in stream[i][1]:
                    buf += stream[i][0] + stream[i][1]
                    i += 1
                break
            if is_tanween_alif:
                buf += nb + (nm if TANWEEN_FATH not in buf else "")
                i += 1
                break
            if is_long_v:
                buf += nb
                i += 1
                # Attach following sukun coda on CVVC (including geminate after long vowel, e.g. حَادٍّ -> حَادْ · دٍ)
                if i < m and SUKUN in stream[i][1]:
                    buf += stream[i][0] + stream[i][1]
                    i += 1
                break
            if is_bare_final:
                buf += nb
                i += 1
                break
            break
        syls.append(buf)
    return syls


def build_word_segments(target_display: str, bare_word: str) -> Tuple[List[dict], List[str]]:
    """Segment an Arabic word into connected prefix/syllable/suffix spans preserving full cursive text.

    - `segments` reconstructs exact `target_display` (`''.join(s['text']) == target_display`) and marks
      `lam_type` ('sun' | 'moon') on definite prefixes.
    - `chips` (`syllable_chunks`) fuses Sun-Lam with its assimilated Sun syllable so children never see
      silent Sun `الـ` detached as an independent spoken syllable (Tibi & Kirby 2018; Saiegh-Haddad 2007).
    """
    pairs = split_base_and_marks(target_display)
    n = len(bare_word)
    if not bare_word or len(pairs) != n:
        chip = target_display or bare_word
        return [{"text": chip, "display_chip": chip, "bare": bare_word, "role": "stem", "start": 0, "end": n}], [chip]

    spans: List[Tuple[int, int, str, Optional[str]]] = []
    idx = 0
    pref, lam_type = _detect_definite_prefix(bare_word)
    if pref:
        spans.append((0, len(pref), "prefix", lam_type))
        idx = len(pref)

    stem_end = n
    suffix_span: Optional[Tuple[int, int, str, Optional[str]]] = None
    for suf in _ATTACHED_SUFFIXES:
        if bare_word.endswith(suf) and (n - idx - len(suf)) >= 3:
            stem_end = n - len(suf)
            suffix_span = (stem_end, n, "suffix", None)
            break

    marked_count = sum(1 for _, m in pairs[idx:stem_end] if m)
    if marked_count == 0:
        while idx < stem_end:
            end = min(stem_end, idx + 2 if (stem_end - idx) > 3 else stem_end)
            spans.append((idx, end, "syllable", None))
            idx = end
    else:
        while idx < stem_end:
            start = idx
            idx += 1
            while idx < stem_end:
                nb, nm = pairs[idx]
                is_closed_coda = SUKUN in nm
                is_long_vowel = (not nm) and (nb in ("ا", "ى", "و", "ي"))
                is_final_bare = (idx == stem_end - 1) and ((not nm) or (TANWEEN_FATH in nm and nb == "ا"))
                if is_closed_coda or is_long_vowel or is_final_bare:
                    idx += 1
                    if is_closed_coda or (is_long_vowel and idx < stem_end - 1):
                        break
                else:
                    break
            # Never leave a trailing single Sukun letter detached from the previous syllable
            if (idx - start == 1) and (SUKUN in pairs[start][1]) and spans and spans[-1][2] == "syllable":
                ps, _, prole, plam = spans[-1]
                spans[-1] = (ps, idx, prole, plam)
            else:
                spans.append((start, idx, "syllable", None))

    if suffix_span is not None:
        spans.append(suffix_span)

    segments: List[dict] = []
    for s, e, role, ltype in spans:
        seg_text = "".join(b + m for b, m in pairs[s:e])
        chip = _with_tatweel_joins(bare_word, seg_text, s, e)
        seg_obj = {
            "text": seg_text,
            "display_chip": chip,
            "bare": bare_word[s:e],
            "role": role,
            "start": s,
            "end": e,
        }
        if ltype:
            seg_obj["lam_type"] = ltype
        segments.append(seg_obj)

    # For Sun-Lam words (e.g. الشَّمْسُ), fuse prefix + first Sun syllable in spoken `chips`
    chips: List[str] = []
    if len(segments) >= 2 and segments[0].get("role") == "prefix" and segments[0].get("lam_type") == "sun":
        merged_s = segments[0]["start"]
        merged_e = segments[1]["end"]
        merged_txt = segments[0]["text"] + segments[1]["text"]
        chips.append(_with_tatweel_joins(bare_word, merged_txt, merged_s, merged_e))
        chips.extend(seg["display_chip"] for seg in segments[2:])
    else:
        chips = [seg["display_chip"] for seg in segments]

    return segments, chips


def build_phrase_context(passage_words: List[str], word_idx: int) -> str:
    """Return a 2-3 word connected phrase window centered around *word_idx*."""
    if not passage_words or word_idx < 0 or word_idx >= len(passage_words):
        return ""
    lo = max(0, word_idx - 1)
    hi = min(len(passage_words), word_idx + 2)
    return " ".join(passage_words[lo:hi])


def build_vowel_contrast(target_display: str, bare_word: str) -> Optional[dict]:
    """Build same-consonant short-vs-long-vowel, shadda, or tanween contrast choices for `vowel_diacritics`."""
    pairs = split_base_and_marks(target_display)
    n = len(pairs)
    if not bare_word or n != len(bare_word):
        return None

    # 1. Prefer consonant + bare long vowel (ا/و/ي) inside the word
    #    Skip silent Hamza-Wasl 'ا' after proclitics (و/ف/ب/ك/ل) before a Sukun or definite ال!
    pref_def, _ = _detect_definite_prefix(bare_word)
    for idx in range(n - 1):
        c_base, c_marks = pairs[idx]
        v_base, v_marks = pairs[idx + 1]
        if pref_def and idx < len(pref_def):
            continue
        if (
            idx == 0
            and c_base in ("و", "ف", "ب", "ك", "ل")
            and v_base == "ا"
            and idx + 2 < n
            and SUKUN in pairs[idx + 2][1]
        ):
            continue
        if not v_marks and v_base in ("ا", "و", "ي") and c_base not in ("ا", "و", "ي"):
            long_form = "آ" if (c_base == "أ" and v_base == "ا") else f"{c_base}{c_marks}{v_base}"
            short_vowel = FATHA if v_base == "ا" else DAMMA if v_base == "و" else KASRA
            short_form = f"{c_base}{short_vowel}"
            pre_raw = "".join(b + m for b, m in pairs[:idx])
            suf_raw = "".join(b + m for b, m in pairs[idx + 2 :])
            pre = f"{pre_raw}\u0640" if (idx > 0 and pairs[idx - 1][0] not in _NON_LEFT_JOINERS) else pre_raw
            suf = f"\u0640{suf_raw}" if (idx + 2 < n and pairs[idx + 1][0] not in _NON_LEFT_JOINERS) else suf_raw
            return {
                "target_option": long_form,
                "options": [long_form, short_form],
                "prefix_display": pre,
                "suffix_display": suf,
            }

    # 2. Check consonant carrying Shadda
    for idx, (c_base, c_marks) in enumerate(pairs):
        if SHADDA in c_marks:
            plain_marks = c_marks.replace(SHADDA, "") or FATHA
            gem_form = f"{c_base}{c_marks}"
            plain_form = f"{c_base}{plain_marks}"
            pre, suf, _ = build_diacritized_cloze(target_display, bare_word, idx)
            return {
                "target_option": gem_form,
                "options": [gem_form, plain_form],
                "prefix_display": pre,
                "suffix_display": suf,
            }

    # 3. Check Tanween ending (Abu-Rabia & Taha 2004; Tibi & Kirby 2018)
    for idx in range(n - 1, max(-1, n - 3), -1):
        c_base, c_marks = pairs[idx]
        if any(tm in c_marks for tm in TANWEEN_MARKS):
            has_alif = idx + 1 == n - 1 and pairs[idx + 1][0] == "ا"
            target_opt = f"{c_base}{c_marks}{'ا' if has_alif else ''}"
            plain_v = FATHA if TANWEEN_FATH in c_marks else DAMMA if TANWEEN_DAM in c_marks else KASRA
            alt_tm = TANWEEN_KASR if TANWEEN_FATH in c_marks else TANWEEN_DAM if TANWEEN_KASR in c_marks else TANWEEN_KASR
            pre_raw = "".join(b + m for b, m in pairs[:idx])
            pre = f"{pre_raw}\u0640" if (idx > 0 and pairs[idx - 1][0] not in _NON_LEFT_JOINERS) else pre_raw
            return {
                "target_option": target_opt,
                "options": [target_opt, f"{c_base}{plain_v}", f"{c_base}{alt_tm}"],
                "prefix_display": pre,
                "suffix_display": "",
            }

    # 4. Fallback: short-vowel contrast on first vowelized internal consonant
    for idx, (c_base, c_marks) in enumerate(pairs):
        if c_base not in ("ا", "و", "ي") and any(v in c_marks for v in (FATHA, DAMMA, KASRA)):
            cur_v = FATHA if FATHA in c_marks else DAMMA if DAMMA in c_marks else KASRA
            long_pair = "آ" if (c_base == "أ" and cur_v == FATHA) else f"{c_base}{cur_v}{'ا' if cur_v == FATHA else 'و' if cur_v == DAMMA else 'ي'}"
            alt_v = KASRA if cur_v == FATHA else FATHA
            alt_base = "إ" if (c_base == "أ" and alt_v == KASRA) else ("أ" if (c_base == "إ" and alt_v == FATHA) else c_base)
            target_opt = f"{c_base}{cur_v}"
            pre, suf, _ = build_diacritized_cloze(target_display, bare_word, idx)
            return {
                "target_option": target_opt,
                "options": [target_opt, long_pair, f"{alt_base}{alt_v}"],
                "prefix_display": pre,
                "suffix_display": suf,
            }
    return None


def analyze_sun_moon(target_display: str, bare_word: str, phono_syls: List[str]) -> Optional[dict]:
    """Return Sun/Moon Lam training metadata when *bare_word* carries definite ال (Tibi & Kirby 2018)."""
    pref, lam_type = _detect_definite_prefix(bare_word)
    if not pref or lam_type not in ("sun", "moon"):
        return None
    sun_idx = len(pref)
    sun_letter = bare_word[sun_idx]
    # Mask diacritics on ل and the first stem letter before solving so Shadda/Sukun doesn't give away the answer
    pairs = split_base_and_marks(target_display)
    if len(pairs) == len(bare_word):
        masked_parts = []
        for k, (b, m) in enumerate(pairs):
            if k in (sun_idx - 1, sun_idx):
                masked_parts.append(b)
            else:
                masked_parts.append(b + m)
        masked_disp = "".join(masked_parts)
    else:
        masked_disp = bare_word
    return {
        "lam_type": lam_type,
        "lam_label_ar": "لام شمسية" if lam_type == "sun" else "لام قمرية",
        "prefix": pref,
        "target_letter": sun_letter,
        "masked_display": masked_disp,
        "phono_preview": " · ".join(phono_syls),
        "cue_ar": (
            f"اللام صامتة لا تُنطق، والحرف «{sun_letter}» بعدها مشدّد"
            if lam_type == "sun"
            else f"نسمع صوت اللام واضحاً قبل الحرف «{sun_letter}»"
        ),
    }


def analyze_shadda(target_display: str, bare_word: str, phono_syls: List[str]) -> Optional[dict]:
    """Return Shadda gemination split metadata (Saiegh-Haddad 2007; Tibi & Kirby 2018)."""
    pairs = split_base_and_marks(target_display)
    if not bare_word or len(pairs) != len(bare_word):
        return None
    pref, lam_type = _detect_definite_prefix(bare_word)
    # Prefer lexical (non-Sun-Lam) Shadda first; fallback to Sun-Lam Shadda if only one exists
    candidates = [idx for idx, (_, m) in enumerate(pairs) if SHADDA in m]
    if not candidates:
        return None
    idx = next((i for i in candidates if not (lam_type == "sun" and i == len(pref))), candidates[0])
    ch, marks = pairs[idx]
    vowel = marks.replace(SHADDA, "").replace(SUKUN, "") or FATHA
    alt_v = KASRA if vowel == FATHA else FATHA
    gem = f"{ch}{SHADDA}{vowel}"
    split_pair = [f"{ch}{SUKUN}", f"{ch}{vowel}"]
    correct_opt = f"{ch}{SUKUN} + {ch}{vowel}"
    d1 = f"{ch}{vowel}"
    d2 = f"{ch}{SUKUN} + {ch}{alt_v}"
    return {
        "index": idx,
        "letter": ch,
        "geminated": gem,
        "split_pair": split_pair,
        "correct_option": correct_opt,
        "options": [correct_opt, d1, d2],
        "word_split_display": " · ".join(phono_syls),
        "cue_ar": f"الحرف «{ch}» المشدّد صوتان: الأول ساكن ({ch}{SUKUN}) والثاني متحرّك ({ch}{vowel})",
    }


def analyze_sukun(target_display: str, bare_word: str) -> Optional[dict]:
    """Return closed CVC Sukun syllable metadata (Saiegh-Haddad 2007 CV-body + C-coda)."""
    pairs = split_base_and_marks(target_display)
    if not bare_word or len(pairs) != len(bare_word):
        return None
    pref, _ = _detect_definite_prefix(bare_word)
    start_scan = len(pref) if pref else 1
    for idx in range(max(1, start_scan), len(pairs)):
        c_b, c_m = pairs[idx]
        if SUKUN in c_m:
            p_b, p_m = pairs[idx - 1]
            if SHADDA in p_m or SUKUN in p_m or p_b in ("ا", "ى"):
                continue
            p_v = p_m or FATHA
            long_letter = "و" if DAMMA in p_v else "ي" if KASRA in p_v else "ا"
            closed = f"{p_b}{p_v}{c_b}{SUKUN}"
            open_wrong = f"{p_b}{p_v} + {c_b}{FATHA}"
            long_head = "آ" if (p_b == "أ" and long_letter == "ا") else f"{p_b}{p_v}{long_letter}"
            long_wrong = f"{long_head} + {c_b}"
            return {
                "index": idx,
                "letter": c_b,
                "onset": f"{p_b}{p_v}",
                "coda": f"{c_b}{SUKUN}",
                "closed_syllable": closed,
                "correct_option": closed,
                "options": [closed, open_wrong, long_wrong],
                "cue_ar": f"الحرف الساكن ({c_b}{SUKUN}) لا يُقرأ وحده بل يلتصق بما قبله: «{closed}»",
            }
    return None


def analyze_tanween(target_display: str, bare_word: str) -> Optional[dict]:
    """Return Tanween vs real Noon training metadata (Abu-Rabia & Taha 2004; Tibi & Kirby 2018).

    Never emits misspelled non-words (e.g. قلمن): contrasts real spoken ending categories
    ('تنوين' vs 'حرف النون') plus vocalized Tanween vs bare stem.
    """
    pairs = split_base_and_marks(target_display)
    n = len(bare_word)
    if not bare_word or n < 3 or len(pairs) != n:
        return None

    for idx in range(n - 1, max(-1, n - 3), -1):
        c_b, c_m = pairs[idx]
        if c_b == "ن":
            # Never ask "Tanween vs Noon?" on a word carrying BOTH real Noon + Tanween (e.g. بُسْتَانٌ)
            continue
        for tm, kind, lbl in (
            (TANWEEN_FATH, "fath", "تنوين فتح (ـً)"),
            (TANWEEN_DAM, "damm", "تنوين ضم (ـٌ)"),
            (TANWEEN_KASR, "kasr", "تنوين كسر (ـٍ)"),
        ):
            if tm in c_m:
                has_alif = idx + 1 == n - 1 and pairs[idx + 1][0] == "ا"
                stem_end_idx = idx + 1
                stem_plain = "".join(b + (m.replace(tm, "") if k == idx else m) for k, (b, m) in enumerate(pairs[:stem_end_idx]))
                masked_prefix = "".join(b + (m.replace(tm, "") if k == idx else m) for k, (b, m) in enumerate(pairs[: idx + 1]))
                if has_alif:
                    masked_disp = f"{masked_prefix}[؟]"
                else:
                    masked_disp = f"{''.join(b + m for b, m in pairs[:idx])}{c_b}[؟]"
                return {
                    "is_tanween": True,
                    "kind": kind,
                    "label_ar": lbl,
                    "choice_answer": "tanween",
                    "stem_plain": stem_plain,
                    "masked_display": masked_disp,
                    "cue_ar": f"عندما نحذف صوت النون تبقى الكلمة مفهومة («{stem_plain}») ← إذاً هو {lbl}",
                }

    # Real letter Noon at end of an INDEFINITE noun ONLY (never definite الـ, never verbs/plurals/particles!)
    _REAL_NOON_NOUNS = {
        "بستان", "حصان", "رمان", "فنجان", "مكان", "أمان", "لسان", "ثعبان", "مهرجان", "إنسان",
        "زيتون", "ليمون", "تين", "لبن", "صحن", "بطن", "غصن", "وطن", "زمن", "مخزن", "مسكن",
        "مؤمن", "لون", "قرن", "فرن", "وزن", "أذن", "عين", "فستان", "دخان", "رمضان",
    }
    pref, _ = _detect_definite_prefix(bare_word)
    if not pref and bare_word in _REAL_NOON_NOUNS:
        pre_raw = "".join(b + m for b, m in pairs[:-1])
        pre = f"{pre_raw}\u0640" if pairs[-2][0] not in _NON_LEFT_JOINERS else pre_raw
        return {
            "is_tanween": False,
            "kind": "real_noon",
            "label_ar": "حرف النون (ن)",
            "choice_answer": "noon",
            "stem_plain": bare_word,
            "masked_display": f"{pre}[؟]",
            "cue_ar": "النون هنا أصلية في الكلمة ولا تُحذف عند الوقف ← حرف النون (ن)",
        }
    return None


def analyze_allograph(bare_word: str, focus_idx: int = -1, preferred_letter: str = "") -> Optional[dict]:
    """Return contextual Arabic allograph & connectivity metadata (Taha, Ibrahim & Khateb 2013; Saiegh-Haddad 2018)."""
    if not bare_word or len(bare_word) < 2:
        return None
    n = len(bare_word)

    def _form_at(pos: int) -> str:
        ch = bare_word[pos]
        jr = pos > 0 and bare_word[pos - 1] not in _NON_LEFT_JOINERS
        jl = pos + 1 < n and ch not in _NON_LEFT_JOINERS
        if jr and jl:
            return "medial"
        if jl:
            return "initial"
        if jr:
            return "final"
        return "isolated"

    chosen_idx = -1
    if preferred_letter and preferred_letter in bare_word and preferred_letter in _ALLOGRAPH_CONFUSABLES:
        chosen_idx = bare_word.find(preferred_letter)
    elif 0 <= focus_idx < n and bare_word[focus_idx] in HIGH_ALLOGRAPH_LETTERS:
        chosen_idx = focus_idx
    else:
        # Prefer high-allograph letters inside the word (skipping initial ال if possible)
        start_pos = 2 if bare_word.startswith("ال") and n > 3 else 0
        for idx in range(start_pos, n):
            if bare_word[idx] in HIGH_ALLOGRAPH_LETTERS:
                chosen_idx = idx
                break
        if chosen_idx < 0:
            for idx in range(start_pos, n):
                if bare_word[idx] in _ALLOGRAPH_CONFUSABLES:
                    chosen_idx = idx
                    break
        if chosen_idx < 0 and 0 <= focus_idx < n and bare_word[focus_idx] in _ALLOGRAPH_CONFUSABLES:
            chosen_idx = focus_idx

    if chosen_idx < 0:
        return None

    ch = bare_word[chosen_idx]
    form = _form_at(chosen_idx)
    forms = _allograph_forms_for(ch)
    contextual = forms[form]
    # True positional allography (Taha, Ibrahim & Khateb 2013): contrast the SAME letter's positional shapes
    # (e.g. هـ vs ـهـ vs ـه, or د vs ـد for non-connectors) instead of unrelated letters!
    opts: List[str] = [contextual]
    for alt_form in ("initial", "medial", "final", "isolated"):
        alt_shape = forms[alt_form]
        if alt_shape not in opts:
            opts.append(alt_shape)
        if len(opts) >= 3:
            break

    pre, suf, _ = build_connected_cloze(bare_word, chosen_idx)
    is_non_conn = ch in _NON_LEFT_JOINERS
    return {
        "index": chosen_idx,
        "letter": ch,
        "isolated": ch,
        "form": form,
        "form_label_ar": _FORM_LABELS_AR[form],
        "contextual": contextual,
        "all_forms": forms,
        "is_non_connector": is_non_conn,
        "prefix": pre,
        "suffix": suf,
        "options": opts[:3],
        "cue_ar": (
            f"الحرف «{ch}» يتصل بما قبله فقط ولا يتصل بالحرف الذي بعده"
            if is_non_conn
            else f"هذا هو شكل الحرف «{ch}» في {_FORM_LABELS_AR[form]}: {contextual}"
        ),
    }


def analyze_transposition(
    target_display: str,
    bare_word: str,
    focus_letters: List[str],
    confused_pairs: List[Tuple[str, str]],
) -> Optional[dict]:
    """Build real 2-slot medial letter ordering data for Letter Position Dyslexia (Friedmann & Haddad-Hanna 2012)."""
    pairs = split_base_and_marks(target_display)
    n = len(bare_word)
    if n < 3 or len(pairs) != n:
        return None
    wanted = list(dict.fromkeys([c for c in focus_letters if c in bare_word]))
    if len(wanted) < 2 and confused_pairs:
        for a, b in confused_pairs:
            for c in (a, b):
                if c in bare_word and c not in wanted:
                    wanted.append(c)
    if len(wanted) < 2:
        return None

    # Prefer adjacent medial pair inside bare_word (e.g. لم in يعلمون, سر in مسرح, ال in الإسلام)
    pair_idx: Optional[Tuple[int, int]] = None
    wset = set(wanted[:2])
    for i in range(n - 1):
        if {bare_word[i], bare_word[i + 1]} == wset:
            pair_idx = (i, i + 1)
            break
    if pair_idx is None:
        i1 = bare_word.find(wanted[0])
        i2 = bare_word.find(wanted[1])
        if i1 >= 0 and i2 >= 0 and i1 != i2:
            lo, hi = (i1, i2) if i1 < i2 else (i2, i1)
            if hi == lo + 1:
                pair_idx = (lo, hi)
    if pair_idx is None:
        return None

    i1, i2 = pair_idx
    c1, c2 = bare_word[i1], bare_word[i2]
    raw_pre = "".join(b + m for b, m in pairs[:i1])
    raw_suf = "".join(b + m for b, m in pairs[i2 + 1 :])
    pre = f"{raw_pre}\u0640" if (i1 > 0 and pairs[i1 - 1][0] not in _NON_LEFT_JOINERS) else raw_pre
    suf = f"\u0640{raw_suf}" if (i2 + 1 < n and pairs[i2][0] not in _NON_LEFT_JOINERS) else raw_suf
    return {
        "indices": [i1, i2],
        "correct_seq": [c1, c2],
        "letters": [c1, c2],
        "prefix_display": pre,
        "suffix_display": suf,
        "cue_ar": f"رتّب الحرفين من اليمين إلى اليسار: «{c1}» أولاً ثم «{c2}»",
    }


def build_syllable_delete(phono_syls: List[str], bare_word: str) -> Optional[dict]:
    """Build Arabic syllable deletion puzzle (Tibi & Kirby 2018; Saiegh-Haddad 2007).

    Skips Sun-Lam words where spoken assimilation ('أَشْ') diverges from written orthography ('الشَّمْسُ'),
    and renders Moon-Lam removal with authentic 'الْـ' rather than hamzat-qat' 'أَلْ'.
    """
    if len(phono_syls) < 3:
        return None
    pref, lam_type = _detect_definite_prefix(bare_word)
    if lam_type == "sun":
        return None
    remove_idx = 0
    remove_pos = "start"
    remove_chunk = "الْـ" if (pref == "ال" and lam_type == "moon" and phono_syls[0] == "أَلْ") else phono_syls[0]
    remainder = "".join(phono_syls[1:])

    def _clean_join(parts: List[str]) -> str:
        if not parts:
            return ""
        first_bare = _strip_tashkeel(parts[0])
        if SUKUN in parts[0][:2] or (first_bare and first_bare[0] in ("ة", "ى", "ء")):
            return ""
        joined = "".join(parts)
        if joined.endswith("و") and not joined.endswith(("عو", "دو", "رجو", "سمو", "يدعو", "ينمو")):
            # Never emit plural waw without its orthographic trailing Alif (e.g. يَعْلَمُو)
            return ""
        for i in range(len(parts) - 1):
            a_bare = _strip_tashkeel(parts[i])
            b_bare = _strip_tashkeel(parts[i + 1])
            if a_bare and b_bare and a_bare[-1] == b_bare[0] and SUKUN in parts[i]:
                return ""
            if SUKUN in parts[i] and b_bare.startswith("ة"):
                return ""
            if len(a_bare) == 1 and b_bare == "ة":
                return ""
        # Replace phonetic أَلْ with natural الْ when shown in word-like distractor chips
        if pref == "ال" and lam_type == "moon" and joined.startswith("أَلْ"):
            rest = joined[len("أَلْ"):]
            rest_bare = _strip_tashkeel(rest)
            if len(rest_bare) < 2 or rest_bare[0] in ("ة", "ء", "ئ", "ؤ"):
                return ""
            joined = "الْ" + rest
        return joined

    if "ْيَ" in remainder or "ْوَ" in remainder:
        return None

    d_candidates: List[str] = [
        _clean_join(phono_syls[:-1]),
        _clean_join([phono_syls[0], phono_syls[-1]]),
        _clean_join(phono_syls[2:]) if len(phono_syls) >= 4 else phono_syls[-1],
        phono_syls[1],
        _clean_join([phono_syls[1], phono_syls[0]]),
    ]
    opts: List[str] = [remainder]
    for cand in d_candidates:
        if cand and cand != remainder and cand not in opts:
            opts.append(cand)
        if len(opts) >= 3:
            break
    if len(opts) < 2:
        return None

    return {
        "full_syllables": phono_syls,
        "remove_index": remove_idx,
        "remove_pos": remove_pos,
        "remove_chunk": remove_chunk,
        "remainder": remainder,
        "options": opts[:3],
        "cue_ar": f"اسمع الكلمة دون المقطع الأول «{remove_chunk}» ← يتبقى «{remainder}»",
    }


def build_rhyme_puzzle(bare_word: str) -> Optional[dict]:
    """Return a verified MSA rhyme odd-one-out puzzle anchored on *bare_word* or its phonological family."""
    if not bare_word:
        return None
    bare_no_al = bare_word[2:] if bare_word.startswith("ال") and len(bare_word) > 3 else bare_word
    chosen: Optional[Tuple[str, str, str]] = None
    for keys, triple in RHYME_FAMILIES:
        if bare_word in keys or bare_no_al in keys:
            chosen = triple
            break
    if chosen is None:
        # Deterministic match by final letter weight, or stable family selection for deep phonological practice
        end_ch = bare_no_al[-1]
        for _, triple in RHYME_FAMILIES:
            if _strip_tashkeel(triple[0]).endswith(end_ch):
                chosen = triple
                break
    if chosen is None:
        h = sum(ord(c) for c in bare_word) % len(RHYME_FAMILIES)
        chosen = RHYME_FAMILIES[h][1]
    r1, r2, odd = chosen
    return {
        "rhyme_pair": [r1, r2],
        "odd_word": odd,
        "options": [r1, r2, odd],
        "cue_ar": f"كلمتا «{r1}» و«{r2}» لهما نفس النغمة في النهاية، أما «{odd}» فمختلفة",
    }


_HAMZA_SEAT_LABELS: Dict[str, str] = {
    "أ": "على الألف",
    "إ": "تحت الألف",
    "آ": "ألف مدّ",
    "ؤ": "على الواو",
    "ئ": "على النبرة",
    "ء": "على السطر",
}


def analyze_hamza_seat(target_display: str, bare_word: str, focus_idx: int = -1) -> Optional[dict]:
    """Detect an Arabic Hamza seat (أ/إ/آ/ؤ/ئ/ء), mask only its connected slot, and return 3 real options.

    Grounded in Abu-Rabia & Taha (2004) and Saiegh-Haddad (2018).
    """
    bare = clean_target_word(bare_word)
    if not bare:
        return None
    n = len(bare)
    pairs = split_base_and_marks(target_display) if target_display else []
    use_display = target_display if len(pairs) == n else bare

    # Choose explicit Hamza focus index if valid; otherwise prefer medial/final Hamza before initial Hamza
    idx = -1
    if 0 <= focus_idx < n and bare[focus_idx] in HAMZA_SEAT_CHARS:
        idx = focus_idx
    else:
        for k in range(1, n):
            if bare[k] in HAMZA_SEAT_CHARS:
                idx = k
                break
        if idx < 0 and bare[0] in HAMZA_SEAT_CHARS:
            idx = 0
    if idx < 0:
        return None

    ch = bare[idx]
    pre_disp, suf_disp, masked_disp = build_diacritized_cloze(use_display, bare, idx)

    if ch == "أ":
        opts = ["أ", "إ", "آ"] if idx == 0 else ["أ", "ئ", "ؤ"]
    elif ch == "إ":
        opts = ["إ", "أ", "آ"] if idx == 0 else ["إ", "أ", "ئ"]
    elif ch == "آ":
        opts = ["آ", "أ", "إ"]
    elif ch == "ؤ":
        opts = ["ؤ", "ئ", "أ"]
    elif ch == "ئ":
        opts = ["ئ", "ؤ", "أ"] if idx < n - 1 else ["ئ", "ء", "أ"]
    else:  # "ء"
        opts = ["ء", "ئ", "ؤ"]

    marks = pairs[idx][1] if len(pairs) == n else ""
    prev_marks = pairs[idx - 1][1] if (idx > 0 and len(pairs) == n) else ""
    if ch == "أ":
        if idx == 0:
            if DAMMA in marks:
                cue_ar = "همزة قطع مضمومة في أول الكلمة ← تُكتب فوق الألف (أ)"
            else:
                cue_ar = "همزة قطع مفتوحة في أول الكلمة ← تُكتب فوق الألف (أ)"
        elif SUKUN in marks and FATHA in prev_marks:
            cue_ar = "همزة ساكنة وما قبلها مفتوح ← تُكتب فوق الألف (أ)"
        elif FATHA in marks and (FATHA in prev_marks or SUKUN in prev_marks):
            cue_ar = "همزة مفتوحة وما قبلها مفتوح أو ساكن ← تُكتب فوق الألف (أ)"
        else:
            cue_ar = "الفتح أقوى من السكون ← تُكتب الهمزة فوق الألف (أ)"
    elif ch == "إ":
        cue_ar = "همزة قطع مكسورة في أول الكلمة ← تُكتب تحت الألف (إ)"
    elif ch == "آ":
        cue_ar = "همزة مفتوحة يتبعها ألف مدّ ← تُكتب ألف مدّ (آ)"
    elif ch == "ؤ":
        cue_ar = "الضمّة أقوى من الفتح والسكون ← تُكتب الهمزة على الواو (ؤ)"
    elif ch == "ئ":
        cue_ar = (
            "الهمزة متطرفة وما قبلها مكسور ← تُكتب على الياء غير المنقوطة (ئ)"
            if idx == n - 1
            else "الكسرة أقوى الحركات في الهمزة أو ما قبلها ← تُكتب على نبرة (ئ)"
        )
    else:
        cue_ar = "الهمزة متطرفة بعد مدّ أو ساكن ← تُكتب مفردة على السطر (ء)"

    return {
        "index": idx,
        "target_hamza": ch,
        "correct_option": ch,
        "seat_label_ar": _HAMZA_SEAT_LABELS[ch],
        "prefix_display": pre_disp,
        "suffix_display": suf_disp,
        "masked_display": masked_disp,
        "options": opts,
        "cue_ar": cue_ar,
    }


def analyze_ta_ha(target_display: str, bare_word: str) -> Optional[dict]:
    """Detect words ending in ة/ت/ه (len >= 3), mask only the final letter, and provide pause-vs-continue cue.

    Grounded in Abu-Rabia & Taha (2004).
    """
    bare = clean_target_word(bare_word)
    n = len(bare)
    if n < 3 or bare[-1] not in TA_HA_ENDINGS:
        return None
    pairs = split_base_and_marks(target_display) if target_display else []
    use_display = target_display if len(pairs) == n else bare

    idx = n - 1
    ch = bare[idx]
    pre_disp, _, masked_disp = build_diacritized_cloze(use_display, bare, idx)

    if ch == "ة":
        label_ar = "تاء مربوطة"
        pause_sound, move_sound = "هاء", "تاء"
        cue_ar = "تُنطق هاءً عند الوقف وتاءً عند الحركة ← تاء مربوطة (ة)"
    elif ch == "ت":
        label_ar = "تاء مفتوحة"
        pause_sound, move_sound = "تاء", "تاء"
        cue_ar = "تبقى تاءً واضحة عند الوقف وعند الحركة ← تاء مفتوحة (ت)"
    else:
        label_ar = "هاء"
        pause_sound, move_sound = "هاء", "هاء"
        cue_ar = "تبقى هاءً دائماً عند الوقف وعند الحركة ← هاء (ه)"

    return {
        "index": idx,
        "target_ending": ch,
        "correct_option": ch,
        "ending_label_ar": label_ar,
        "prefix_display": pre_disp,
        "suffix_display": "",
        "masked_display": masked_disp,
        "options": ["ة", "ت", "ه"],
        "pause_sound": pause_sound,
        "move_sound": move_sound,
        "cue_ar": cue_ar,
    }


_SIGHT_WORD_MAP: Dict[str, str] = {_strip_tashkeel(w): w for w in SIGHT_WORDS_BANK}


def is_sight_word(word: str) -> bool:
    """Return True if *word* (bare or vocalized) belongs to the curated 36-word Arabic sight-word bank."""
    return clean_target_word(word) in _SIGHT_WORD_MAP


def generate_sight_word_practice(
    words: Optional[List[str]] = None,
    count: int = 4,
    rng_seed: Optional[int] = 42,
) -> List[dict]:
    """Generate calm high-frequency Arabic sight-word practice items from `SIGHT_WORDS_BANK`."""
    selected: List[str] = []
    for raw in words or ():
        bare = clean_target_word(raw)
        if bare in _SIGHT_WORD_MAP and _SIGHT_WORD_MAP[bare] not in selected:
            selected.append(_SIGHT_WORD_MAP[bare])
    for w in SIGHT_WORDS_BANK:
        if len(selected) >= count:
            break
        if w not in selected:
            selected.append(w)
    selected = selected[:count]
    errs = [
        {
            "word": _strip_tashkeel(w),
            "error_type": "lexical_or_guessing_substitution",
            "skill_id": "fluency_hesitation",
            "confused_pairs": [],
            "focus_letters": [],
        }
        for w in selected
    ]
    return build_practice_items(
        confirmed_errors=errs,
        passage_text=" ".join(_strip_tashkeel(w) for w in SIGHT_WORDS_BANK),
        diacritize_word_fn=lambda b: _SIGHT_WORD_MAP.get(b, b),
        rng_seed=rng_seed,
    )


def generate_letter_options(
    target_letter: str,
    confused_pairs: List[Tuple[str, str]],
    prefer_mode: str = "any",
    max_options: int = 3,
) -> List[str]:
    """Return confusable Arabic letters including *target_letter* without producing non-words."""
    if not target_letter:
        return []
    letters: List[str] = [target_letter]
    for exp_c, obs_c in confused_pairs:
        if exp_c == target_letter and obs_c not in letters:
            letters.append(obs_c)
    for grp in _groups_for_letter(target_letter, prefer=prefer_mode):
        for alt in sorted(grp):
            if alt not in letters:
                letters.append(alt)
            if len(letters) >= max_options:
                return letters[:max_options]
    return letters[:max_options]


def generate_distractors(
    word: str,
    confused_pairs: List[Tuple[str, str]],
    focus_letters: List[str],
    prefer_mode: str = "any",
    max_distractors: int = 2,
) -> List[Dict]:
    """Return up to *max_distractors* structural substitution pairs for backend metadata."""
    bare = clean_target_word(word)
    if not bare:
        return []

    seen: set[str] = {bare}
    results: List[Dict] = []

    def _add(d_text: str, idx: int) -> bool:
        d_bare = _strip_tashkeel(d_text)
        if d_bare in seen or d_bare == bare:
            return False
        seen.add(d_bare)
        results.append({"text": d_bare, "swap_index": idx})
        return len(results) >= max_distractors

    for expected_char, observed_char in confused_pairs:
        for idx, ch in enumerate(bare):
            if ch == expected_char:
                if _add(_swap_letter(bare, idx, observed_char), idx):
                    return results

    primary_idx = find_focus_index(bare, confused_pairs, focus_letters)
    if 0 <= primary_idx < len(bare):
        ch = bare[primary_idx]
        for grp in _groups_for_letter(ch, prefer=prefer_mode):
            for alt in sorted(grp):
                if alt != ch:
                    if _add(_swap_letter(bare, primary_idx, alt), primary_idx):
                        return results

    for fl in focus_letters:
        for idx, ch in enumerate(bare):
            if ch == fl:
                for grp in _groups_for_letter(fl, prefer=prefer_mode):
                    for alt in sorted(grp):
                        if alt != fl:
                            if _add(_swap_letter(bare, idx, alt), idx):
                                return results

    start_pos = 2 if bare.startswith("ال") and len(bare) > 2 else 0
    order = list(range(start_pos, len(bare))) + list(range(0, start_pos))
    for idx in order:
        ch = bare[idx]
        for grp in _groups_for_letter(ch, prefer=prefer_mode):
            for alt in sorted(grp):
                if alt != ch:
                    if _add(_swap_letter(bare, idx, alt), idx):
                        return results

    return results


def build_practice_items(
    confirmed_errors: List[dict],
    passage_text: str,
    passage_words: Optional[List[str]] = None,
    audio_base_url: str = "",
    diacritize_word_fn: Optional[Callable[[str], str]] = None,
    rng_seed: Optional[int] = 42,
) -> List[dict]:
    """Build structured practice items from teacher-confirmed reading errors (no misspelled distractors)."""
    if passage_words is None:
        passage_words = passage_text.split()
    bare_passage_words = [_normalize_passage_token(w) for w in passage_words]

    rng = random.Random(rng_seed) if rng_seed is not None else random
    items: List[dict] = []
    seen_targets: set[str] = set()

    for err in confirmed_errors:
        raw_word = err.get("word", "")
        bare_word = clean_target_word(raw_word)
        if not bare_word or bare_word in seen_targets:
            continue
        seen_targets.add(bare_word)

        confused_pairs = [tuple(p) for p in err.get("confused_pairs", []) if len(p) == 2]
        focus_letters = list(err.get("focus_letters", []))
        skill_id = err.get("skill_id", "fluency_hesitation")
        error_type = err.get("error_type", "")

        prefer = (
            "visual"
            if skill_id == "visual_dots"
            else "phonetic"
            if skill_id == "phonetic_emphatics"
            else "any"
        )
        distractors = generate_distractors(
            bare_word,
            confused_pairs=confused_pairs,
            focus_letters=focus_letters,
            prefer_mode=prefer,
            max_distractors=2,
        )
        no_letter_cloze_skills = ("omission_tracking", "fluency_hesitation", "morphological_structure", "vowel_diacritics")
        if not distractors and skill_id not in no_letter_cloze_skills and error_type != "letter_transposition":
            continue

        focus_idx = find_focus_index(bare_word, confused_pairs, focus_letters)
        target_letter = bare_word[focus_idx] if 0 <= focus_idx < len(bare_word) else ""
        confused_with = ""
        for exp_c, obs_c in confused_pairs:
            if exp_c == target_letter:
                confused_with = obs_c
                break
        if (
            not confused_with
            and skill_id not in no_letter_cloze_skills
            and error_type != "letter_transposition"
            and distractors
            and 0 <= focus_idx < len(distractors[0]["text"])
        ):
            confused_with = distractors[0]["text"][focus_idx]

        prefix, suffix, masked_word = build_connected_cloze(bare_word, focus_idx)
        if skill_id in ("omission_tracking", "fluency_hesitation", "morphological_structure", "vowel_diacritics") and not confused_pairs:
            letter_opts: List[str] = []
        elif error_type == "letter_transposition":
            letter_opts = list(dict.fromkeys([c for c in focus_letters if c])) or ([target_letter] if target_letter else [])
        else:
            letter_opts = generate_letter_options(target_letter, confused_pairs, prefer_mode=prefer, max_options=3)
            rng.shuffle(letter_opts)

        # Real-word context alternatives from the same passage (never misspelled non-words)
        is_sight = bare_word in _SIGHT_WORD_MAP
        other_real = [w for w in dict.fromkeys(bare_passage_words) if w and w != bare_word and len(w) >= 3]
        if len(other_real) < 2:
            other_real = [w for w in dict.fromkeys(bare_passage_words) if w and w != bare_word and len(w) >= 2]
        if is_sight and len(other_real) < 2:
            for sw in SIGHT_WORDS_BANK:
                sb = _strip_tashkeel(sw)
                if sb != bare_word and sb not in other_real:
                    other_real.append(sb)
                if len(other_real) >= 2:
                    break
        real_choices = [bare_word] + other_real[:2]
        rng.shuffle(real_choices)

        if skill_id == "omission_tracking":
            practice_mode = "context_word_pick"
        elif skill_id == "vowel_diacritics":
            practice_mode = "vowel_contrast"
        elif skill_id == "morphological_structure":
            practice_mode = "morph_pick"
        elif skill_id == "fluency_hesitation":
            practice_mode = "context_word_pick" if error_type == "lexical_or_guessing_substitution" else "syllable_chunk"
        elif error_type == "letter_transposition":
            practice_mode = "position_match"
        else:
            practice_mode = "letter_cloze"

        try:
            word_idx = bare_passage_words.index(bare_word)
        except ValueError:
            word_idx = -1

        target_display = diacritize_word_fn(bare_word) if diacritize_word_fn else bare_word
        if target_display == bare_word and bare_word in _SIGHT_WORD_MAP:
            target_display = _SIGHT_WORD_MAP[bare_word]
        prefix_disp, suffix_disp, masked_disp = build_diacritized_cloze(target_display, bare_word, focus_idx)
        morph_segments, syllable_chunks = build_word_segments(target_display, bare_word)
        phonological_syllables = build_phonological_syllables(target_display, bare_word)
        sun_moon = analyze_sun_moon(target_display, bare_word, phonological_syllables)
        shadda_info = analyze_shadda(target_display, bare_word, phonological_syllables)
        sukun_info = analyze_sukun(target_display, bare_word)
        tanween_info = analyze_tanween(target_display, bare_word)
        allograph_info = analyze_allograph(bare_word, focus_idx, preferred_letter=target_letter if skill_id == "visual_dots" else "")
        transposition_info = (
            analyze_transposition(target_display, bare_word, focus_letters, confused_pairs)
            if error_type == "letter_transposition"
            else None
        )
        syllable_delete = build_syllable_delete(phonological_syllables, bare_word)
        rhyme_info = build_rhyme_puzzle(bare_word)
        for info_dict in (shadda_info, sukun_info, allograph_info, syllable_delete, rhyme_info):
            if info_dict and isinstance(info_dict.get("options"), list) and len(info_dict["options"]) >= 2:
                rng.shuffle(info_dict["options"])

        vowel_contrast = build_vowel_contrast(target_display, bare_word) if skill_id == "vowel_diacritics" else None
        if vowel_contrast and len(vowel_contrast["options"]) >= 2:
            rng.shuffle(vowel_contrast["options"])
        elif practice_mode == "vowel_contrast":
            practice_mode = "context_word_pick"

        hamza_info = analyze_hamza_seat(target_display, bare_word, focus_idx=focus_idx)
        if hamza_info and len(hamza_info["options"]) >= 2:
            rng.shuffle(hamza_info["options"])
        ta_ha_info = analyze_ta_ha(target_display, bare_word)

        phrase_context = build_phrase_context(passage_words, word_idx)
        left_end_focus = error_type == "intra_word_omission"

        play_start = float(err.get("play_start", 0.0))
        play_end = float(err.get("play_end", 0.0))
        child_audio_url = (
            f"{audio_base_url}#t={play_start:.2f},{play_end:.2f}"
            if audio_base_url and play_end > play_start
            else ""
        )

        items.append({
            "item_id": f"i{len(items) + 1}",
            "practice_mode": practice_mode,
            "target": bare_word,
            "target_display": target_display,
            "letters": list(bare_word),
            "focus_index": focus_idx,
            "focus_letters": focus_letters,
            "target_letter": target_letter,
            "confused_with": confused_with,
            "dot_info": build_positional_dot_info(bare_word, focus_idx) if error_type != "letter_transposition" else None,
            "prefix": prefix,
            "suffix": suffix,
            "masked_word": masked_word,
            "prefix_display": prefix_disp,
            "suffix_display": suffix_disp,
            "masked_display": masked_disp,
            "morph_segments": morph_segments,
            "syllable_chunks": syllable_chunks,
            "phonological_syllables": phonological_syllables,
            "sun_moon": sun_moon,
            "shadda_info": shadda_info,
            "sukun_info": sukun_info,
            "tanween_info": tanween_info,
            "allograph_info": allograph_info,
            "transposition_info": transposition_info,
            "syllable_delete": syllable_delete,
            "rhyme_info": rhyme_info,
            "hamza_info": hamza_info,
            "ta_ha_info": ta_ha_info,
            "is_sight_word": is_sight,
            "phrase_context": phrase_context,
            "left_end_focus": left_end_focus,
            "vowel_contrast": vowel_contrast,
            "letter_options": letter_opts,
            "real_context_options": real_choices,
            "confusion": skill_id,
            "error_type": error_type,
            "code": err.get("code") or code_for_error_type(error_type),
            "sentence": passage_text,
            "sentence_word_index": word_idx,
            "play_start": play_start,
            "play_end": play_end,
            "child_audio_url": child_audio_url,
        })

    return items


# ---------------------------------------------------------------- Unseen skill-transfer word bank
# 144 vocalized everyday Arabic words (Grades 1-4; audited against CAMeL-Lab SAMER Readability Lexicon, MIT).
# Strictly filtered at runtime so NONE overlap with the original reading passage.
TRANSFER_BANK_BY_SKILL: Dict[str, List[Tuple[str, str]]] = {
    "phonetic_emphatics": [
        ("صَقْرٌ", "ص"), ("ضِفْدَعٌ", "ض"), ("طَائِرٌ", "ط"), ("ظَاهِرٌ", "ظ"),
        ("قَمَرٌ", "ق"), ("عُصْفُورٌ", "ص"), ("ضَوْءٌ", "ض"), ("طَبِيبٌ", "ط"),
        ("سَمَكٌ", "س"), ("دَفْتَرٌ", "د"), ("صَحْنٌ", "ص"), ("صُورَةٌ", "ص"),
        ("ضِرْسٌ", "ض"), ("ضَابِطٌ", "ض"), ("طَاوِلَةٌ", "ط"), ("طَبْلٌ", "ط"),
        ("ظِلٌّ", "ظ"), ("ظَهْرٌ", "ظ"), ("قَارِبٌ", "ق"), ("كِتَابٌ", "ك"),
        ("حَدِيقَةٌ", "ح"), ("هِلَالٌ", "ه"), ("تَمْرٌ", "ت"), ("ذِئْبٌ", "ذ"),
    ],
    "visual_dots": [
        ("تُفَّاحٌ", "ت"), ("ثَعْلَبٌ", "ث"), ("بُسْتَانٌ", "ب"), ("نَجْمَةٌ", "ن"),
        ("جَمَلٌ", "ج"), ("خَرُوفٌ", "خ"), ("حِصَانٌ", "ح"), ("غَزَالٌ", "غ"),
        ("فَرَاشَةٌ", "ف"), ("زِيَارَةٌ", "ز"), ("بَابٌ", "ب"), ("نَهْرٌ", "ن"),
        ("خَيْمَةٌ", "خ"), ("جَبَلٌ", "ج"), ("ذَهَبٌ", "ذ"), ("زَرَافَةٌ", "ز"),
        ("شَمْسٌ", "ش"), ("غُرَابٌ", "غ"), ("فِيلٌ", "ف"), ("يَمِينٌ", "ي"),
        ("هُدْهُدٌ", "ه"), ("لَوْحَةٌ", "ل"), ("كُرَةٌ", "ك"), ("عَلَى", "ى"),
    ],
    "vowel_diacritics": [
        ("جَمَالٌ", "م"), ("شَارِعٌ", "ش"), ("عِنَبٌ", "ع"), ("رُمَّانٌ", "ر"),
        ("كُرْسِيٌّ", "ك"), ("سَحَابٌ", "س"), ("مِفْتَاحٌ", "ف"), ("صَبَاحٌ", "ص"),
        ("بِدَايَةٌ", "ب"), ("قِطَارٌ", "ق"), ("فَانُوسٌ", "ف"), ("زَيْتُونٌ", "ز"),
        ("رَغِيفٌ", "غ"), ("دِيكٌ", "د"), ("تُوتٌ", "ت"), ("حُوتٌ", "ح"),
        ("طَعَامٌ", "ع"), ("دَوَاءٌ", "و"), ("سَاعَةٌ", "س"), ("خَاتَمٌ", "خ"),
        ("سُلَّمٌ", "ل"), ("سُكَّرٌ", "ك"), ("مُدَرِّسٌ", "ر"), ("مُلَوَّنٌ", "و"),
    ],
    "morphological_structure": [
        ("مَلْعَبٌ", "ل"), ("مَطْبَخٌ", "ط"), ("مِظَلَّةٌ", "ظ"), ("مِقَصٌّ", "ق"),
        ("مَدْرَسَةٌ", "د"), ("مَسْبَحٌ", "س"), ("شَجَرَةٌ", "ش"), ("طَائِرَةٌ", "ط"),
        ("مَكْتَبَةٌ", "ك"), ("مَسْرَحٌ", "ر"), ("مَحَطَّةٌ", "ح"), ("مُعَلِّمٌ", "ع"),
        ("غُرْفَةٌ", "غ"), ("طَالِبٌ", "ط"), ("كَاتِبٌ", "ك"), ("رَسَّامٌ", "ر"),
        ("الشَّمْسُ", "ش"), ("السَّحَابُ", "س"), ("الطَّائِرُ", "ط"), ("النَّهْرُ", "ن"),
        ("الْقَمَرُ", "ق"), ("الْبَحْرُ", "ب"), ("الْجَبَلُ", "ج"), ("الْبَيْتُ", "ب"),
    ],
    "omission_tracking": [
        ("مِنْدِيلٌ", "ن"), ("مِصْبَاحٌ", "ص"), ("صُنْدُوقٌ", "د"), ("عُنْقُودٌ", "ع"),
        ("فِنْجَانٌ", "ف"), ("شُرْطِيٌّ", "ش"), ("حَقِيبَةٌ", "ح"), ("سَفِينَةٌ", "س"),
        ("تِمْسَاحٌ", "م"), ("نَافِذَةٌ", "ف"), ("وِسَادَةٌ", "س"), ("يَسَارٌ", "س"),
        ("عَائِلَةٌ", "ع"), ("فُنْدُقٌ", "ق"), ("زَوْرَقٌ", "ز"), ("مِنْظَارٌ", "ظ"),
        ("مَكْتَبٌ", "ك"), ("خَرِيطَةٌ", "ر"), ("مَدِينَةٌ", "د"), ("طَبِيعَةٌ", "ب"),
        ("مِهْرَجَانٌ", "ه"), ("هَدِيَّةٌ", "د"), ("طَرِيقَةٌ", "ط"), ("زِرَاعَةٌ", "ز"),
    ],
    "fluency_hesitation": [
        ("بَحْرٌ", "ب"), ("نَهْرٌ", "ن"), ("قَلْعَةٌ", "ق"), ("غِطَاءٌ", "غ"),
        ("جِسْرٌ", "ج"), ("ثَلْجٌ", "ث"), ("ذَهَبٌ", "ذ"), ("مَطَرٌ", "ط"),
        ("بَيْتٌ", "ب"), ("رَمْلٌ", "ر"), ("خُبْزٌ", "خ"), ("عَسَلٌ", "ع"),
        ("جَزَرٌ", "ج"), ("عَلَمٌ", "ع"), ("تَاجٌ", "ت"), ("ثَوْبٌ", "ث"),
        ("دُرْجٌ", "د"), ("ذَيْلٌ", "ذ"), ("غَابَةٌ", "غ"), ("شَاطِئٌ", "ش"),
        ("حَبْلٌ", "ح"), ("نَمْلٌ", "ن"), ("فَجْرٌ", "ف"), ("وَرَقٌ", "و"),
    ],
}

# 240 vocalized everyday Arabic words (Grades 1-4; 8 per letter; audited against CAMeL-Lab SAMER Readability Lexicon)
TRANSFER_BANK_BY_LETTER: Dict[str, List[str]] = {
    "ب": ["بُسْتَانٌ", "بَحْرٌ", "بَيْتٌ", "بَابٌ", "بُرْجٌ", "بَلَدٌ", "بُرْتُقَالٌ", "بَطَلٌ"],
    "ت": ["تُفَّاحٌ", "تَمْرٌ", "تَاجٌ", "تِمْسَاحٌ", "تُوتٌ", "تِلْمِيذٌ", "تِينٌ", "تَلٌّ"],
    "ث": ["ثَعْلَبٌ", "ثَلْجٌ", "ثَوْبٌ", "ثَمَرٌ", "ثَعْبَانٌ", "ثَمَنٌ", "ثَوْرٌ", "ثَلَاثٌ"],
    "ن": ["نَجْمَةٌ", "نَهْرٌ", "نَافِذَةٌ", "نَمْلٌ", "نَسْرٌ", "نُورٌ", "نَارٌ", "نَاسٌ"],
    "ج": ["جَمَلٌ", "جِسْرٌ", "جَبَلٌ", "جَزَرٌ", "جَرَسٌ", "جَزِيرَةٌ", "جَدِيدٌ", "جَارٌ"],
    "ح": ["حَدِيقَةٌ", "حِصَانٌ", "حَقِيبَةٌ", "حَلِيبٌ", "حَبْلٌ", "حُوتٌ", "حَقْلٌ", "حَجَرٌ"],
    "خ": ["خَرُوفٌ", "خَيْمَةٌ", "خُبْزٌ", "خَاتَمٌ", "خَرِيطَةٌ", "خَشَبٌ", "خَرِيفٌ", "خَبَرٌ"],
    "د": ["دَفْتَرٌ", "دُرْجٌ", "دِيكٌ", "دَوَاءٌ", "دَرَّاجَةٌ", "دُبٌّ", "دَارٌ", "دَرْسٌ"],
    "ذ": ["ذِئْبٌ", "ذَيْلٌ", "ذَهَبٌ", "ذَكِيٌّ", "ذِرَاعٌ", "ذِكْرَى", "ذَهَابٌ", "ذَقْنٌ"],
    "ر": ["رُمَّانٌ", "رَمْلٌ", "رَغِيفٌ", "رِحْلَةٌ", "رَسَّامٌ", "رَبِيعٌ", "رِيحٌ", "رَجُلٌ"],
    "ز": ["زِيَارَةٌ", "زَرَافَةٌ", "زَيْتُونٌ", "زَوْرَقٌ", "زُجَاجٌ", "زَيْتٌ", "زَمَنٌ", "زُهُورٌ"],
    "س": ["سَمَكٌ", "سَحَابٌ", "سَفِينَةٌ", "سَاعَةٌ", "سُلَّمٌ", "سُكَّرٌ", "سَرِيرٌ", "سُوقٌ"],
    "ش": ["شَجَرَةٌ", "شَمْسٌ", "شُرْطِيٌّ", "شَاطِئٌ", "شِرَاعٌ", "شَبَكَةٌ", "شِتَاءٌ", "شَمْعَةٌ"],
    "ص": ["صَقْرٌ", "صُنْدُوقٌ", "صَحْنٌ", "صُورَةٌ", "صَبَاحٌ", "صَدِيقٌ", "صُوفٌ", "صَيْفٌ"],
    "ض": ["ضِفْدَعٌ", "ضَوْءٌ", "ضَابِطٌ", "ضِرْسٌ", "ضَيْفٌ", "ضَبَابٌ", "ضَحِكَ", "ضَرْبٌ"],
    "ط": ["طَائِرٌ", "طَبِيبٌ", "طَاوِلَةٌ", "طَبْلٌ", "طَرِيقٌ", "طَعَامٌ", "طِفْلٌ", "طَائِرَةٌ"],
    "ظ": ["ظِلٌّ", "ظُفْرٌ", "ظُهْرٌ", "ظَرِيفٌ", "ظَلَامٌ", "ظَهْرٌ", "ظَاهِرٌ", "ظَهِيرَةٌ"],
    "ع": ["عُصْفُورٌ", "عِنَبٌ", "عَسَلٌ", "عَلَمٌ", "عُنْقُودٌ", "عَيْنٌ", "عُشٌّ", "عَمَلٌ"],
    "غ": ["غَزَالٌ", "غُرْفَةٌ", "غُرَابٌ", "غَابَةٌ", "غِطَاءٌ", "غِلَافٌ", "غُصْنٌ", "غِذَاءٌ"],
    "ف": ["فَرَاشَةٌ", "فِنْجَانٌ", "فِيلٌ", "فَانُوسٌ", "فَجْرٌ", "فَرِيقٌ", "فَصْلٌ", "فَأْرٌ"],
    "ق": ["قَمَرٌ", "قِطَارٌ", "قَلْعَةٌ", "قَارِبٌ", "قَلَمٌ", "قِصَّةٌ", "قَفَصٌ", "قَطْرَةٌ"],
    "ك": ["كِتَابٌ", "كُرْسِيٌّ", "كُرَةٌ", "كَاتِبٌ", "كَوْكَبٌ", "كَنْزٌ", "كَبِيرٌ", "كَلِمَةٌ"],
    "ل": ["لَيْمُونٌ", "لَعِبَ", "لَوْحَةٌ", "لِسَانٌ", "لَبَنٌ", "لُعْبَةٌ", "لَيْلٌ", "لَوْنٌ"],
    "م": ["مَلْعَبٌ", "مِفْتَاحٌ", "مَطَرٌ", "مِصْبَاحٌ", "مَكْتَبَةٌ", "مَسْرَحٌ", "مَرْكَبٌ", "مَدْرَسَةٌ"],
    "ه": ["هِلَالٌ", "هُدْهُدٌ", "هَدِيَّةٌ", "هَرَمٌ", "هَادِئٌ", "هَاتِفٌ", "هَوَاءٌ", "هَدَفٌ"],
    "ة": ["شَجَرَةٌ", "نَجْمَةٌ", "مَدْرَسَةٌ", "حَدِيقَةٌ", "سَفِينَةٌ", "غُرْفَةٌ", "صُورَةٌ", "مَدِينَةٌ"],
    "و": ["وَلَدٌ", "وَجْهٌ", "وَرَقٌ", "وِسَادَةٌ", "وَقْتٌ", "وَاسِعٌ", "وَالِدٌ", "وَاجِبٌ"],
    "ي": ["يَدٌ", "يَوْمٌ", "يَمِينٌ", "يَسَارٌ", "يَاسَمِينٌ", "يَابِسَةٌ", "يَاقَةٌ", "يَانِسُونٌ"],
    "أ": ["أَرْنَبٌ", "أَسَدٌ", "أَزْرَقُ", "أَخْضَرُ", "أَخٌ", "أُمٌّ", "أَبٌ", "أَحْمَرُ"],
    "ى": ["إِلَى", "عَلَى", "مَشَى", "رَأَى", "أَعْلَى", "مَعْنَى", "مُسْتَشْفَى", "مَبْنًى"],
}


def select_transfer_words(
    confirmed_errors: List[dict],
    passage_text: str = "",
    primary_skill: str = "",
    count: int = 3,
) -> List[dict]:
    """Pick `count` strictly unseen vocalized words targeting the student's confirmed errors & skills."""
    seen: Set[str] = {
        _normalize_passage_token(w)
        for w in (passage_text or "").split()
        if _normalize_passage_token(w)
    }
    for err in confirmed_errors or ():
        cw = clean_target_word(str(err.get("clean_word") or err.get("word") or ""))
        if cw:
            seen.add(cw)

    picked: List[dict] = []
    picked_bare: Set[str] = set()

    def try_add(vocalized: str, skill_id: str, focus_letter: str = "") -> bool:
        bare = _normalize_passage_token(vocalized)
        if not bare or bare in seen or bare in picked_bare:
            return False
        picked_bare.add(bare)
        picked.append({
            "word_id": f"tw{len(picked) + 1}",
            "target": bare,
            "display": vocalized,
            "skill_id": skill_id or primary_skill or "visual_dots",
            "focus_letter": focus_letter,
        })
        return True

    # 0. If the student stumbled on a high-frequency functional sight word, include 1 unseen sight word first
    has_sight_err = any(
        clean_target_word(str(err.get("clean_word") or err.get("word") or "")) in _SIGHT_WORD_MAP
        for err in (confirmed_errors or ())
    )
    if has_sight_err and len(picked) < count:
        for sw in SIGHT_WORDS_BANK:
            if try_add(sw, primary_skill or "fluency_hesitation", ""):
                break

    # 1. Prioritize confirmed focus letters / confused pairs
    focus_queue: List[Tuple[str, str]] = []
    skill_queue: List[str] = []
    for err in confirmed_errors or ():
        sk = str(err.get("skill_id") or primary_skill or "visual_dots")
        if sk not in skill_queue:
            skill_queue.append(sk)
        for pair in err.get("confused_pairs") or ():
            if isinstance(pair, (list, tuple)) and pair:
                focus_queue.append((str(pair[0]), sk))
        for fl in err.get("focus_letters") or ():
            focus_queue.append((str(fl), sk))

    rng = random.Random()
    for ch, sk in focus_queue:
        if len(picked) >= count:
            break
        cands = list(TRANSFER_BANK_BY_LETTER.get(ch, ()))
        rng.shuffle(cands)
        for w in cands:
            if try_add(w, sk, ch):
                break

    # 2. Fill from confirmed skills and primary_skill
    if primary_skill and primary_skill not in skill_queue:
        skill_queue.append(primary_skill)
    for sk in skill_queue:
        cands = list(TRANSFER_BANK_BY_SKILL.get(sk, ()))
        rng.shuffle(cands)
        for w, ch in cands:
            if len(picked) >= count:
                break
            try_add(w, sk, ch)

    # 3. Deterministic fallback across all skills so we always return `count` unseen words
    for sk, words in TRANSFER_BANK_BY_SKILL.items():
        for w, ch in words:
            if len(picked) >= count:
                break
            try_add(w, sk, ch)
        if len(picked) >= count:
            break

    return picked[:count]


# ---------------------------------------------------------------- Letter-probe -> Drill generator
_LETTER_TWINS: Dict[str, Tuple[str, ...]] = {
    "ب": ("ت", "ث", "ن"), "ت": ("ب", "ث", "ن"), "ث": ("ت", "س", "ب"),
    "ج": ("ح", "خ"), "ح": ("ج", "خ"), "خ": ("ح", "ج"),
    "د": ("ذ", "ض"), "ذ": ("د", "ز"),
    "ر": ("ز", "د"), "ز": ("ر", "ذ"),
    "س": ("ش", "ص"), "ش": ("س", "ث"),
    "ص": ("ض", "س"), "ض": ("ص", "د"),
    "ط": ("ظ", "ت"), "ظ": ("ط", "ذ"),
    "ع": ("غ", "أ"), "غ": ("ع", "ق"),
    "ف": ("ق", "ب"), "ق": ("ف", "غ"),
    "ك": ("ل", "ق"), "ل": ("ك", "ا"),
    "م": ("ه", "ع"), "ن": ("ب", "ت", "ي"),
    "ه": ("ة", "ح", "م"), "ة": ("ه", "ت"),
    "و": ("ف", "ر"), "ي": ("ب", "ت", "ى"),
    "أ": ("إ", "ع"), "ى": ("ي", "ا"),
}


# Vowel-matched Arabic anchor words (Fatha / Damma / Kasra) so `letter_vowel` drills speak unmistakable
# real Kuwaiti/MSA words beginning with the exact target consonant + target short vowel!
_LETTER_VOWEL_ANCHORS: Dict[str, Tuple[str, str, str]] = {
    "ب": ("بَطَّةٌ", "بُسْتَانٌ", "بِنْتٌ"),
    "ت": ("تَمْرٌ", "تُفَّاحٌ", "تِلْمِيذٌ"),
    "ث": ("ثَعْلَبٌ", "ثُعْبَانٌ", "ثِيَابٌ"),
    "ج": ("جَمَلٌ", "جُبْنٌ", "جِسْرٌ"),
    "ح": ("حَدِيقَةٌ", "حُوتٌ", "حِصَانٌ"),
    "خ": ("خَرُوفٌ", "خُبْزٌ", "خِيَارٌ"),
    "د": ("دَفْتَرٌ", "دُبٌّ", "دِيكٌ"),
    "ذ": ("ذَهَبٌ", "ذُرَةٌ", "ذِئْبٌ"),
    "ر": ("رَمْلٌ", "رُمَّانٌ", "رِيشَةٌ"),
    "ز": ("زَهْرَةٌ", "زُجَاجٌ", "زِرٌّ"),
    "س": ("سَمَكٌ", "سُلَّمٌ", "سِتَارٌ"),
    "ش": ("شَمْسٌ", "شُرْطِيٌّ", "شِرَاعٌ"),
    "ص": ("صَقْرٌ", "صُنْدُوقٌ", "صِفْرٌ"),
    "ض": ("ضَابِطٌ", "ضُيُوفٌ", "ضِفْدَعٌ"),
    "ط": ("طَبْلٌ", "طُيُورٌ", "طِفْلٌ"),
    "ظ": ("ظَرْفٌ", "ظُفْرٌ", "ظِلٌّ"),
    "ع": ("عَسَلٌ", "عُصْفُورٌ", "عِنَبٌ"),
    "غ": ("غَزَالٌ", "غُرَابٌ", "غِطَاءٌ"),
    "ف": ("فَرَاشَةٌ", "فُسْتَانٌ", "فِنْجَانٌ"),
    "ق": ("قَمَرٌ", "قُفْلٌ", "قِطَارٌ"),
    "ك": ("كَعْكَةٌ", "كُرَةٌ", "كِتَابٌ"),
    "ل": ("لَبَنٌ", "لُعْبَةٌ", "لِسَانٌ"),
    "م": ("مَطَرٌ", "مُعَلِّمٌ", "مِفْتَاحٌ"),
    "ن": ("نَجْمَةٌ", "نُجُومٌ", "نِسْرٌ"),
    "ه": ("هَرَمٌ", "هُدْهُدٌ", "هِلَالٌ"),
    "و": ("وَرْدَةٌ", "وُجُوهٌ", "وِسَادَةٌ"),
    "ي": ("يَدٌ", "يُوسُفُ", "يَقِينٌ"),
    "أ": ("أَرْنَبٌ", "أُذُنٌ", "إِبْرِيقٌ"),
}


def generate_letter_drills(confirmed_letters: List[str], max_letters: int = 4) -> dict:
    """Build targeted drills from confirmed missed letters in `probe_letters`.

    For each missed letter:
    1. Visual dot/shape contrast against its twin (`letter_contrast`).
    2. Vowel contrast (`letter_vowel`: cycles Fatha / Damma / Kasra with an exact vowel-matched anchor word).
    3. 2 unseen vocalized words starting with the letter (for immediate transfer check).
    """
    unique: List[str] = []
    for raw in confirmed_letters or ():
        ch = _strip_tashkeel(str(raw)).strip()
        if ch and ch not in unique and ch in TRANSFER_BANK_BY_LETTER:
            unique.append(ch)
    chosen = unique[:max_letters]

    items: List[dict] = []
    transfer_words: List[dict] = []
    seen_transfer: Set[str] = set()
    vowel_cycle = (FATHA, DAMMA, KASRA)

    for c_idx, ch in enumerate(chosen):
        twins = [t for t in _LETTER_TWINS.get(ch, ("ب", "ت")) if t != ch][:2]
        contrast_opts = [ch + FATHA] + [t + FATHA for t in twins]
        rng = random.Random(f"let:{ch}")
        rng.shuffle(contrast_opts)

        v_idx = c_idx % 3
        target_vowel = vowel_cycle[v_idx]
        vowel_opts = [ch + FATHA, ch + DAMMA, ch + KASRA]
        rng.shuffle(vowel_opts)
        anchors = _LETTER_VOWEL_ANCHORS.get(ch)
        anchor_word = anchors[v_idx] if anchors else (TRANSFER_BANK_BY_LETTER.get(ch, [ch + target_vowel])[0])

        unseen_pool = list(TRANSFER_BANK_BY_LETTER.get(ch, []))
        random.Random().shuffle(unseen_pool)
        unseen_for_letter = unseen_pool[:2]
        items.append({
            "item_id": f"ld_{len(items) + 1}",
            "practice_mode": "letter_contrast",
            "target": ch,
            "target_display": ch + FATHA,
            "target_letter": ch + FATHA,
            "letter_options": contrast_opts,
            "confused_with": twins[0] if twins else "",
            "confusion": "visual_dots",
            "error_type": "visual_dot_substitution",
            "code": "substitution",
            "unseen_words": unseen_for_letter,
            "prompt_ar": "اختر الحرف الذي سمعته",
        })
        items.append({
            "item_id": f"ld_{len(items) + 1}",
            "practice_mode": "letter_vowel",
            "target": ch,
            "target_display": ch + target_vowel,
            "target_letter": ch + target_vowel,
            "audio_cue_text": anchor_word,
            "anchor_word": anchor_word,
            "letter_options": vowel_opts,
            "confused_with": "",
            "confusion": "vowel_diacritics",
            "error_type": "vowel_length_or_diacritic",
            "code": "substitution",
            "unseen_words": unseen_for_letter,
            "prompt_ar": f"ما حركة أول حرف في «{anchor_word}»؟",
        })
        for w in unseen_for_letter:
            bare = _normalize_passage_token(w)
            if bare and bare not in seen_transfer:
                seen_transfer.add(bare)
                transfer_words.append({
                    "word_id": f"ltw{len(transfer_words) + 1}",
                    "target": bare,
                    "display": w,
                    "skill_id": "visual_dots",
                    "focus_letter": ch,
                })

    return {
        "kind": "letter_drill",
        "skill_id": "visual_dots",
        "letters": chosen,
        "status": "draft" if items else "empty",
        "items": items,
        "transfer_words": transfer_words[:3],
    }
