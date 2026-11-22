"""Selective and full Arabic text adaptation with lexical diacritic overrides.

Produces two synchronized representations from raw Arabic text:
- `display_text`: diacritized & segmented for the student based on support level / trouble words
- `aligner_text`: clean undiacritized text safe for CTC forced alignment (`uroman`)
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Dict, Iterable, List, Set

DIACRITIC_RE = re.compile(r"[\u0617-\u061A\u064B-\u0652\u0670]")
HARAKA_CHARS = set("\u064B\u064C\u064D\u064E\u064F\u0650\u0651\u0652\u0670")
SHADDA = "\u0651"
FATHA = "\u064E"
DAMMA = "\u064F"
KASRA = "\u0650"
SUKUN = "\u0652"
TANWEEN_FATH = "\u064B"
SHORT_VOWEL_MARKS = {FATHA, DAMMA, KASRA, "\u064B", "\u064C", "\u064D"}

# Verified overrides for words where `arabic-diacritizer` produces lexical or morphological errors
WORD_DIACRITIC_OVERRIDES: Dict[str, str] = {
    "مسرعة": "مُسْرِعَةً",
    "مسرعا": "مُسْرِعًا",
    "وقلما": "وَقَلَمًا",
    "قلما": "قَلَمًا",
    "أزرق": "أَزْرَقَ",
    "صاحبه": "صَاحِبَهُ",
    "بمسطرته": "بِمِسْطَرَتِهِ",
    "قرب": "قُرْبَ",
    "الشاطئ": "الشَّاطِئِ",
    "الضيق": "الضَّيِّقِ",
    "المدرسي": "الْمَدْرَسِيِّ",
    "علمية": "عِلْمِيَّةٍ",
    "كوبا": "كُوبًا",
    "صديقتها": "صَدِيقَتَهَا",
    "البارد": "الْبَارِدِ",
    "القريبة": "الْقَرِيبَةِ",
    "سلم": "سَلَّمَ",
    "يعلمون": "يَعْلَمُونَ",
    "الشمس": "الشَّمْسُ",
    "أشرقت": "أَشْرَقَتِ",
    "أصدقائه": "أَصْدِقَائِهِ",
    "الدرس": "الدَّرْسَ",
}

# Verified fallback lexicon derived automatically from the 18 manually vocalized curriculum passages
# (explicit `WORD_DIACRITIC_OVERRIDES` above always take precedence).
try:
    from core.curriculum import extract_curriculum_diacritic_map as _extract_curr_map
    for _k, _v in _extract_curr_map().items():
        WORD_DIACRITIC_OVERRIDES.setdefault(_k, _v)
except Exception:
    pass


@dataclass
class AdaptedText:
    """Output bundle containing both visual reading text and aligner-safe reference text."""

    display_text: str
    aligner_text: str
    tokens: List[dict]


def strip_diacritics(text: str) -> str:
    """Remove all Arabic diacritical marks while preserving base letters."""
    return DIACRITIC_RE.sub("", text)


def _sanitize_marks(marks: str) -> str:
    """Remove impossible Arabic diacritic combinations on a single base letter (e.g. sukun + shadda)."""
    if not marks:
        return ""
    has_shadda = SHADDA in marks
    # Pick at most one primary vowel/sukun mark; if shadda is present, sukun is invalid
    vowel = ""
    for ch in marks:
        if ch in SHORT_VOWEL_MARKS:
            vowel = ch
            break
        if ch == SUKUN and not has_shadda and not vowel:
            vowel = SUKUN
    return (SHADDA if has_shadda else "") + vowel


def _split_base_and_marks(word: str) -> List[tuple[str, str]]:
    """Pair each base Arabic character with its sanitized attached combining diacritics."""
    pairs: List[tuple[str, str]] = []
    for ch in word:
        if ch in HARAKA_CHARS:
            if pairs:
                base, marks = pairs[-1]
                pairs[-1] = (base, marks + ch)
        else:
            pairs.append((ch, ""))
    return [(b, _sanitize_marks(m)) for b, m in pairs]


split_base_and_marks = _split_base_and_marks


def _mark_kind(marks: str) -> str:
    """Classify the primary Arabic diacritic on a letter for dyslexia-friendly color-coding."""
    if not marks:
        return "none"
    if SHADDA in marks:
        return "shadda"
    if FATHA in marks or "\u064B" in marks or "\u0670" in marks:
        return "fatha"
    if DAMMA in marks or "\u064C" in marks:
        return "damma"
    if KASRA in marks or "\u064D" in marks:
        return "kasra"
    if SUKUN in marks:
        return "sukun"
    return "none"


def segment_arabic_word(word: str) -> List[dict]:
    """Pure-Python splitter: returns base Arabic characters paired with sanitized diacritics and mark kind."""
    return [
        {"base": base, "marks": marks, "mark_kind": _mark_kind(marks)}
        for base, marks in _split_base_and_marks(word)
    ]


def compute_adaptive_tokens(
    text: str,
    tracker_states=None,
    confirmed_errors: Iterable[dict] = (),
    pre_diacritized: str | None = None,
    diacritize_fn=None,
    force_full: bool = False,
) -> dict:
    """Compute per-word adaptive diacritic fading from student BKT state + confirmed errors.

    - Struggling / recently errored words -> `full` diacritics.
    - Mastered skills (`p_known >= 0.80`) with no recent error -> `faded` (stripped, click-to-peek).
    - Intermediate words -> `selective` (internal vowel/shadda cues without final case endings).
    """
    clean = strip_diacritics(text or "").strip()
    if not clean:
        return {"tokens": [], "fading_pct": 0, "full_count": 0, "faded_count": 0}

    # Normalize tracker_states (accepts SkillTracker, list of dicts, or dict[skill_id -> p_known/state])
    p_map: Dict[str, float] = {}
    if tracker_states is not None:
        if hasattr(tracker_states, "states"):
            for sid, st in tracker_states.states.items():
                p_map[sid] = float(getattr(st, "p_known", 0.25))
        elif isinstance(tracker_states, list):
            for row in tracker_states:
                if isinstance(row, dict) and row.get("skill_id"):
                    p_map[row["skill_id"]] = float(row.get("p_known", 0.25))
        elif isinstance(tracker_states, dict):
            for sid, val in tracker_states.items():
                if isinstance(val, dict):
                    p_map[sid] = float(val.get("p_known", 0.25))
                elif hasattr(val, "p_known"):
                    p_map[sid] = float(val.p_known)
                else:
                    p_map[sid] = float(val)

    errored_words: Set[str] = set()
    focus_letters: Set[str] = set()
    for err in confirmed_errors or ():
        if not isinstance(err, dict):
            continue
        w = strip_diacritics(str(err.get("clean_word") or err.get("word") or "")).strip()
        if w.startswith("بعد "):
            w = w[4:].strip()
        if w:
            errored_words.add(w)
        for fl in err.get("focus_letters") or ():
            if fl:
                focus_letters.add(str(fl))
        for pair in err.get("confused_pairs") or ():
            if isinstance(pair, (list, tuple)) and pair:
                focus_letters.add(str(pair[0]))

    p_vals = list(p_map.values())
    all_mastered = bool(p_vals) and all(v >= 0.80 for v in p_vals)
    vowel_p = p_map.get("vowel_diacritics")
    avg_p = (sum(p_vals) / len(p_vals)) if p_vals else 0.50
    mastered_reading = all_mastered or (vowel_p is not None and vowel_p >= 0.80 and avg_p >= 0.72)

    if pre_diacritized and strip_diacritics(pre_diacritized).split() == clean.split():
        diac_words = pre_diacritized.split()
    elif diacritize_fn is not None:
        try:
            diac_text = diacritize_fn(clean)
            diac_words = diac_text.split() if len(diac_text.split()) == len(clean.split()) else clean.split()
        except Exception:
            diac_words = clean.split()
    else:
        diac_words = (pre_diacritized or clean).split()

    tokens: List[dict] = []
    full_count = 0
    faded_count = 0
    for tok in diac_words:
        m = re.match(r"^([^\u0621-\u0652\u0670a-zA-Z0-9]*)(.*?)([^\u0621-\u0652\u0670a-zA-Z0-9]*)$", tok)
        if not m:
            continue
        lead, core, trail = m.groups()
        if not core:
            continue
        raw_core = strip_diacritics(core)
        full_core = _apply_word_override(core)
        has_focus = any(c in focus_letters for c in raw_core)
        is_errored = raw_core in errored_words

        if force_full or is_errored or (has_focus and avg_p < 0.80):
            level = "full"
            adapted_core = full_core
            full_count += 1
        elif mastered_reading and not is_errored:
            level = "faded"
            adapted_core = raw_core
            faded_count += 1
        elif len(raw_core) <= 3 and not has_focus and avg_p >= 0.65:
            # High-frequency short words fade ONLY once measured skill mastery is >= 0.65 (never on beginners!)
            level = "faded"
            adapted_core = raw_core
            faded_count += 1
        else:
            level = "selective"
            adapted_core, _ = _selective_word(full_core, "medium", focus_letters, False)

        raw_tok = f"{lead}{raw_core}{trail}"
        full_tok = f"{lead}{full_core}{trail}"
        adapted_tok = f"{lead}{adapted_core}{trail}"
        tokens.append({
            "raw": raw_tok,
            "full": full_tok,
            "adapted": adapted_tok,
            "level": level,
            "is_errored": is_errored,
            "segments_full": segment_arabic_word(full_tok),
            "segments_adapted": segment_arabic_word(adapted_tok),
        })

    total = len(tokens)
    fading_pct = round(100 * faded_count / total) if total else 0
    return {
        "tokens": tokens,
        "fading_pct": fading_pct,
        "full_count": full_count,
        "faded_count": faded_count,
    }


def _apply_word_override(diac_word: str) -> str:
    """Apply curated lexical override and strip impossible mid-word Tanween hallucinations."""
    raw = strip_diacritics(diac_word)
    if raw in WORD_DIACRITIC_OVERRIDES:
        return WORD_DIACRITIC_OVERRIDES[raw]
    pairs = _split_base_and_marks(diac_word)
    n = len(pairs)
    cleaned: List[str] = []
    tanween_chars = ("\u064B", "\u064C", "\u064D")
    for idx, (b, m) in enumerate(pairs):
        if any(tc in m for tc in tanween_chars):
            valid_pos = (idx == n - 1) or (idx == n - 2 and pairs[n - 1][0] in ("ا", "ى"))
            if not valid_pos:
                for tc in tanween_chars:
                    m = m.replace(tc, "")
        cleaned.append(b + m)
    return "".join(cleaned)


def _selective_word(
    diac_word: str,
    level: str,
    focus_letters: Set[str],
    enable_morph_split: bool,
) -> tuple[str, bool]:
    """Keep only helpful internal marks (removing final case-ending clutter)."""
    diac_word = _apply_word_override(diac_word)
    pairs = _split_base_and_marks(diac_word)
    if not pairs:
        return diac_word, False

    raw = "".join(b for b, _ in pairs)
    n = len(pairs)
    has_focus = any(b in focus_letters for b, _ in pairs)

    if level == "low":
        out = []
        for idx, (base, marks) in enumerate(pairs):
            keep = SHADDA if (SHADDA in marks and idx < n - 1) else ""
            out.append(base + keep)
        return "".join(out), False

    out = []
    for idx, (base, marks) in enumerate(pairs):
        is_last = idx == n - 1
        next_base = pairs[idx + 1][0] if idx + 1 < n else ""
        if is_last:
            keep = TANWEEN_FATH if (TANWEEN_FATH in marks and base != "ة") else ""
        else:
            redundant_short = (
                (FATHA in marks and next_base in ("ا", "ى"))
                or (KASRA in marks and next_base == "ي")
                or (DAMMA in marks and next_base == "و")
            )
            if level == "high":
                if SHADDA in marks:
                    v = KASRA if (KASRA in marks and next_base != "ي") else DAMMA if (DAMMA in marks and next_base != "و") else ""
                    keep = SHADDA + v
                elif not redundant_short and (KASRA in marks or DAMMA in marks or SUKUN in marks):
                    keep = KASRA if KASRA in marks else DAMMA if DAMMA in marks else SUKUN
                elif not redundant_short and FATHA in marks and base in focus_letters:
                    keep = FATHA
                else:
                    keep = ""
            else:
                if SHADDA in marks:
                    keep = SHADDA
                elif not redundant_short and (n >= 5 or has_focus) and (KASRA in marks or DAMMA in marks):
                    keep = KASRA if KASRA in marks else DAMMA
                else:
                    keep = ""
        out.append(base + keep)

    rendered = "".join(out)

    morph_split = False
    if enable_morph_split and level == "high" and len(raw) >= 6:
        for pref in ("فال", "بال", "كال", "لل"):
            if raw.startswith(pref) and len(raw) - len(pref) >= 3:
                split_pairs = _split_base_and_marks(rendered)
                head = "".join(b + m for b, m in split_pairs[:1])
                tail = "".join(b + m for b, m in split_pairs[1:])
                rendered = f"{head}\u0640\u200a·\u200a{tail}"
                morph_split = True
                break

    return rendered, morph_split


class TextAdapter:
    """Adapts Arabic reading passages cleanly with lazy diacritizer loading and overrides."""

    def __init__(self) -> None:
        self._diacritizer = None

    def _get_diacritizer(self):
        if self._diacritizer is None:
            from diacritize import Diacritizer

            self._diacritizer = Diacritizer.from_pretrained(no_cache=True)
        return self._diacritizer

    def diacritize_word(
        self,
        word: str,
        sentence_context: str = "",
        strip_final_case: bool = False,
    ) -> str:
        """Return a fully diacritized Arabic word extracted from sentence context or override map."""
        clean_word = strip_diacritics(word).strip()
        if not clean_word:
            return word

        if clean_word in WORD_DIACRITIC_OVERRIDES:
            diac_target = WORD_DIACRITIC_OVERRIDES[clean_word]
        else:
            diac_target = ""
            if sentence_context:
                clean_sent = strip_diacritics(sentence_context)
                diac_sent = self._get_diacritizer().diacritize(clean_sent)
                for tok in diac_sent.split():
                    core = re.sub(r"^[^\u0621-\u0652\u0670]+|[^\u0621-\u0652\u0670]+$", "", tok)
                    if strip_diacritics(core) == clean_word:
                        diac_target = _apply_word_override(core)
                        break

            if not diac_target:
                carrier = f"هذا {clean_word} واضح"
                diac_carrier = self._get_diacritizer().diacritize(carrier).split()
                raw_target = diac_carrier[1] if len(diac_carrier) >= 2 else self._get_diacritizer().diacritize(clean_word).strip()
                diac_target = _apply_word_override(raw_target)

        if not strip_final_case:
            return diac_target
        pairs = _split_base_and_marks(diac_target)
        if not pairs:
            return diac_target
        last_base, last_marks = pairs[-1]
        keep_last = TANWEEN_FATH if (TANWEEN_FATH in last_marks and last_base != "ة") else ""
        pairs[-1] = (last_base, keep_last)
        return "".join(b + m for b, m in pairs)

    def adapt(
        self,
        text: str,
        level: str = "medium",
        focus_letters: Iterable[str] = (),
        enable_morph_split: bool = True,
        pre_diacritized: str | None = None,
        trouble_words: Iterable[str] = (),
    ) -> AdaptedText:
        """Generate adapted `display_text` alongside clean `aligner_text`."""
        clean = strip_diacritics(text)
        focus_set = set(focus_letters)
        trouble_set = {strip_diacritics(w).strip() for w in trouble_words if w}
        diac = pre_diacritized if pre_diacritized is not None else self._get_diacritizer().diacritize(clean)

        display_tokens: List[str] = []
        aligner_tokens: List[str] = []
        token_meta: List[dict] = []

        for tok in diac.split():
            m = re.match(r"^([^\u0621-\u0652\u0670a-zA-Z0-9]*)(.*?)([^\u0621-\u0652\u0670a-zA-Z0-9]*)$", tok)
            if not m:
                continue
            lead, core, trail = m.groups()
            if not core:
                display_tokens.append(tok)
                continue
            raw_core = strip_diacritics(core)
            fixed_core = _apply_word_override(core)
            if raw_core in trouble_set:
                adapted_core, did_split = fixed_core, False
            else:
                adapted_core, did_split = _selective_word(fixed_core, level, focus_set, enable_morph_split)
            display_tokens.append(f"{lead}{adapted_core}{trail}")
            aligner_tokens.append(raw_core)
            token_meta.append({
                "raw": raw_core,
                "full_diac": fixed_core,
                "adapted": adapted_core,
                "morph_split": did_split,
                "has_focus": any(c in focus_set for c in raw_core),
                "is_trouble": raw_core in trouble_set,
            })

        return AdaptedText(
            display_text=" ".join(display_tokens),
            aligner_text=" ".join(aligner_tokens),
            tokens=token_meta,
        )
