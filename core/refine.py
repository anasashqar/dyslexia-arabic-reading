"""Recording-level refinement of word events (reading task only).

Word-by-word rules flag too much on a fluent reader. Three recording-level rules remove false alarms:

1. Speaker pattern: the same consonant substitution (e.g. r -> l) in >= 3 different words, covering most
   occurrences of that phoneme, is a stable trait of this speaker or of the phoneme model on this voice,
   not a decoding error (decoding errors are word-specific). Those ops are set aside and reported once.
2. Adaptive pause: a pause counts as hesitation only beyond max(base, 2 x this reader's median pause)
   (capped), and never right after punctuation.
3. Short words: a 1-2 letter word with only a low alignment score while the phoneme check is clean
   (band "high", no ops) is accepted: MMS scores short function words poorly.

Pure functions over event dicts, so they run on stored results too. Uncalibrated (adult recordings only).
"""

from __future__ import annotations

import statistics
from collections import defaultdict
from typing import Any, Dict, List, Tuple

PATTERN_MIN_WORDS = 3
PATTERN_MIN_SHARE = 0.8
GAP_CAP = 0.60
PUNCT = "،,.؟?!؛;:"


def _tokens(v: Any) -> List[str]:
    if isinstance(v, str):
        return v.split()
    return list(v or [])


def _pair_ops(ph: Dict[str, Any]) -> List[Tuple[str, str]]:
    return [(o["exp"], o["obs"]) for o in ph.get("ops", []) if o.get("op") == "sub" and o.get("kind") in ("consonant", "dialect")]


def speaker_patterns(events: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    words_with: Dict[Tuple[str, str], set] = defaultdict(set)
    has_phone: Dict[str, set] = defaultdict(set)
    for e in events:
        ph = e.get("ph") or {}
        for t in set(_tokens(ph.get("expected"))):
            has_phone[t].add(e["index"])
        for pair in _pair_ops(ph):
            words_with[pair].add(e["index"])
    out = []
    for (exp, obs), idx in words_with.items():
        total = len(has_phone.get(exp, ())) or 1
        if len(idx) >= PATTERN_MIN_WORDS and len(idx) / total >= PATTERN_MIN_SHARE:
            out.append({"exp": exp, "obs": obs, "words": len(idx), "of": total})
    return out


def refine_events(events: List[Dict[str, Any]], base_gap: float = 0.30) -> Dict[str, Any]:
    """Mutates `events` in place (status/flags) and returns {"speaker_patterns", "gap_threshold"}."""
    patterns = speaker_patterns(events)
    pat = {(p["exp"], p["obs"]) for p in patterns}

    gaps = [e.get("pre_gap", 0.0) for e in events[1:]]
    med = statistics.median(gaps) if gaps else 0.0
    gap_thr = min(max(base_gap, 2.0 * med), GAP_CAP)

    for i, e in enumerate(events):
        ph = e.get("ph") or {}
        flags = e.setdefault("flags", [])
        ops = ph.get("ops", []) or []
        if pat and ops:
            rest = [o for o in ops if not (o.get("op") == "sub" and (o.get("exp"), o.get("obs")) in pat)]
            if len(rest) < len(ops):
                ph["pattern_ops"] = [o for o in ops if o not in rest]
                ph["ops"] = rest
                flags.append("speaker_pattern")
                if not rest and e["status"] == "mismatch_or_disfluent" and e.get("score", 0) > -1.5:
                    e["status"] = "ok"
        if (e["status"] == "mismatch_or_disfluent" and flags[:1] == ["low_alignment_score"] and ph
                and not ph.get("ops") and ph.get("band") == "high" and len(e.get("word", "").strip(PUNCT)) <= 2):
            e["status"] = "ok"
            flags.append("short_word_ok")
        if e["status"] == "hesitation_or_repeat" and any(f in flags for f in ("pre_gap_speech", "pre_gap_silence")):
            prev = events[i - 1]["word"] if i > 0 else ""
            after_punct = bool(prev) and prev[-1] in PUNCT and e.get("pre_gap", 0) < 1.0
            if e.get("pre_gap", 0) <= gap_thr or after_punct:
                e["status"] = "ok"
                flags.append("normal_pause")
        strong_rest = [o for o in ph.get("ops", []) or [] if o.get("kind") != "dialect"]
        if e["status"] == "ok" and "normal_pause" in flags and strong_rest and ph.get("band") == "high":
            e["status"] = "mismatch_or_disfluent"  # a cleared pause must not hide strong phoneme evidence
            flags.append("phoneme_residual")
    return {"speaker_patterns": patterns, "gap_threshold": round(gap_thr, 3)}
