"""Evaluation of the error detector against teacher decisions (pure functions, no I/O).

Honesty rules baked in:
- Teacher confirm/reject on SUGGESTED words only measures precision.
- Recall and false-alarm rate need sessions the teacher marked "reviewed every word"; only there are unflagged,
  unmarked words counted as correct. Words the teacher adds as "missed" are the false negatives.
- A cell with fewer than MIN_N decisions returns None ("not enough data"), never a percentage.
- Adult/demo sessions are evaluated separately and never mixed into child numbers.
- Leave-One-Child-Out: the threshold is tuned on the other children and measured on the held-out child.
"""

from __future__ import annotations

import math
from typing import Dict, List, Optional

MIN_N = 20
MIN_CHILDREN = 3
# The tunable threshold is the word-quality cut-off (gop_mean, core.refine.GOP_MEAN_BAD): teacher decisions
# recalibrate the same rule the analyzer applies. Words without a phoneme score fall back to the MMS score.
GRID = [round(-4.0 + 0.1 * i, 1) for i in range(51)]  # -4.0 .. +1.0
MMS_FALLBACK = -0.45


def word_flagged(ev: dict, t: float) -> bool:
    from core.refine import word_is_bad

    bad = word_is_bad(ev.get("ph") or {}, gop_mean_bad=t)
    return float(ev.get("score", 0.0)) < MMS_FALLBACK if bad is None else bad


def default_threshold() -> float:
    from core.refine import GOP_MEAN_BAD

    return GOP_MEAN_BAD


def wilson(k: int, n: int, z: float = 1.96) -> Optional[List[float]]:
    if n <= 0:
        return None
    p = k / n
    d = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / d
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return [round(max(0.0, centre - half), 3), round(min(1.0, centre + half), 3)]


def _cell(k: int, n: int) -> dict:
    if n < MIN_N:
        return {"value": None, "n": n, "ci": None}
    return {"value": round(k / n, 3), "n": n, "ci": wilson(k, n)}


def _truth(session: dict) -> set:
    pos = {d["event_index"] for d in session["diagnostics"] if d.get("confirmed") is True}
    return pos | set(session.get("missed", []))


def precision_by_type(sessions: List[dict]) -> Dict[str, dict]:
    """Precision of suggestions per error type, from teacher confirm/reject decisions."""
    acc: Dict[str, List[int]] = {}
    for s in sessions:
        for d in s["diagnostics"]:
            if d.get("confirmed") is None:
                continue
            k = acc.setdefault(d.get("error_type", "?"), [0, 0])
            k[1] += 1
            k[0] += 1 if d["confirmed"] else 0
    out = {t: _cell(k, n) for t, (k, n) in acc.items()}
    k_all = sum(v[0] for v in acc.values())
    n_all = sum(v[1] for v in acc.values())
    out["all"] = _cell(k_all, n_all)
    return out


def complete_metrics(sessions: List[dict]) -> dict:
    """Recall and false-alarm rate, only over sessions where the teacher reviewed every word."""
    done = [s for s in sessions if s.get("review_complete")]
    tp = fp = fn = tn = 0
    for s in done:
        flagged = {d["event_index"] for d in s["diagnostics"] if d.get("confirmed") is not None}
        truth = _truth(s)
        n_events = len(s["events"])
        s_tp = len(flagged & truth)
        s_fp = len(flagged - truth)
        s_fn = len(truth - flagged)
        tp += s_tp
        fp += s_fp
        fn += s_fn
        tn += max(n_events - s_tp - s_fp - s_fn, 0)
    return {
        "sessions": len(done),
        "recall": _cell(tp, tp + fn),
        "false_alarm": _cell(fp, fp + tn),
        "positives": tp + fn,
    }


def _rule_counts(sessions: List[dict], t: float) -> Dict[str, int]:
    """Counts of the word-accuracy rule at word-quality threshold `t` against teacher truth."""
    tp = fp = fn = tn = 0
    for s in sessions:
        truth = _truth(s)
        for i, ev in enumerate(s["events"]):
            flag = word_flagged(ev, t)
            pos = i in truth
            if flag and pos:
                tp += 1
            elif flag:
                fp += 1
            elif pos:
                fn += 1
            else:
                tn += 1
    return {"tp": tp, "fp": fp, "fn": fn, "tn": tn}


def _f1(c: Dict[str, int]) -> float:
    d = 2 * c["tp"] + c["fp"] + c["fn"]
    return (2 * c["tp"] / d) if d else 0.0


def what_if(sessions: List[dict], t: float) -> dict:
    """Metrics of the `score < t` rule on the reviewed-every-word child sessions."""
    done = [s for s in sessions if s.get("review_complete")]
    c = _rule_counts(done, t)
    return {
        "threshold": t,
        "sessions": len(done),
        "precision": _cell(c["tp"], c["tp"] + c["fp"]),
        "recall": _cell(c["tp"], c["tp"] + c["fn"]),
        "false_alarm": _cell(c["fp"], c["fp"] + c["tn"]),
        "f1": round(_f1(c), 3) if c["tp"] + c["fn"] >= MIN_N else None,
    }


def best_threshold(sessions: List[dict]) -> Optional[float]:
    done = [s for s in sessions if s.get("review_complete")]
    if not done:
        return None
    best, best_f1 = None, -1.0
    for t in GRID:
        f1 = _f1(_rule_counts(done, t))
        if f1 > best_f1:
            best, best_f1 = t, f1
    return best


def loco(sessions: List[dict]) -> dict:
    """Leave-One-Child-Out for the score-threshold rule. Needs enough children and positives."""
    done = [s for s in sessions if s.get("review_complete")]
    kids = sorted({s["student"] for s in done})
    positives = sum(len(_truth(s)) for s in done)
    if len(kids) < MIN_CHILDREN or positives < MIN_N:
        return {"enough": False, "children": len(kids), "positives": positives, "folds": []}
    folds = []
    for k in kids:
        train = [s for s in done if s["student"] != k]
        test = [s for s in done if s["student"] == k]
        t = best_threshold(train)
        c = _rule_counts(test, t)
        folds.append({
            "child": k,
            "threshold": t,
            "precision": round(c["tp"] / (c["tp"] + c["fp"]), 3) if c["tp"] + c["fp"] else None,
            "recall": round(c["tp"] / (c["tp"] + c["fn"]), 3) if c["tp"] + c["fn"] else None,
            "false_alarm": round(c["fp"] / (c["fp"] + c["tn"]), 3) if c["fp"] + c["tn"] else None,
            "positives": c["tp"] + c["fn"],
        })

    def mean(key: str) -> Optional[float]:
        vals = [f[key] for f in folds if f[key] is not None]
        return round(sum(vals) / len(vals), 3) if vals else None

    return {"enough": True, "children": len(kids), "positives": positives, "folds": folds,
            "mean": {"precision": mean("precision"), "recall": mean("recall"), "false_alarm": mean("false_alarm")}}


def evaluate(sessions: List[dict]) -> dict:
    return {
        "sessions": len(sessions),
        "decided": sum(1 for s in sessions for d in s["diagnostics"] if d.get("confirmed") is not None),
        "precision": precision_by_type(sessions),
        "complete": complete_metrics(sessions),
        "loco": loco(sessions),
        "min_n": MIN_N,
    }
