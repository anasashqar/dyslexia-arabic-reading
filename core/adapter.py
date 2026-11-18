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
}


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


def _apply_word_override(diac_word: str) -> str:
    """Apply curated lexical override if the bare word matches `WORD_DIACRITIC_OVERRIDES`."""
    raw = strip_diacritics(diac_word)
    if raw in WORD_DIACRITIC_OVERRIDES:
        return WORD_DIACRITIC_OVERRIDES[raw]
    pairs = _split_base_and_marks(diac_word)
    return "".join(b + m for b, m in pairs)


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
