"""core.refine: recording-level rules (speaker pattern, adaptive pause, short words). No models needed."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from core.aligner import snap_word_play_windows  # noqa: E402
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

    # 3. Slow clear reader (~15-20 WCPM, 1.5s-2.5s gaps, stretched words, 1 real substitution):
    #    - VAD snapping produces strictly non-overlapping play_start/play_end covering word tails
    #    - Clean slow words are NOT flooded as false-alarm errors; only the 1 real error stays flagged
    slow_words = ["ذهب", "سالم", "إلى", "المدرسة", "صباحا", "وحمل", "معه", "كتاب", "العلوم", "وقلما", "أزرق"]
    slow_events = []
    vad_segs = []
    t = 0.5
    for idx, w in enumerate(slow_words):
        gap = 1.8 if idx > 0 else 0.0
        if idx > 0:
            t += gap
        # Raw CTC spikes often end early (0.35s) while actual VAD speech finishes at +0.25s tail
        raw_s, raw_e = round(t, 3), round(t + 0.35, 3)
        vad_s, vad_e = round(t - 0.05, 3), round(t + 0.60, 3)
        vad_segs.append((vad_s, vad_e))
        is_real_err = (w == "المدرسة")
        e = {
            "index": idx,
            "word": w,
            "start": raw_s,
            "end": raw_e,
            "pre_gap": gap,
            "score": -0.78 if (is_real_err or idx in (1, 4, 6, 8)) else -0.25,
            "status": "mismatch_or_disfluent" if (is_real_err or idx in (1, 4, 6, 8)) else ("hesitation_or_repeat" if idx > 0 else "ok"),
            "flags": ["low_alignment_score"] if (is_real_err or idx in (1, 4, 6, 8)) else (["pre_gap_silence"] if idx > 0 else []),
            "ph": {
                "kind": "consonant" if is_real_err else "ok",
                "expected": "a l m a d r a s a" if is_real_err else "b a",
                "ops": [{"op": "sub", "kind": "consonant", "exp_idx": 6, "exp": "s", "obs": "S"}] if is_real_err else [],
                "band": "high",
            },
        }
        slow_events.append(e)
        t = vad_e

    wins = snap_word_play_windows(slow_events, vad_segs, audio_duration=t + 1.0)
    assert len(wins) == len(slow_words)
    for idx in range(len(slow_events)):
        ps, pe = slow_events[idx]["play_start"], slow_events[idx]["play_end"]
        assert ps < pe, (idx, ps, pe)
        # VAD snapping must cover the full spoken tail (not clipped at raw_e)
        assert pe >= vad_segs[idx][1] - 0.01, (idx, pe, vad_segs[idx])
        if idx > 0:
            prev_pe = slow_events[idx - 1]["play_end"]
            assert ps >= prev_pe, f"adjacent clips overlapped at word {idx}: {prev_pe} > {ps}"

    slow_info = refine_events(slow_events)
    assert slow_info["gap_threshold"] >= 3.5, f"slow-reader pause threshold must scale with median gap: {slow_info}"
    flagged = [e["word"] for e in slow_events if e["status"] != "ok"]
    assert flagged == ["المدرسة"], f"slow clear words flooded as false alarms: {flagged}"

    print("[PASS] refine: speaker pattern, one-off error kept, short word, adaptive pause, slow-speech non-overlap & false-alarm guard")


if __name__ == "__main__":
    main()
