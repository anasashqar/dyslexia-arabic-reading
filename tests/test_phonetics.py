"""Axis B unit tests: G2P, CTC forced alignment, GOP and phonetic error ops on synthetic posteriors.

Synthetic logits stand in for the phoneme model so the logic is checked without downloading models.
They do NOT measure accuracy on real speech.
"""

import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from core.phonetics import (  # noqa: E402
    align_passage,
    analyze_word_lp,
    class_logprobs,
    edit_ops,
    g2p_variants,
    tokens_to_arabic,
)

# Real vocabulary of MostafaMaroof/wav2vec2-arabic-phoneme-asr (vocab.json order)
VOCAB = ["$", "$$", "*", "**", "<", "<<", "A", "AA", "AH", "D", "DD", "E", "EE", "H", "HH", "I", "II", "S", "SS", "T", "TT",
         "U", "UU", "Z", "ZZ", "^", "^^", "a", "aa", "b", "bb", "d", "dd", "f", "ff", "g", "gg", "h", "hh", "i", "ii", "j", "jj",
         "k", "kk", "l", "ll", "m", "mm", "n", "nn", "p", "pp", "q", "qq", "r", "rr", "s", "sh", "sil", "ss", "t", "th", "tt",
         "u", "uu", "v", "w", "ww", "x", "xx", "y", "yy", "z", "zz", "|", "[UNK]", "[PAD]"]
ID2TOK = {i: t for i, t in enumerate(VOCAB)}
TOK2ID = {t: i for i, t in ID2TOK.items()}
BLANK = TOK2ID["[PAD]"]


def fake_logits(spoken: str, rng=None, pad=3) -> np.ndarray:
    """Peaky CTC-like logits: blanks, then each phoneme spikes for 2 frames."""
    rng = rng or np.random.default_rng(0)
    frames = []

    def frame(tok_id, hi=9.0):
        f = rng.normal(0, 0.5, len(VOCAB))
        f[tok_id] += hi
        return f

    for _ in range(pad):
        frames.append(frame(BLANK))
    for tok in spoken.split():
        frames.append(frame(TOK2ID[tok]))
        frames.append(frame(TOK2ID[tok]))
        frames.append(frame(BLANK))
    for _ in range(pad):
        frames.append(frame(BLANK))
    return np.array(frames)


def run(word: str, spoken: str, src: str = "teacher"):
    lp = class_logprobs(fake_logits(spoken), ID2TOK)
    return analyze_word_lp(lp, word, tashkeel_source=src)


def test_g2p():
    first = {w: " ".join(g2p_variants(w)[0][1]) for w in [
        "الْمَدْرَسَةِ", "صَبَاحًا", "الشَّارِعِ", "بِالْمَاءِ", "كَتَبُوا", "فِي", "هَذَا", "انْطَلَقَتْ", "والد", "صباحا"]}
    assert first["الْمَدْرَسَةِ"] == "< a l m a d r a s a h", first
    assert first["صَبَاحًا"] == "S a b aa H aa", first
    assert first["الشَّارِعِ"] == "< a $$ aa r i E", first
    assert first["بِالْمَاءِ"] == "b i l m aa <", first
    assert first["كَتَبُوا"] == "k a t a b uu", first
    assert first["فِي"] == "f ii", first
    assert first["هَذَا"] == "h aa * aa", first
    assert first["انْطَلَقَتْ"] == "< i n T a l a q a t", first
    assert first["والد"].startswith("w"), first
    assert first["صباحا"] == "S ? b aa H aa", first
    names = [n for n, _ in g2p_variants("الْمَدْرَسَةِ")]
    assert "full" in names and any(n.endswith("_nowasl") for n in names), names
    print("[PASS] G2P (article, sun letters, tanween at pause, waw al-jamaa, wasl, lexicon, unvocalized)")


def test_scoring():
    ok = run("كِتَابَ", "k i t aa b")
    assert ok.kind == "ok" and ok.band == "high" and ok.variant == "pause", ok.as_dict()

    full = run("كِتَابَ", "k i t aa b a")  # case ending spoken: not an error
    assert full.kind == "ok", full.as_dict()
    wrong_case = run("الْعُلُومِ", "< a l E u l uu m u")  # wrong case ending: never reported
    assert wrong_case.kind == "ok", wrong_case.as_dict()
    leak = run("وَقَلَمًا", "m w a q a l a m aa")  # last phoneme of the previous word leaks into the window
    assert leak.kind == "ok", leak.as_dict()
    glide = run("وَقَلَمًا", "u q a l a m aa")  # connected speech: w realized as the vowel u
    assert glide.kind == "ok", glide.as_dict()

    emph = run("كِتَابَ", "k I t AA b")  # emphatic allophones are not errors
    assert emph.kind == "ok", emph.as_dict()

    vowel = run("كِتَابَ", "k a t aa b")
    assert vowel.kind == "vowel", vowel.as_dict()
    assert vowel.ops[0]["exp"] == "i" and vowel.ops[0]["obs"] == "a", vowel.ops

    length = run("كِتَابَ", "k i t a b")
    assert length.kind == "vowel" and length.ops[0]["kind"] == "vowel_length", length.as_dict()

    shadda = run("الشَّارِعِ", "< a $ aa r i E")
    assert shadda.kind == "vowel" and shadda.ops[0]["kind"] == "gemination", shadda.as_dict()

    cons = run("سَارَ", "S aa r")
    assert cons.kind == "consonant" and cons.ops[0]["exp"] == "s" and cons.ops[0]["obs"] == "S", cons.as_dict()

    dial = run("قَلَمٌ", "g a l a m")
    assert dial.kind == "dialect" and dial.band == "low", dial.as_dict()

    swap = run("مَسْرَحٌ", "m a r s a H")
    assert swap.kind == "swap", swap.as_dict()

    omit = run("مَدْرَسَةٌ", "m a d a s a h")
    assert omit.kind == "omission", omit.as_dict()

    auto = run("كِتَابَ", "k a t aa b", src="auto")
    assert auto.band in ("medium", "low"), auto.as_dict()
    print("[PASS] scoring: ok/pause/full, emphatic allophones, vowel, length, shadda, consonant, dialect, swap, omission, auto-tashkeel cap")


def test_free_decoding_noise_alone_is_not_an_error():
    """Expected phoneme well supported by forced alignment -> a stray free-decoding difference is ignored."""
    rng = np.random.default_rng(1)
    logits = fake_logits("k i t aa b", rng)
    i_frames = [3 + 3 * 1, 3 + 3 * 1 + 1]  # the two frames of "i"
    a_id, i_id = TOK2ID["a"], TOK2ID["i"]
    logits[i_frames[0], a_id] = logits[i_frames[0], i_id] + 0.5  # free decoding flips to "a" on one frame only
    lp = class_logprobs(logits, ID2TOK)
    res = analyze_word_lp(lp, "كِتَابَ")
    assert res.kind == "ok", res.as_dict()
    print("[PASS] GOP gate: free-decoding flip with strong expected posterior is not reported")


def test_ops_and_passage():
    ops = edit_ops("m a s r a H".split(), "m a r s a H".split())
    assert [o.op for o in ops] == ["swap"], [o.__dict__ for o in ops]
    words = ["ذَهَبَ", "سَالِمٌ", "إِلَى"]
    spoken = "* a h a b s aa l i m < i l aa"
    lp = class_logprobs(fake_logits(spoken), ID2TOK)
    spans = align_passage(lp, words)
    assert all(s is not None for s in spans) and spans[0][1] < spans[1][0] < spans[1][1] < spans[2][0], spans
    assert tokens_to_arabic("k i t aa b".split()) == "كِتَاب"
    print("[PASS] edit ops swap + passage-level phoneme alignment order + Arabic rendering")


if __name__ == "__main__":
    test_g2p()
    test_scoring()
    test_free_decoding_noise_alone_is_not_an_error()
    test_ops_and_passage()
