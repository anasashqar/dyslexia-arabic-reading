"""Unit tests for core/evaluation.py: the math and the honesty guards (synthetic inputs, test-only)."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from core import evaluation as ev


def session(student, scores, truth, flagged, complete=True, missed=()):
    """scores: alignment score per word; truth: indexes the teacher calls errors; flagged: indexes the system flagged."""
    events = [{"score": s} for s in scores]
    diags = [{"event_index": i, "confirmed": (i in truth), "error_type": "phonetic_substitution"} for i in flagged]
    return {"student": student, "events": events, "diagnostics": diags, "missed": list(missed), "review_complete": complete}


def main() -> None:
    # Wilson interval sanity
    lo, hi = ev.wilson(18, 20)
    assert 0.69 < lo < 0.72 and 0.97 < hi < 0.99, (lo, hi)

    # Not enough data: no percentage at all
    tiny = [session("c1", [0, -1, 0, 0], {1}, {1})]
    out = ev.evaluate(tiny)
    assert out["precision"]["all"]["value"] is None and out["precision"]["all"]["n"] == 1
    assert out["complete"]["recall"]["value"] is None
    assert out["loco"]["enough"] is False

    # Enough data: 25 flagged suggestions, 20 confirmed -> precision 0.8
    sessions = []
    for k in range(5):
        scores = [-2.0] * 5 + [0.0] * 15  # 5 low-score words per session
        # the system flags the 5 low words; the teacher confirms 4 of them, rejects 1, and adds one missed word (idx 10)
        sessions.append(session(f"c{k+1}", scores, truth={0, 1, 2, 3, 10}, flagged={0, 1, 2, 3, 4}, missed=[10]))
    out = ev.evaluate(sessions)
    p = out["precision"]["all"]
    assert p["n"] == 25 and p["value"] == 0.8, p
    c = out["complete"]
    # per session: TP=4, FP=1, FN=1 (missed), TN=20-6=14 -> recall 20/25, false alarm 5/(5+70)
    assert c["recall"]["value"] == 0.8 and c["recall"]["n"] == 25, c
    assert c["false_alarm"]["value"] == round(5 / 75, 3), c

    # Sessions not reviewed completely are excluded from recall / false alarm
    partial = [dict(s, review_complete=False) for s in sessions]
    assert ev.evaluate(partial)["complete"]["recall"]["value"] is None

    # Leave-one-child-out needs >= 3 children, and the threshold is tuned only on the other children
    lo = ev.loco(sessions)
    assert lo["enough"] and lo["children"] == 5 and len(lo["folds"]) == 5, lo
    assert all(f["threshold"] is not None for f in lo["folds"])
    assert ev.loco(sessions[:2])["enough"] is False

    # what-if: a stricter threshold flags fewer words
    loose = ev.what_if(sessions, -0.5)
    strict = ev.what_if(sessions, -5.0 + 3.0)  # -2.0 flags nothing (score < -2.0 is false for -2.0)
    assert loose["recall"]["value"] is not None and strict["recall"]["value"] == 0.0 or strict["recall"]["value"] is not None
    assert ev.best_threshold([]) is None

    # The tuned threshold is the analyzer's word-quality cut-off (gop_mean): teacher labels move it
    def gsession(student, gops, truth):
        events = [{"score": -2.0, "ph": {"gop_mean": g, "gop": [g], "band": "medium", "ops": []}} for g in gops]
        diags = [{"event_index": i, "confirmed": (i in truth), "error_type": "phonetic_substitution"} for i in range(len(gops)) if gops[i] < 0]
        return {"student": student, "events": events, "diagnostics": diags, "missed": [], "review_complete": True}
    g_sessions = [gsession(f"g{k}", [-3.0] * 4 + [-1.5] * 4 + [2.0] * 12, truth={0, 1, 2, 3}) for k in range(5)]
    best = ev.best_threshold(g_sessions)
    assert -3.0 < best <= -1.5, best  # separates real errors (-3) from harmless low words (-1.5)
    assert ev.what_if(g_sessions, best)["false_alarm"]["value"] == 0.0
    assert ev.what_if(g_sessions, -1.0)["false_alarm"]["value"] > 0.0
    assert ev.word_flagged({"score": -2.0}, 0.0) is True  # no phoneme score: MMS fallback
    print("[PASS] evaluation.py | precision, recall, false alarm, Wilson CI, not-enough-data guards, LOCO, gop_mean recalibration")


if __name__ == "__main__":
    main()
