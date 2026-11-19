"""core.refine: recording-level rules (speaker pattern, adaptive pause, short words). No models needed."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from core.refine import refine_events  # noqa: E402


def ev(i, word, status="ok", score=-0.1, gap=0.2, flags=None, exp="", ops=None, band="high"):
    return {"index": i, "word": word, "status": status, "score": score, "pre_gap": gap, "flags": list(flags or []),
            "ph": {"expected": exp, "ops": list(ops or []), "band": band}}


def rl(i):
    return {"op": "sub", "kind": "consonant", "exp_idx": i, "exp": "r", "obs": "l"}


def main():
    # 1. r->l in every r-word = speaker pattern; a one-off t->b substitution stays an error
    events = [
        ev(0, "سارة", "mismatch_or_disfluent", flags=["phoneme_consonant"], exp="s aa r a", ops=[rl(2)]),
        ev(1, "البارد", "mismatch_or_disfluent", flags=["phoneme_consonant"], exp="a l b aa r i d", ops=[rl(4)]),
        ev(2, "الشارع", "mismatch_or_disfluent", score=-0.6, flags=["low_alignment_score"], exp="$$ aa r i E", ops=[rl(2)]),
        ev(3, "كتاب", "mismatch_or_disfluent", score=-0.6, flags=["low_alignment_score"], exp="k i t aa b",
           ops=[{"op": "sub", "kind": "consonant", "exp_idx": 2, "exp": "t", "obs": "b"}]),
        ev(4, "في", "mismatch_or_disfluent", score=-0.7, flags=["low_alignment_score"], exp="f ii"),
        ev(5, "ثم،", gap=0.2),
        ev(6, "سارت", "hesitation_or_repeat", gap=0.35, flags=["pre_gap_silence"], exp="s aa r a t", ops=[rl(2)]),
        ev(7, "معه", "hesitation_or_repeat", gap=0.9, flags=["pre_gap_speech"], exp="m a E a h"),
    ]
    info = refine_events(events)
    st = {e["word"]: e["status"] for e in events}
    assert info["speaker_patterns"] and info["speaker_patterns"][0]["exp"] == "r", info
    assert st["سارة"] == st["البارد"] == st["الشارع"] == "ok", st
    assert st["كتاب"] == "mismatch_or_disfluent", st
    assert st["في"] == "ok", st  # short word, clean phonemes
    assert st["سارت"] == "ok", st  # after punctuation / within this reader's pause range
    assert st["معه"] == "hesitation_or_repeat", st  # long pause stays

    # 2. two r->l words only: not a pattern, both stay flagged
    events = [ev(i, w, "mismatch_or_disfluent", flags=["phoneme_consonant"], exp="r a", ops=[rl(0)]) for i, w in enumerate(["رأى", "ركض"])]
    events.append(ev(2, "رسم", exp="r a s a m"))
    info = refine_events(events)
    assert not info["speaker_patterns"] and all(e["status"] != "ok" for e in events[:2])
    print("[PASS] refine: speaker pattern, one-off error kept, short word, adaptive pause, no pattern below 3 words")


if __name__ == "__main__":
    main()
