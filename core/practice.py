"""Generate personalized, Orton-Gillingham-aligned practice items from the child's own confirmed errors.

Pedagogical principles enforced here:
1. Positive orthographic mapping: avoid exposing dyslexic learners to misspelled non-words in UI drills;
   instead provide connected letter-cloze slots (`masked_word`, `letter_options`), Arabic dot metadata
   (`dot_info`), and real-word passage choices (`real_context_options`).
2. Multi-channel cues: each item includes `target_display` (contextual full tashkeel), `target_letter`,
   `confused_with`, and `confusion` (`visual_dots` | `phonetic_emphatics` | `omission_tracking` | `fluency_hesitation`).
"""

from __future__ import annotations

import random
import re
from typing import Callable, Dict, List, Optional, Set, Tuple

from core.skills import PHONETIC_GROUPS, VISUAL_GROUPS

_ALL_GROUPS: Tuple[Set[str], ...] = VISUAL_GROUPS + PHONETIC_GROUPS
_DIACRITICS = re.compile(r"[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED]")
_NON_LEFT_JOINERS = set("اأإآدذرزوؤةىء")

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


def clean_target_word(word: str) -> str:
    """Normalize a diagnostic word label (e.g. 'بعد كتاب' -> 'كتاب')."""
    w = word.strip()
    if w.startswith("بعد "):
        w = w[4:].strip()
    return _strip_tashkeel(w)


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
    """Build practice items matching the upgraded `docs/game_contract.md` schema."""
    if passage_words is None:
        passage_words = passage_text.split()
    bare_passage_words = [_strip_tashkeel(w) for w in passage_words]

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
        if not distractors:
            continue

        options = [bare_word] + [d["text"] for d in distractors]
        rng.shuffle(options)

        focus_idx = find_focus_index(bare_word, confused_pairs, focus_letters)
        target_letter = bare_word[focus_idx] if 0 <= focus_idx < len(bare_word) else ""
        confused_with = ""
        for exp_c, obs_c in confused_pairs:
            if exp_c == target_letter:
                confused_with = obs_c
                break
        if not confused_with and distractors and 0 <= focus_idx < len(distractors[0]["text"]):
            confused_with = distractors[0]["text"][focus_idx]

        prefix, suffix, masked_word = build_connected_cloze(bare_word, focus_idx)
        letter_opts = generate_letter_options(target_letter, confused_pairs, prefer_mode=prefer, max_options=3)
        rng.shuffle(letter_opts)

        # Real-word context alternatives from the same passage (never misspelled non-words)
        other_real = [w for w in dict.fromkeys(bare_passage_words) if w != bare_word and len(w) >= 3]
        real_choices = [bare_word] + other_real[:2]
        rng.shuffle(real_choices)

        practice_mode = "context_word_pick" if skill_id == "omission_tracking" else "letter_cloze"

        try:
            word_idx = bare_passage_words.index(bare_word)
        except ValueError:
            word_idx = -1

        target_display = diacritize_word_fn(bare_word) if diacritize_word_fn else bare_word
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
            "target_letter": target_letter,
            "confused_with": confused_with,
            "dot_info": LETTER_DOT_INFO.get(target_letter),
            "prefix": prefix,
            "suffix": suffix,
            "masked_word": masked_word,
            "letter_options": letter_opts,
            "real_context_options": real_choices,
            "options": options,
            "distractors": [d["text"] for d in distractors],
            "confusion": skill_id,
            "error_type": err.get("error_type", ""),
            "sentence": passage_text,
            "sentence_word_index": word_idx,
            "play_start": play_start,
            "play_end": play_end,
            "child_audio_url": child_audio_url,
        })

    return items
