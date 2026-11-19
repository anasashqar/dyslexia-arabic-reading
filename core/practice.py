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

from core.adapter import DAMMA, FATHA, KASRA, SHADDA, SUKUN, TANWEEN_FATH, split_base_and_marks
from core.skills import PHONETIC_GROUPS, VISUAL_GROUPS, code_for_error_type

_ALL_GROUPS: Tuple[Set[str], ...] = VISUAL_GROUPS + PHONETIC_GROUPS
_DIACRITICS = re.compile(r"[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED]")
_EDGE_PUNCT = re.compile(r"^[\s،.؟!؛:\"'()\[\]\-–—«»]+|[\s،.؟!؛:\"'()\[\]\-–—«»]+$")
_NON_LEFT_JOINERS = set("اأإآدذرزوؤةىء")
_DEFINITE_PREFIXES = ("وال", "فال", "بال", "كال", "لل", "ال")
_ATTACHED_SUFFIXES = ("ات", "ون", "ين", "ان", "ها", "هم", "ة")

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


def build_word_segments(target_display: str, bare_word: str) -> Tuple[List[dict], List[str]]:
    """Segment an Arabic word into connected prefix/syllable/suffix spans preserving full cursive text."""
    pairs = split_base_and_marks(target_display)
    n = len(bare_word)
    if not bare_word or len(pairs) != n:
        chip = target_display or bare_word
        return [{"text": chip, "display_chip": chip, "bare": bare_word, "role": "stem", "start": 0, "end": n}], [chip]

    spans: List[Tuple[int, int, str]] = []
    idx = 0
    for pref in _DEFINITE_PREFIXES:
        if bare_word.startswith(pref) and n - len(pref) >= 3:
            spans.append((0, len(pref), "prefix"))
            idx = len(pref)
            break

    stem_end = n
    suffix_span: Optional[Tuple[int, int, str]] = None
    for suf in _ATTACHED_SUFFIXES:
        if bare_word.endswith(suf) and (n - idx - len(suf)) >= 3:
            stem_end = n - len(suf)
            suffix_span = (stem_end, n, "suffix")
            break

    marked_count = sum(1 for _, m in pairs[idx:stem_end] if m)
    if marked_count == 0:
        while idx < stem_end:
            end = min(stem_end, idx + 2 if (stem_end - idx) > 3 else stem_end)
            spans.append((idx, end, "syllable"))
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
            spans.append((start, idx, "syllable"))

    if suffix_span is not None:
        spans.append(suffix_span)

    segments: List[dict] = []
    chips: List[str] = []
    for s, e, role in spans:
        seg_text = "".join(b + m for b, m in pairs[s:e])
        chip = _with_tatweel_joins(bare_word, seg_text, s, e)
        segments.append({
            "text": seg_text,
            "display_chip": chip,
            "bare": bare_word[s:e],
            "role": role,
            "start": s,
            "end": e,
        })
        chips.append(chip)
    return segments, chips


def build_phrase_context(passage_words: List[str], word_idx: int) -> str:
    """Return a 2-3 word connected phrase window centered around *word_idx*."""
    if not passage_words or word_idx < 0 or word_idx >= len(passage_words):
        return ""
    lo = max(0, word_idx - 1)
    hi = min(len(passage_words), word_idx + 2)
    return " ".join(passage_words[lo:hi])


def build_vowel_contrast(target_display: str, bare_word: str) -> Optional[dict]:
    """Build same-consonant short-vs-long-vowel or shadda contrast choices for `vowel_diacritics`."""
    pairs = split_base_and_marks(target_display)
    n = len(pairs)
    if not bare_word or n != len(bare_word):
        return None

    # 1. Prefer consonant + bare long vowel (ا/و/ي) inside the word
    for idx in range(n - 1):
        c_base, c_marks = pairs[idx]
        v_base, v_marks = pairs[idx + 1]
        if not v_marks and v_base in ("ا", "و", "ي") and c_base not in ("ا", "و", "ي"):
            long_form = f"{c_base}{c_marks}{v_base}"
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

    # 3. Fallback: short-vowel contrast on first vowelized internal consonant
    for idx, (c_base, c_marks) in enumerate(pairs):
        if c_base not in ("ا", "و", "ي") and any(v in c_marks for v in (FATHA, DAMMA, KASRA)):
            cur_v = FATHA if FATHA in c_marks else DAMMA if DAMMA in c_marks else KASRA
            long_pair = f"{c_base}{cur_v}{'ا' if cur_v == FATHA else 'و' if cur_v == DAMMA else 'ي'}"
            alt_v = KASRA if cur_v == FATHA else FATHA
            target_opt = f"{c_base}{cur_v}"
            pre, suf, _ = build_diacritized_cloze(target_display, bare_word, idx)
            return {
                "target_option": target_opt,
                "options": [target_opt, long_pair, f"{c_base}{alt_v}"],
                "prefix_display": pre,
                "suffix_display": suf,
            }
    return None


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
        other_real = [w for w in dict.fromkeys(bare_passage_words) if w and w != bare_word and len(w) >= 3]
        if len(other_real) < 2:
            other_real = [w for w in dict.fromkeys(bare_passage_words) if w and w != bare_word and len(w) >= 2]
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
        prefix_disp, suffix_disp, masked_disp = build_diacritized_cloze(target_display, bare_word, focus_idx)
        morph_segments, syllable_chunks = build_word_segments(target_display, bare_word)
        vowel_contrast = build_vowel_contrast(target_display, bare_word) if skill_id == "vowel_diacritics" else None
        if vowel_contrast and len(vowel_contrast["options"]) >= 2:
            rng.shuffle(vowel_contrast["options"])
        elif practice_mode == "vowel_contrast":
            practice_mode = "context_word_pick"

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
# Curated vocalized Arabic words mapped to the 6 skills & 9 confusable letter groups.
# Strictly filtered at runtime so NONE overlap with the original reading passage.
TRANSFER_BANK_BY_SKILL: Dict[str, List[Tuple[str, str]]] = {
    "phonetic_emphatics": [
        ("صَقْرٌ", "ص"), ("ضِفْدَعٌ", "ض"), ("طَائِرٌ", "ط"), ("ظَرْفٌ", "ظ"),
        ("قَمَرٌ", "ق"), ("عُصْفُورٌ", "ص"), ("ضَوْءٌ", "ض"), ("طَبِيبٌ", "ط"),
        ("سَمَكٌ", "س"), ("دَفْتَرٌ", "د"),
    ],
    "visual_dots": [
        ("تُفَّاحٌ", "ت"), ("ثَعْلَبٌ", "ث"), ("بُسْتَانٌ", "ب"), ("نَجْمَةٌ", "ن"),
        ("جَمَلٌ", "ج"), ("خَرُوفٌ", "خ"), ("حَدِيقَةٌ", "ح"), ("غَزَالٌ", "غ"),
        ("فَرَاشَةٌ", "ف"), ("زَهْرَةٌ", "ز"),
    ],
    "vowel_diacritics": [
        ("جِبَالٌ", "ب"), ("شُمُوسٌ", "ش"), ("عِنَبٌ", "ع"), ("رُمَّانٌ", "ر"),
        ("كُرْسِيٌّ", "ك"), ("سَحَابٌ", "س"), ("مِفْتَاحٌ", "ف"), ("حِصَانٌ", "ص"),
        ("بُيُوتٌ", "ب"), ("قِطَارٌ", "ق"),
    ],
    "morphological_structure": [
        ("مَلْعَبٌ", "ل"), ("مَطْبَخٌ", "ط"), ("مِظَلَّةٌ", "ظ"), ("مِقَصٌّ", "ق"),
        ("مَزْرَعَةٌ", "ز"), ("مَسْبَحٌ", "س"), ("شَجَرَةٌ", "ش"), ("وَرْدَةٌ", "و"),
    ],
    "omission_tracking": [
        ("مِنْدِيلٌ", "ن"), ("مِصْبَاحٌ", "ص"), ("صُنْدُوقٌ", "د"), ("عُنْقُودٌ", "ع"),
        ("فِنْجَانٌ", "ف"), ("شُرْطِيٌّ", "ش"), ("حَقِيبَةٌ", "ح"), ("سَفِينَةٌ", "س"),
    ],
    "fluency_hesitation": [
        ("بَحْرٌ", "ب"), ("نَهْرٌ", "ن"), ("قَلْعَةٌ", "ق"), ("غَيْمَةٌ", "غ"),
        ("جِسْرٌ", "ج"), ("ثَلْجٌ", "ث"), ("ذَهَبٌ", "ذ"), ("مَطَرٌ", "ط"),
    ],
}

TRANSFER_BANK_BY_LETTER: Dict[str, List[str]] = {
    "ب": ["بُسْتَانٌ", "بَطَّةٌ", "بَحْرٌ", "بَيْتٌ"],
    "ت": ["تُفَّاحٌ", "تَمْرٌ", "تَاجٌ", "تِمْسَاحٌ"],
    "ث": ["ثَعْلَبٌ", "ثَلْجٌ", "ثَوْبٌ", "ثَمَرٌ"],
    "ن": ["نَجْمَةٌ", "نَحْلَةٌ", "نَهْرٌ", "نَافِذَةٌ"],
    "ج": ["جَمَلٌ", "جِسْرٌ", "جَبَلٌ", "جَزَرٌ"],
    "ح": ["حَدِيقَةٌ", "حِصَانٌ", "حَقِيبَةٌ", "حَمَامَةٌ"],
    "خ": ["خَرُوفٌ", "خَيْمَةٌ", "خُبْزٌ", "خَاتَمٌ"],
    "د": ["دَفْتَرٌ", "دُرْجٌ", "دِيكٌ", "دَوَاءٌ"],
    "ذ": ["ذُرَةٌ", "ذِئْبٌ", "ذَيْلٌ", "ذَهَبٌ"],
    "ر": ["رُمَّانٌ", "رِيشَةٌ", "رَمْلٌ", "رَغِيفٌ"],
    "ز": ["زَهْرَةٌ", "زَرَافَةٌ", "زَيْتُونٌ", "زَوْرَقٌ"],
    "س": ["سَمَكٌ", "سَحَابٌ", "سَفِينَةٌ", "سَاعَةٌ"],
    "ش": ["شَجَرَةٌ", "شَمْسٌ", "شُرْطِيٌّ", "شَاطِئٌ"],
    "ص": ["صَقْرٌ", "صُنْدُوقٌ", "صَحْنٌ", "صَارُوخٌ"],
    "ض": ["ضِفْدَعٌ", "ضَوْءٌ", "ضَابِطٌ", "ضِرْسٌ"],
    "ط": ["طَائِرٌ", "طَبِيبٌ", "طَاوِلَةٌ", "طَبْلٌ"],
    "ظ": ["ظَرْفٌ", "ظِلٌّ", "ظَبْيٌ", "ظُفْرٌ"],
    "ع": ["عُصْفُورٌ", "عِنَبٌ", "عَسَلٌ", "عَلَمٌ"],
    "غ": ["غَزَالٌ", "غَيْمَةٌ", "غُرَابٌ", "غَابَةٌ"],
    "ف": ["فَرَاشَةٌ", "فِنْجَانٌ", "فِيلٌ", "فَانُوسٌ"],
    "ق": ["قَمَرٌ", "قِطَارٌ", "قَلْعَةٌ", "قَارِبٌ"],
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

    for ch, sk in focus_queue:
        if len(picked) >= count:
            break
        for w in TRANSFER_BANK_BY_LETTER.get(ch, ()):
            if try_add(w, sk, ch):
                break

    # 2. Fill from confirmed skills and primary_skill
    if primary_skill and primary_skill not in skill_queue:
        skill_queue.append(primary_skill)
    for sk in skill_queue:
        for w, ch in TRANSFER_BANK_BY_SKILL.get(sk, ()):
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
}


def generate_letter_drills(confirmed_letters: List[str], max_letters: int = 4) -> dict:
    """Build targeted drills from confirmed missed letters in `probe_letters`.

    For each missed letter:
    1. Visual dot/shape contrast against its twin (`letter_contrast`).
    2. Vowel contrast (`letter_vowel`: fatha / damma / kasra).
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

    for ch in chosen:
        twins = [t for t in _LETTER_TWINS.get(ch, ("ب", "ت")) if t != ch][:2]
        contrast_opts = [ch + FATHA] + [t + FATHA for t in twins]
        # Deterministic shuffle seeded by letter codepoint so tests stay reproducible
        rng = random.Random(f"let:{ch}")
        rng.shuffle(contrast_opts)

        vowel_opts = [ch + FATHA, ch + DAMMA, ch + KASRA]
        rng.shuffle(vowel_opts)

        unseen_for_letter = TRANSFER_BANK_BY_LETTER.get(ch, [])[:2]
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
            "target_display": ch + FATHA,
            "target_letter": ch + FATHA,
            "letter_options": vowel_opts,
            "confused_with": "",
            "confusion": "vowel_diacritics",
            "error_type": "vowel_length_or_diacritic",
            "code": "substitution",
            "unseen_words": unseen_for_letter,
            "prompt_ar": "اختر الحركة الصحيحة للحرف",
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
