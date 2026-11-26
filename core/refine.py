"""Recording-level refinement of word events (reading task only).

Word-by-word rules flag too much on fluent or naturally slow clear readers. Recording-level rules remove false alarms:

1. Speaker pattern: the same consonant substitution (e.g. r -> l) in >= 3 different words, covering most
   occurrences of that phoneme, is a stable trait of this speaker or of the phoneme model on this voice,
   not a decoding error.
2. Adaptive relative pause: a pause counts as hesitation only when it is a true outlier relative to
   this reader's own pace (`max(0.85, 2.2 * median_gap)`), with NO hard low cap that would penalize
   slow clear readers (~10-25 WCPM — slowness belongs in WCPM, not as 8 word errors).
3. Phoneme-clean slow/short word guard: when `phonetics` confirms no non-dialect phoneme error ops
   and the word has clear speech energy (not omitted), suppress MMS low-score / stretched-duration false alarms.

Pure functions over event dicts, so they run on stored results too.
"""

from __future__ import annotations

import statistics
from collections import defaultdict
from typing import Any, Dict, List, Optional, Tuple

PATTERN_MIN_WORDS = 3
PATTERN_MIN_SHARE = 0.8
MIN_PAUSE_THRESHOLD = 0.85
PAUSE_MEDIAN_MULT = 2.2
OMIT_SCORE_FLOOR = -1.50
# Accuracy thresholds, calibrated on held-out Arabic child speech (notebooks/RESULTS.md & docs/evaluation_speech.md):
#  - base phoneme model: recall 45%, false alarms 24% on all 84 ASMDD children (old MMS-score rule: 99% / 93%).
#  - v2 child-adapted model (NABRAH_PH_MODEL=anasashqar/nabrah-ph-kids-v2-xlsr, 2-stage XLS-R IqraEval):
#    * 17 held-out ASMDD children: gop_mean AUC 0.698 (thr@fa20=-0.826), gop_min AUC 0.722 (thr@fa20=-5.564), ctc_gap AUC 0.726 (51.7% rec@fa20).
#    * 378 unseen Arabic child clips (abdelmonemhatem test): words gop_mean AUC 0.810 (71.7%), gop_min AUC 0.813 (74.8%), zcombo AUC 0.818.
#    * Adult deliberate errors: catches s->S ("المدرصة") and t->b ("كباب") even in noisy fast speech, 0 FA on clean reading_03.
import os as _os

KIDS_MODEL = bool(_os.environ.get("NABRAH_PH_MODEL"))
GOP_MEAN_BAD = -0.85 if KIDS_MODEL else -3.2
GOP_MIN_STRONG = -5.5 if KIDS_MODEL else -8.0
PUNCT = "،,.؟?!؛;:"


def _tokens(v: Any) -> List[str]:
    if isinstance(v, str):
        return v.split()
    return list(v or [])


def _pair_ops(ph: Dict[str, Any]) -> List[Tuple[str, str]]:
    return [(o["exp"], o["obs"]) for o in ph.get("ops", []) if o.get("op") == "sub" and o.get("kind") in ("consonant", "dialect")]


def _has_phoneme_error(ph: Dict[str, Any]) -> bool:
    """True when phoneme analysis found at least one non-dialect edit op (sub/del/ins/swap/vowel)."""
    if not ph:
        return False
    ops = ph.get("ops") or []
    return any(o.get("kind") != "dialect" for o in ops)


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


def word_is_bad(ph: Dict[str, Any], gop_mean_bad: Optional[float] = None) -> Optional[bool]:
    """Accuracy verdict from phoneme evidence: whole word poor (gop_mean) OR one consonant confidently
    replaced/dropped. None when the word has no phoneme score. `gop_mean_bad` overrides the default
    threshold (teacher-driven recalibration in core.evaluation)."""
    gm = ph.get("gop_mean")
    if gm is None:
        return None
    t = GOP_MEAN_BAD if gop_mean_bad is None else gop_mean_bad
    gmin = ph.get("gop_body_min")
    if gmin is None:
        gl = [g for g in ph.get("gop") or [] if g is not None]
        gmin = min(gl) if gl else None
    strong = ph.get("band") == "high" and any(
        (o.get("kind") in ("consonant", "mixed") or o.get("op") in ("swap", "del")) and not o.get("lenient")
        for o in ph.get("ops", []) or []
    )
    return bool(gm < t or (strong and gmin is not None and gmin < GOP_MIN_STRONG))


def refine_events(events: List[Dict[str, Any]], base_gap: float = 0.30) -> Dict[str, Any]:
    """Mutates `events` in place (status/flags) and returns {"speaker_patterns", "gap_threshold"}."""
    patterns = speaker_patterns(events)
    pat = {(p["exp"], p["obs"]) for p in patterns}

    gaps = [max(0.0, float(e.get("pre_gap", 0.0))) for e in events[1:]]
    med = statistics.median(gaps) if gaps else 0.0
    # Relative outlier pause threshold (no low cap): slow steady readers are measured by WCPM, not error floods.
    gap_thr = max(base_gap, MIN_PAUSE_THRESHOLD, PAUSE_MEDIAN_MULT * med)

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
                if not rest and e["status"] == "mismatch_or_disfluent" and e.get("score", 0) > OMIT_SCORE_FLOOR:
                    e["status"] = "ok"

        # Suppress MMS low-score or stretched-duration false alarms when phonemes are confirmed clean and speech is present
        ph_clean = bool(ph) and not _has_phoneme_error(ph) and ph.get("kind", "ok") in ("ok", "dialect", "")
        has_vad = e.get("has_vad_speech", True)
        if (
            e["status"] in ("mismatch_or_disfluent", "hesitation_or_repeat")
            and any(f in flags for f in ("low_alignment_score", "prolonged_or_stuttered"))
            and ph_clean
            and has_vad
            and float(e.get("score", 0.0)) > OMIT_SCORE_FLOOR
        ):
            e["status"] = "ok"
            flags.append("short_word_ok" if len(e.get("word", "").strip(PUNCT)) <= 2 else "phoneme_clean_ok")

        # Accuracy axis: a word is an error when the whole word is poor (gop_mean) OR one consonant is
        # confidently replaced/dropped (strong op + very low per-phoneme GOP: one bad letter is diluted in
        # the mean, e.g. adult "كتاب"->"كباب" has gop_mean +1.6 but gop_min -10.4). Replaces the MMS score
        # + any-op rule that flagged 93% of children's correct words (ASMDD full pipeline).
        gm = ph.get("gop_mean")
        if gm is not None and GOP_MEAN_BAD is not None:  # None = rule off (A/B comparison)
            bad = word_is_bad(ph)
            acc_flag = any(f in ("omitted", "low_alignment_score") or f.startswith("phoneme_") for f in flags)
            if e["status"] in ("omitted", "mismatch_or_disfluent") and acc_flag and not bad:
                e["status"] = "ok"
                flags.append("gop_ok")
            elif e["status"] == "ok" and bad:
                e["status"] = "mismatch_or_disfluent"
                flags.append("phoneme_low_gop")

        if e["status"] == "hesitation_or_repeat" and any(f in flags for f in ("pre_gap_speech", "pre_gap_silence")):
            prev = events[i - 1]["word"] if i > 0 else ""
            after_punct = bool(prev) and prev[-1] in PUNCT and e.get("pre_gap", 0) < max(1.0, gap_thr)
            if e.get("pre_gap", 0) <= gap_thr or after_punct:
                e["status"] = "ok"
                flags.append("normal_pause")

        strong_rest = [o for o in ph.get("ops", []) or [] if o.get("kind") != "dialect"]
        if e["status"] == "ok" and "normal_pause" in flags and strong_rest and ph.get("band") == "high":
            e["status"] = "mismatch_or_disfluent"  # a cleared pause must not hide strong phoneme evidence
            flags.append("phoneme_residual")
    return {"speaker_patterns": patterns, "gap_threshold": round(gap_thr, 3)}
