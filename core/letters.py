"""Letter-sound probe («الحروف»): 20 letters with fatha, read row by row; scored per letter by the phoneme engine.

The vowel IS the target here, so the analysis runs in strict mode (core.phonetics `strict_final_vowel`).
Everything in this module is pure (no models, no I/O) so it is testable offline with synthetic posteriors.

STATUS: uncalibrated engineering heuristics, never validated on children, not reviewed by a specialist.
Results describe what the system heard; the teacher decides. No diagnostic meaning.
"""

from __future__ import annotations

from typing import Dict, List, Optional

from core.skills import ERROR_CODES, code_for_phoneme_kind

PROBE_KIND = "probe_letters"
FATHA = "َ"

# 4 rows x 5. Fixed non-alphabetical order: a child cannot recite the alphabet song instead of reading,
# and members of a confusable set are never neighbours (horizontally or vertically; checked by the tests).
LETTER_GRID: List[List[str]] = [
    ["ب", "ر", "ج", "ص", "ع"],
    ["ف", "ث", "ش", "د", "ط"],
    ["ت", "ح", "غ", "ق", "ز"],
    ["س", "ذ", "ظ", "خ", "ض"],
]
COLS = 5
LETTERS: List[str] = [c for row in LETTER_GRID for c in row]

# Confusable sets (same base shape or close articulation) the 20 letters cover.
CONFUSABLE_SETS: List[dict] = [
    {"id": "bt", "label": "ب ت ث", "letters": ["ب", "ت", "ث"]},
    {"id": "jh", "label": "ج ح خ", "letters": ["ج", "ح", "خ"]},
    {"id": "dz", "label": "د ذ", "letters": ["د", "ذ"]},
    {"id": "rz", "label": "ر ز", "letters": ["ر", "ز"]},
    {"id": "ss", "label": "س ش", "letters": ["س", "ش"]},
    {"id": "sd", "label": "ص ض", "letters": ["ص", "ض"]},
    {"id": "tz", "label": "ط ظ", "letters": ["ط", "ظ"]},
    {"id": "eg", "label": "ع غ", "letters": ["ع", "غ"]},
    {"id": "fq", "label": "ف ق", "letters": ["ف", "ق"]},
]
SET_OF: Dict[str, str] = {c: s["id"] for s in CONFUSABLE_SETS for c in s["letters"]}
SET_LABEL: Dict[str, str] = {s["id"]: s["label"] for s in CONFUSABLE_SETS}
assert len(LETTERS) == 20 and set(LETTERS) == set(SET_OF), "grid must hold each confusable letter exactly once"


def plain_text() -> str:
    return " ".join(LETTERS)


def vocalized_text() -> str:
    return " ".join(c + FATHA for c in LETTERS)


def public_items() -> List[dict]:
    """What the client needs to draw the grid (no results)."""
    return [{"index": i, "letter": c, "vocalized": c + FATHA} for i, c in enumerate(LETTERS)]


def public_config() -> dict:
    return {"cols": COLS, "items": public_items(), "sets": CONFUSABLE_SETS, "codes": list(ERROR_CODES)}


def new_probe(student_id: str, session_id: str) -> dict:
    """Session result of an assigned probe the child has not recorded yet."""
    return {
        "probe": "letters", "student_id": student_id, "session_id": session_id, "stage": "assigned",
        "reference_text": plain_text(), "vocalized_text": vocalized_text(), "audio_url": "",
        "items": [], "summary": summarize([]),
    }


def score_one(index: int, ev: Optional[dict]) -> dict:
    """One letter's verdict from its aligner event (phoneme analysis `ph` in strict mode)."""
    from core.phonetics import tokens_to_arabic

    letter = LETTERS[index]
    item = {"index": index, "letter": letter, "vocalized": letter + FATHA, "set_id": SET_OF[letter],
            "ok": None, "code": "unclear", "heard": "", "band": "low", "kind": "", "teacher": None,
            "play_start": 0.0, "play_end": 0.0}
    if ev is None:
        return item
    start = ev.get("ph_start") if ev.get("ph_start") is not None else ev.get("start", 0.0)
    end = ev.get("ph_end") if ev.get("ph_end") is not None else ev.get("end", 0.0)
    item["play_start"] = round(max(0.0, float(start) - 0.05), 3)
    item["play_end"] = round(float(end) + 0.08, 3)
    ph = ev.get("ph")
    if not ph:
        return item  # phoneme analysis unavailable for this letter: not measured, never guessed
    kind = ph.get("kind", "unclear")
    code = code_for_phoneme_kind(kind)
    item.update(ok=code is None, code=code, kind=kind, band=ph.get("band", "low"),
                heard=tokens_to_arabic(str(ph.get("observed", "")).split()),
                expected=tokens_to_arabic(str(ph.get("expected", "")).split()))
    return item


def score_events(events: List[dict]) -> List[dict]:
    return [score_one(i, events[i] if i < len(events) else None) for i in range(len(LETTERS))]


def final_error(item: dict) -> bool:
    """Teacher's decision wins; otherwise the system's (an unmeasured letter counts as not correct)."""
    t = item.get("teacher")
    if t and t.get("error") is not None:
        return bool(t["error"])
    return item.get("ok") is not True


def final_code(item: dict) -> Optional[str]:
    if not final_error(item):
        return None
    t = item.get("teacher")
    return (t or {}).get("code") or item.get("code") or "unclear"


def summarize(items: List[dict]) -> dict:
    """correct/20, the confusable sets with errors, and how many system-flagged letters still wait for the teacher."""
    if not items:
        return {"total": len(LETTERS), "correct": None, "error_sets": [], "pending": 0, "reviewed": False}
    errs = [it for it in items if final_error(it)]
    pending = [it for it in items if it.get("ok") is not True and not (it.get("teacher") and it["teacher"].get("error") is not None)]
    sets = []
    for s in CONFUSABLE_SETS:
        if any(it["set_id"] == s["id"] for it in errs):
            sets.append({"id": s["id"], "label": s["label"]})
    return {"total": len(items), "correct": len(items) - len(errs), "error_sets": sets,
            "pending": len(pending), "reviewed": not pending}


def apply_review(result: dict, decisions: List[dict]) -> List[dict]:
    """Apply teacher decisions ({index, error?, code?}) to a recorded probe; returns the items that got a verdict (labels)."""
    items = result.get("items") or []
    labelled: List[dict] = []
    for d in decisions:
        i = d.get("index")
        if not isinstance(i, int) or not 0 <= i < len(items):
            continue
        it = items[i]
        t = dict(it.get("teacher") or {"error": None, "code": None})
        if d.get("error") is not None:
            t["error"] = bool(d["error"])
        if d.get("code") in ERROR_CODES:
            t["code"] = d["code"]
        if t.get("error") is False:
            t["code"] = None
        it["teacher"] = t
        if t.get("error") is not None:
            labelled.append(it)
    result["summary"] = summarize(items)
    return labelled


# ---------------------------------------------------------------- demo (adult / synthetic, never presented as a child)
def _demo_event(letter: str, kind: str, obs: str, band: str) -> dict:
    from core.phonetics import LETTER_TO_CONS

    exp = f"{LETTER_TO_CONS[letter]} a"
    return {"start": 0.0, "end": 0.0, "ph": {"kind": kind, "observed": obs, "expected": exp, "band": band}}


def demo_events() -> List[dict]:
    """Hand-written verdicts (no audio, no model) so the committee can see the result screen without recording."""
    from core.phonetics import LETTER_TO_CONS

    special = {
        "ث": ("consonant", "s a", "high"),   # heard س
        "ض": ("consonant", "d a", "medium"),  # heard د
        "ص": ("vowel", "S i", "medium"),     # right consonant, wrong vowel
        "خ": ("omission", "", "low"),        # silence
        "ق": ("dialect", "g a", "low"),      # Gulf realisation of qaf: sent to the teacher, never decided by the system
        "ع": ("ok", "E a", "low"),           # read correctly, low confidence
    }
    out = []
    for letter in LETTERS:
        kind, obs, band = special.get(letter, ("ok", f"{LETTER_TO_CONS[letter]} a", "high"))
        out.append(_demo_event(letter, kind, obs, band))
    return out


def demo_result(student_id: str, session_id: str) -> dict:
    res = new_probe(student_id, session_id)
    res.update(stage="recorded", demo=True, items=score_events(demo_events()))
    res["summary"] = summarize(res["items"])
    return res
