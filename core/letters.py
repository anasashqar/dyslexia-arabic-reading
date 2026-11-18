"""Letter-sound probe («الحروف»): 20 letters with fatha, read row by row; scored per letter by the phoneme engine.

The vowel IS the target here, so the analysis runs in strict mode (core.phonetics `strict_final_vowel`).
Everything in this module is pure (no models, no I/O) so it is testable offline with synthetic posteriors.

STATUS: uncalibrated engineering heuristics, never validated on children, not reviewed by a specialist.
Results describe what the system heard; the teacher decides. No diagnostic meaning.
"""

from __future__ import annotations

from typing import Callable, Dict, List, Optional, Sequence, Tuple

from core.skills import ERROR_CODES, code_for_phoneme_kind

PROBE_KIND = "probe_letters"
SELFTEST_KIND = "selftest_letters"  # the teacher's own accuracy self-test: never child data, never in the evaluation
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


# ---------------------------------------------------------------- coverage («لم يُقرأ»)
# All constants are UNCALIBRATED engineering guesses (no child recordings yet): tune on real data.
PAD_BEFORE, PAD_AFTER = 0.05, 0.08  # play window = raw span padded (see score_one)
MIN_SPAN = 0.12  # a letter aligned into less than this is not a measurable reading
MAX_NEIGHBOUR_OVERLAP = 0.5  # share of its own span an item may overlap a neighbour before it counts as squeezed
SPEECH_OVERLAP_MIN = 0.05  # seconds of real speech under the span (or half the span if shorter)
SEC_PER_LETTER = 0.25  # one speech segment of D seconds can carry at most round(D / 0.25) letters (min 1)
MIN_START_GAP = 0.25  # no-VAD fallback: letters starting closer than this to a neighbour are squeezed
CONF_MIN_SPAN = 0.15  # a span shorter than this, or overlapping/crowded, cannot be "high" confidence
CONF_OVERLAP = 0.03
MAX_UNREAD = 4  # more unread letters than this = incomplete attempt
MIN_CAPACITY_FRAC = 0.6  # speech capacity below this share of the letters = incomplete attempt
MAX_RETRIES = 2  # the child gets this many extra tries when the attempt is incomplete
COVERAGE_VERSION = 1
LETTER_VAD = {"min_speech_duration_ms": 100, "min_silence_duration_ms": 80}  # Silero args for letters (default 250 ms drops single letters)

Span = Optional[Tuple[float, float]]


def _overlap(a: Tuple[float, float], b: Tuple[float, float]) -> float:
    return max(0.0, min(a[1], b[1]) - max(a[0], b[0]))


def assess_coverage(spans: Sequence[Span], vad: Optional[Sequence[Tuple[float, float]]] = None) -> dict:
    """Which letters were really read? Pure: item spans (seconds, None = not aligned) + speech segments from the VAD.

    A letter counts as read only if its span is measurable (>= MIN_SPAN), not mostly on top of a neighbour, overlaps
    real speech, and its speech segment still has room for it (a segment of D s carries ~D/0.25 letters; extra letters
    squeezed onto the same sound keep only the earliest, since the child reads in order).
    Without VAD (`vad is None`): letters starting < MIN_START_GAP from a neighbour are treated as squeezed.
    Returns {read: [bool], squeezed: [bool], reason: [str], unread, incomplete, vad_segments, speech_sec, capacity}.
    """
    n = len(spans)
    read = [True] * n
    reason = [""] * n
    squeezed = [False] * n
    segs = [(float(a), float(b)) for a, b in vad] if vad is not None else None

    for i, sp in enumerate(spans):
        if sp is None:
            continue  # not aligned at all: left to the legacy verdict (unmeasured), never called unread
        d = sp[1] - sp[0]
        if d < MIN_SPAN - 1e-9:
            read[i], reason[i] = False, "short"
            continue
        near = [spans[j] for j in (i - 1, i + 1) if 0 <= j < n and spans[j] is not None]
        ov = max((_overlap(sp, o) for o in near), default=0.0)
        gap = min((abs(sp[0] - o[0]) for o in near), default=9.0)
        if ov > MAX_NEIGHBOUR_OVERLAP * d:
            read[i], reason[i] = False, "overlap"
        elif segs is None and gap < MIN_START_GAP:
            read[i], reason[i] = False, "crowded"
        elif d < CONF_MIN_SPAN or ov > CONF_OVERLAP or gap < MIN_START_GAP:
            squeezed[i] = True

    capacity = 0
    if segs is not None:
        caps = [max(1, int(round((b - a) / SEC_PER_LETTER))) for a, b in segs]
        capacity = sum(caps)
        claim: Dict[int, List[int]] = {}
        for i, sp in enumerate(spans):
            if sp is None or not read[i]:
                continue
            best, best_ov = -1, 0.0
            for k, seg in enumerate(segs):
                o = _overlap(sp, seg)
                if o > best_ov:
                    best, best_ov = k, o
            if best < 0 or best_ov < min(SPEECH_OVERLAP_MIN, 0.5 * (sp[1] - sp[0])):
                read[i], reason[i] = False, "no_speech"
            else:
                claim.setdefault(best, []).append(i)
        for k, idx in claim.items():
            for i in sorted(idx)[caps[k]:]:
                read[i], reason[i] = False, "squeezed"

    unread = sum(1 for i in range(n) if not read[i])
    incomplete = unread > MAX_UNREAD or (segs is not None and capacity < MIN_CAPACITY_FRAC * n)
    return {"read": read, "squeezed": squeezed, "reason": reason, "unread": unread, "incomplete": incomplete,
            "vad_segments": len(segs) if segs is not None else None,
            "speech_sec": round(sum(b - a for a, b in segs), 3) if segs is not None else None,
            "capacity": capacity if segs is not None else None}


def raw_span(item: dict) -> Span:
    """The aligned span of one letter: stored raw span, else the play window minus its padding."""
    if item.get("span_start") is not None and item.get("span_end") is not None:
        return float(item["span_start"]), float(item["span_end"])
    ps, pe = item.get("play_start"), item.get("play_end")
    if ps is None or pe is None or float(pe) <= 0.0:
        return None
    return max(0.0, float(ps) + PAD_BEFORE), max(0.0, float(pe) - PAD_AFTER)


def is_unread(item: dict) -> bool:
    return item.get("status") == "unread"


def apply_coverage(items: List[dict], vad: Optional[Sequence[Tuple[float, float]]] = None) -> dict:
    """Mark unread letters in place (not an error, no code, no confidence) and cap confidence of squeezed ones.

    A letter the teacher already judged keeps its verdict (the teacher heard it). The system's earlier verdict of an
    unread letter is kept under `prior` (nothing is deleted). Returns the coverage record stored on the result.
    """
    spans = [raw_span(it) for it in items]
    cov = assess_coverage(spans, vad)
    for i, it in enumerate(items):
        decided = bool(it.get("teacher") and it["teacher"].get("error") is not None)
        sp = spans[i]
        if sp is not None:
            it["span_start"], it["span_end"] = round(sp[0], 3), round(sp[1], 3)
        if not cov["read"][i] and not decided:
            if it.get("status") != "unread":
                it["prior"] = {k: it.get(k) for k in ("ok", "code", "band", "heard", "kind")}
            it.update(status="unread", ok=None, code=None, band=None, heard="", kind="", reason=cov["reason"][i])
        else:
            it["status"] = "read"
            it.pop("reason", None)
            if cov["squeezed"][i]:
                it["squeezed"] = True
                if it.get("band") == "high":
                    it["band"] = "medium"
    return {"v": COVERAGE_VERSION, "unread": cov["unread"], "incomplete": cov["incomplete"], "vad_segments": cov["vad_segments"],
            "speech_sec": cov["speech_sec"], "capacity": cov["capacity"], "vad": vad is not None}


def energy_vad(samples, sr: int = 16000) -> List[Tuple[float, float]]:
    """Model-free speech segments (20 ms RMS above a noise-relative threshold): used only to re-judge old stored recordings."""
    import numpy as np

    x = np.asarray(samples, dtype="float64")
    fr = int(0.02 * sr)
    n = len(x) // fr
    if n == 0:
        return []
    rms = np.sqrt((x[: n * fr].reshape(n, fr) ** 2).mean(axis=1))
    peak = float(np.percentile(rms, 98))
    if peak < 1e-4:
        return []
    thr = max(float(np.percentile(rms, 10)) * 3.0, peak * 0.12, 1e-4)
    act = rms > thr
    runs: List[List[int]] = []
    i = 0
    while i < n:
        if act[i]:
            j = i
            while j + 1 < n and act[j + 1]:
                j += 1
            runs.append([i, j])
            i = j + 1
        else:
            i += 1
    merged: List[List[int]] = []
    for r in runs:
        if merged and r[0] - merged[-1][1] <= 4:  # gaps up to ~80 ms are one stretch of speech
            merged[-1][1] = r[1]
        else:
            merged.append(r)
    return [(a * 0.02, (b + 1) * 0.02) for a, b in merged if b - a + 1 >= 3]


def vad_from_wav(path) -> Optional[List[Tuple[float, float]]]:
    try:
        import soundfile as sf

        data, sr = sf.read(str(path), dtype="float32")
        if getattr(data, "ndim", 1) > 1:
            data = data.mean(axis=1)
        return energy_vad(data, sr)
    except Exception:
        return None


def upgrade(res: dict, vad_loader: Optional[Callable[[], Optional[Sequence[Tuple[float, float]]]]] = None) -> dict:
    """Recompute-on-read for a stored letters result made before coverage existed (never writes, never deletes).

    Uses `vad_loader()` (e.g. an energy VAD over the stored audio) when given, else the squeeze rule alone.
    """
    if res.get("stage") != "recorded" or res.get("demo") or not res.get("items") or (res.get("coverage") or {}).get("v"):
        return res
    out = dict(res)
    out["items"] = [dict(it) for it in res["items"]]
    vad = None
    if vad_loader is not None:
        try:
            vad = vad_loader()
        except Exception:
            vad = None
    cov = apply_coverage(out["items"], vad)
    out["coverage"] = cov
    out["incomplete"] = cov["incomplete"]
    out["recomputed"] = True
    out["summary"] = summarize(out["items"], cov["incomplete"])
    return out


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
    item["span_start"], item["span_end"] = round(float(start), 3), round(float(end), 3)
    item["play_start"] = round(max(0.0, float(start) - PAD_BEFORE), 3)
    item["play_end"] = round(float(end) + PAD_AFTER, 3)
    ph = ev.get("ph")
    if not ph:
        return item  # phoneme analysis unavailable for this letter: not measured, never guessed
    kind = ph.get("kind", "unclear")
    code = code_for_phoneme_kind(kind)
    item.update(ok=code is None, code=code, kind=kind, band=ph.get("band", "low"),
                heard=tokens_to_arabic(str(ph.get("observed", "")).split()),
                expected=tokens_to_arabic(str(ph.get("expected", "")).split()))
    return item


def score_events(events: List[dict], vad: Optional[Sequence[Tuple[float, float]]] = None, assess: bool = True) -> List[dict]:
    """Per-letter verdicts; with `assess` also marks unread letters from the spans (+ VAD segments when the engine gave them)."""
    items = [score_one(i, events[i] if i < len(events) else None) for i in range(len(LETTERS))]
    if assess:
        apply_coverage(items, vad)
    return items


def score_attempt(events: List[dict], vad: Optional[Sequence[Tuple[float, float]]] = None) -> Tuple[List[dict], dict]:
    """Items + the coverage record of one recording (what the server stores)."""
    items = score_events(events, assess=False)
    return items, apply_coverage(items, vad)


def final_error(item: dict) -> bool:
    """Teacher's decision wins; an unread letter is not an error; otherwise the system's (an unmeasured letter counts as not correct)."""
    t = item.get("teacher")
    if t and t.get("error") is not None:
        return bool(t["error"])
    if is_unread(item):
        return False
    return item.get("ok") is not True


def final_code(item: dict) -> Optional[str]:
    if not final_error(item):
        return None
    t = item.get("teacher")
    return (t or {}).get("code") or item.get("code") or "unclear"


def summarize(items: List[dict], incomplete: bool = False) -> dict:
    """correct/read of 20, the confusable sets with errors, and how many system-flagged letters still wait for the teacher.

    Unread letters are neither correct nor wrong and never wait for the teacher."""
    if not items:
        return {"total": len(LETTERS), "read": 0, "unread": 0, "correct": None, "error_sets": [], "pending": 0, "reviewed": False,
                "incomplete": False}
    seen = [it for it in items if not is_unread(it) or (it.get("teacher") and it["teacher"].get("error") is not None)]
    errs = [it for it in seen if final_error(it)]
    pending = [it for it in seen if it.get("ok") is not True and not (it.get("teacher") and it["teacher"].get("error") is not None)]
    sets = []
    for s in CONFUSABLE_SETS:
        if any(it["set_id"] == s["id"] for it in errs):
            sets.append({"id": s["id"], "label": s["label"]})
    return {"total": len(items), "read": len(seen), "unread": len(items) - len(seen), "correct": len(seen) - len(errs),
            "error_sets": sets, "pending": len(pending), "reviewed": not pending, "incomplete": bool(incomplete)}


def apply_review(result: dict, decisions: List[dict]) -> List[dict]:
    """Apply teacher decisions ({index, error?, code?}) to a recorded probe; returns the items that got a verdict (labels)."""
    items = result.get("items") or []
    labelled: List[dict] = []
    for d in decisions:
        i = d.get("index")
        if not isinstance(i, int) or not 0 <= i < len(items):
            continue
        it = items[i]
        if is_unread(it):
            continue  # nothing was heard: nothing to judge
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
    result["summary"] = summarize(items, bool(result.get("incomplete")))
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
    res.update(stage="recorded", demo=True, items=score_events(demo_events(), assess=False))
    res["summary"] = summarize(res["items"])
    return res


# ---------------------------------------------------------------- accuracy self-test («الدقة»)
def selftest_compare(items: List[dict], planned: Sequence[int]) -> dict:
    """The teacher misreads `planned` letters on purpose; compare with what the system flagged.

    A letter is flagged when the system's own verdict is "not correct" (unread letters are never flagged).
    caught = planned and flagged | missed = planned, not flagged | false alarm = flagged, not planned.
    """
    plan = sorted({int(i) for i in planned if isinstance(i, int) and 0 <= i < len(LETTERS)})
    rows: List[dict] = []
    caught = missed = false_alarms = 0
    for it in items:
        i = it["index"]
        is_planned = i in plan
        unread = is_unread(it)
        flagged = (not unread) and it.get("ok") is not True
        if is_planned and flagged:
            outcome, caught = "caught", caught + 1
        elif is_planned:
            outcome, missed = "missed", missed + 1
        elif flagged:
            outcome, false_alarms = "false_alarm", false_alarms + 1
        else:
            outcome = "ok"
        rows.append({"index": i, "letter": it["letter"], "vocalized": it["vocalized"], "planned": is_planned, "flagged": flagged,
                     "unread": unread, "heard": it.get("heard", ""), "outcome": outcome})
    flagged_n = caught + false_alarms
    return {
        "planned_n": len(plan), "caught": caught, "missed": missed, "false_alarms": false_alarms, "flagged": flagged_n,
        "recall": round(caught / len(plan), 3) if plan else None,
        "precision": round(caught / flagged_n, 3) if flagged_n else None,
        "rows": rows,
    }


def selftest_totals(tests: Sequence[dict]) -> dict:
    """Totals over complete self-tests (each carries `comparison`); incomplete ones are listed but not counted."""
    use = [t for t in tests if not t.get("incomplete")]
    planned = sum(t["comparison"]["planned_n"] for t in use)
    caught = sum(t["comparison"]["caught"] for t in use)
    flagged = sum(t["comparison"]["flagged"] for t in use)
    return {
        "tests": len(use), "planned_n": planned, "caught": caught, "missed": planned - caught,
        "flagged": flagged, "false_alarms": flagged - caught,
        "recall": round(caught / planned, 3) if planned else None,
        "precision": round(caught / flagged, 3) if flagged else None,
        "small": planned < 20,  # fewer than 20 deliberate errors: a rough picture, not a measurement
    }


def _heard_for(letter: str) -> str:
    """Another letter of the same confusable set (what a flagged letter was 'heard' as in a synthetic result)."""
    from core.phonetics import LETTER_TO_CONS

    other = next(c for s in CONFUSABLE_SETS if letter in s["letters"] for c in s["letters"] if c != letter)
    return f"{LETTER_TO_CONS[other]} a"


def demo_history_result(student_id: str, session_id: str, wrong: Sequence[str]) -> dict:
    """Synthetic (adult / demo) letters result in which `wrong` letters were misread and the teacher confirmed them all."""
    from core.phonetics import LETTER_TO_CONS

    events = [_demo_event(c, "consonant", _heard_for(c), "high") if c in wrong else _demo_event(c, "ok", f"{LETTER_TO_CONS[c]} a", "high")
              for c in LETTERS]
    res = new_probe(student_id, session_id)
    res.update(stage="recorded", demo=True, items=score_events(events, assess=False))
    apply_review(res, [{"index": it["index"], "error": True} for it in res["items"] if it.get("ok") is not True])
    return res


def demo_selftest_result(session_id: str, planned: Sequence[str], caught: Sequence[str], false_alarms: Sequence[str]) -> dict:
    """Synthetic self-test: `caught` (subset of `planned`) and `false_alarms` are the letters the system flagged."""
    from core.phonetics import LETTER_TO_CONS

    flagged = set(caught) | set(false_alarms)
    events = [_demo_event(c, "consonant", _heard_for(c), "high") if c in flagged else _demo_event(c, "ok", f"{LETTER_TO_CONS[c]} a", "high")
              for c in LETTERS]
    items = score_events(events, assess=False)
    idx = [LETTERS.index(c) for c in planned]
    return {"selftest": True, "demo": True, "stage": "recorded", "student_id": "_selftest", "session_id": session_id, "planned": idx,
            "items": items, "incomplete": False, "audio_url": "", "comparison": selftest_compare(items, idx)}
