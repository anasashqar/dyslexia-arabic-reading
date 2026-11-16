"""Generate personalized practice items from the child's own confirmed reading errors.

For each confirmed error word:
1. Cleans the target word (e.g. strips leading 'بعد ' from gap self-corrections).
2. Identifies the primary confused letter index (`focus_index`) and confusion category.
3. Generates 2–3 plausible Arabic distractors by substituting letters from
   `VISUAL_GROUPS` (dot/shape similarity) and `PHONETIC_GROUPS` (emphatic/articulatory proximity).
4. Formats the output to match `docs/game_contract.md` for both the built-in drill and
   the volunteer team's HTML5 game.
"""

from __future__ import annotations

import random
import re
from typing import Callable, Dict, List, Optional, Set, Tuple

from core.skills import PHONETIC_GROUPS, VISUAL_GROUPS

_ALL_GROUPS: Tuple[Set[str], ...] = VISUAL_GROUPS + PHONETIC_GROUPS
_DIACRITICS = re.compile(r"[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED]")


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

    # Fallback: first non-'ال' letter that belongs to any confusion group
    start_pos = 2 if bare.startswith("ال") and len(bare) > 2 else 0
    for idx in range(start_pos, len(bare)):
        if _groups_for_letter(bare[idx]):
            return idx
    for idx in range(0, start_pos):
        if _groups_for_letter(bare[idx]):
            return idx
    return 0


def generate_distractors(
    word: str,
    confused_pairs: List[Tuple[str, str]],
    focus_letters: List[str],
    prefer_mode: str = "any",
    max_distractors: int = 2,
) -> List[Dict]:
    """Return up to *max_distractors* dicts with keys `text` and `swap_index`.

    Prioritizes swapping at the primary `focus_index` across all matching groups
    before falling back to other character positions in the word.
    """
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

    # 1. Exact observed substitutions from confused_pairs
    for expected_char, observed_char in confused_pairs:
        for idx, ch in enumerate(bare):
            if ch == expected_char:
                if _add(_swap_letter(bare, idx, observed_char), idx):
                    return results

    # 2. Alternatives at the primary focus_index first
    primary_idx = find_focus_index(bare, confused_pairs, focus_letters)
    if 0 <= primary_idx < len(bare):
        ch = bare[primary_idx]
        for grp in _groups_for_letter(ch, prefer=prefer_mode):
            for alt in sorted(grp):
                if alt != ch:
                    if _add(_swap_letter(bare, primary_idx, alt), primary_idx):
                        return results

    # 3. Other focus letters anywhere in the word
    for fl in focus_letters:
        for idx, ch in enumerate(bare):
            if ch == fl:
                for grp in _groups_for_letter(fl, prefer=prefer_mode):
                    for alt in sorted(grp):
                        if alt != fl:
                            if _add(_swap_letter(bare, idx, alt), idx):
                                return results

    # 4. Fallback: any confusable letter in the word (skipping 'ال' prefix first)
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
    """Build practice items matching the `docs/game_contract.md` schema."""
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
            "target": bare_word,
            "target_display": target_display,
            "letters": list(bare_word),
            "focus_index": focus_idx,
            "target_letter": target_letter,
            "confused_with": confused_with,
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
