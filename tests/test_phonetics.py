"""Axis B unit tests: G2P, CTC forced alignment, GOP and phonetic error ops on synthetic posteriors.

Synthetic logits stand in for the phoneme model so the logic is checked without downloading models.
They do NOT measure accuracy on real speech.
"""

import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from core import letters  # noqa: E402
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


def run_letter(vocalized: str, spoken: str, strict: bool = True):
    lp = class_logprobs(fake_logits(spoken), ID2TOK)
    return analyze_word_lp(lp, vocalized, strict_final_vowel=strict)


def test_letter_mode():
    """Letter-sound task: the fatha IS the target, so a wrong vowel counts; in reading it is a case ending."""
    assert " ".join(g2p_variants("بَ")[0][1]) == "b", "reading default: final short vowel dropped in the pause form"
    assert run_letter("بَ", "b a").kind == "ok"
    wrong_vowel = run_letter("بَ", "b i")
    assert wrong_vowel.kind == "vowel", wrong_vowel.as_dict()
    assert wrong_vowel.ops[0]["exp"] == "a" and wrong_vowel.ops[0]["obs"] == "i", wrong_vowel.ops
    assert run("بَ", "b i").kind == "ok", "same sound in reading mode: final vowel is exempt (unchanged behaviour)"
    assert run("بَ", "b a").kind == "ok"
    sub = run_letter("بَ", "t a")
    assert sub.kind == "consonant" and sub.ops[0]["exp"] == "b" and sub.ops[0]["obs"] == "t", sub.as_dict()
    silent = run_letter("بَ", "")
    assert silent.kind == "omission", silent.as_dict()
    assert run_letter("ثَ", "^ a").kind == "ok" and run_letter("عَ", "E a").kind == "ok"
    spans = align_passage(class_logprobs(fake_logits("r a b a h a"), ID2TOK), ["رَ", "بَ", "حَ"], strict_final_vowel=True)
    assert all(sp is not None for sp in spans) and spans[0][1] < spans[1][0] and spans[1][1] < spans[2][0], spans
    print("[PASS] letter mode: ok, wrong vowel (letters only), consonant swap, silence, strict passage alignment")


def test_letters_module():
    """core.letters on synthetic posteriors: scoring, codes, summary of confusable sets, teacher review."""
    assert len(letters.LETTERS) == 20 and len(letters.LETTER_GRID) == 4 and all(len(r) == 5 for r in letters.LETTER_GRID)
    assert [s["label"] for s in letters.CONFUSABLE_SETS][:3] == ["ب ت ث", "ج ح خ", "د ذ"]
    g = letters.LETTER_GRID
    for r in range(4):
        for c in range(5):
            for dr, dc in ((0, 1), (1, 0)):
                if r + dr < 4 and c + dc < 5:
                    assert letters.SET_OF[g[r][c]] != letters.SET_OF[g[r + dr][c + dc]], ("confusable neighbours", g[r][c], g[r + dr][c + dc])
    from core.phonetics import LETTER_TO_CONS

    heard = {"ث": "s a", "ض": "d a", "ص": "S i", "خ": ""}
    events = []
    for k, ch in enumerate(letters.LETTERS):
        spoken = heard.get(ch, f"{LETTER_TO_CONS[ch]} a")
        r = run_letter(ch + letters.FATHA, spoken)
        ph = r.as_dict()
        events.append({"start": k * 1.0, "end": k * 1.0 + 0.5, "ph": ph, "ph_start": k * 1.0, "ph_end": k * 1.0 + 0.5})
    items = letters.score_events(events)
    by = {it["letter"]: it for it in items}
    assert by["ب"]["ok"] is True and by["ب"]["code"] is None
    assert by["ث"]["code"] == "substitution" and by["ث"]["heard"].startswith("س"), by["ث"]
    assert by["ص"]["code"] == "substitution", by["ص"]
    assert by["خ"]["code"] == "omission" and by["خ"]["heard"] == "", by["خ"]
    assert by["ث"]["play_start"] < by["ث"]["play_end"]
    sm = letters.summarize(items)
    assert sm["total"] == 20 and sm["correct"] == 16 and sm["pending"] == 4 and not sm["reviewed"], sm
    assert [s["label"] for s in sm["error_sets"]] == ["ب ت ث", "ج ح خ", "ص ض"], sm
    # teacher: ث is fine after listening, خ is an error but not an omission, ص code corrected
    res = {"items": items}
    labelled = letters.apply_review(res, [{"index": letters.LETTERS.index("ث"), "error": False},
                                          {"index": letters.LETTERS.index("خ"), "error": True, "code": "unclear"},
                                          {"index": letters.LETTERS.index("ص"), "code": "reversal"},
                                          {"index": 99, "error": True}, {"index": 0, "code": "nonsense"}])
    assert len(labelled) == 2
    assert letters.final_error(by["ث"]) is False and letters.final_code(by["ث"]) is None
    assert letters.final_code(by["خ"]) == "unclear" and letters.final_code(by["ص"]) == "reversal"
    sm2 = res["summary"]
    assert sm2["correct"] == 17 and sm2["pending"] == 2, sm2  # ص (code only) and ض still wait for a verdict
    demo = letters.demo_result("c2", "demo_letters_c2")
    assert demo["demo"] is True and demo["summary"]["correct"] == 15 and len(demo["items"]) == 20, demo["summary"]
    print("[PASS] letters module: scoring, 8-way codes, confusable-set summary, teacher review, demo seed")


def _ev(span, band="high"):
    return {"start": span[0], "end": span[1], "ph_start": span[0], "ph_end": span[1],
            "ph": {"kind": "ok", "observed": "b a", "expected": "b a", "band": band}}


# the owner's real recording (live site): ~5 letters read in 5.5 s, all 20 letters force-aligned into 1.55-5.18 s
REAL_VAD = [(1.68, 1.82), (1.84, 2.02), (2.64, 2.84), (3.52, 3.68), (4.10, 4.22), (4.96, 5.04)]


def _squeezed_spans():
    step = (5.18 - 1.55 - 0.18) / 19
    return [(1.55 + k * step, 1.55 + k * step + (0.2 if k % 2 else 0.15)) for k in range(20)]


def test_letters_coverage():
    """Unread letters are not errors: pure coverage rules on the real incomplete recording and on a full reading."""
    spans = _squeezed_spans()
    items, cov = letters.score_attempt([_ev(sp) for sp in spans], REAL_VAD)
    read = [it for it in items if not letters.is_unread(it)]
    unread = [it for it in items if letters.is_unread(it)]
    assert len(read) <= 6 and len(unread) >= 14 and cov["incomplete"] is True, (len(read), cov)
    assert cov["vad_segments"] == 6 and cov["unread"] == len(unread)
    assert all(it["ok"] is None and it["code"] is None and it["band"] is None and it["heard"] == "" for it in unread), unread[0]
    assert all(it["band"] != "high" for it in read), "squeezed letters never get high confidence"
    assert all(it["prior"]["ok"] is True for it in unread), "the earlier verdict is kept, not deleted"
    sm = letters.summarize(items, cov["incomplete"])
    assert sm["incomplete"] and sm["read"] == len(read) and sm["unread"] == len(unread) and sm["total"] == 20, sm
    assert sm["correct"] == len(read) and sm["pending"] == 0, sm  # unread: not errors, never waiting for the teacher
    assert not any(letters.final_error(it) for it in unread)
    # teacher cannot judge a letter nobody read
    res = {"items": items, "incomplete": True}
    assert letters.apply_review(res, [{"index": unread[0]["index"], "error": True}]) == [] and res["summary"]["pending"] == 0

    # no VAD info: the squeeze rule alone (letters < 0.25 s apart) -> nothing reliable, incomplete
    items2, cov2 = letters.score_attempt([_ev(sp) for sp in spans], None)
    assert cov2["incomplete"] and cov2["vad"] is False and sum(letters.is_unread(i) for i in items2) >= 15, cov2
    # a span too short to be a reading
    assert letters.assess_coverage([(0.0, 0.5), (1.0, 1.05)] + [(2.0 + k, 2.5 + k) for k in range(18)], None)["read"][1] is False

    # a normal complete reading: 20 well-separated segments -> nothing unread, nothing capped
    good = [(1.0 + k, 1.6 + k) for k in range(20)]
    vad = [(a - 0.05, b + 0.05) for a, b in good]
    items3, cov3 = letters.score_attempt([_ev(sp) for sp in good], vad)
    assert cov3["unread"] == 0 and cov3["incomplete"] is False and all(i["band"] == "high" and i["status"] == "read" for i in items3), cov3
    assert letters.summarize(items3)["correct"] == 20
    # one long stretch of fluent speech (merged by the VAD) still carries all 20 letters
    items4, cov4 = letters.score_attempt([_ev(sp) for sp in good], [(0.95, 20.7)])
    assert cov4["unread"] == 0 and not cov4["incomplete"], cov4
    # a skipped middle letter (silence under its span) is unread but the attempt stays complete (<= 4)
    vad5 = [v for k, v in enumerate(vad) if k != 7]
    items5, cov5 = letters.score_attempt([_ev(sp) for sp in good], vad5)
    assert [i["index"] for i in items5 if letters.is_unread(i)] == [7] and not cov5["incomplete"], cov5

    # recompute-on-read of an old stored result (no coverage, no VAD): same verdict, nothing deleted
    old_items = letters.score_events([_ev(sp) for sp in spans], assess=False)
    for it in old_items:
        it.pop("span_start"), it.pop("span_end")
    old = {"stage": "recorded", "items": old_items, "summary": letters.summarize(old_items), "audio_url": "/x"}
    assert old["summary"]["correct"] == 20
    up = letters.upgrade(old)
    assert up["incomplete"] and up["recomputed"] and up["summary"]["unread"] >= 15 and up["summary"]["pending"] == 0, up["summary"]
    assert old["summary"]["correct"] == 20 and "coverage" not in old, "the stored result itself is untouched"
    assert letters.upgrade(up) is up, "already current"
    up2 = letters.upgrade(old, lambda: REAL_VAD)
    assert up2["summary"]["read"] <= 6 and up2["incomplete"], up2["summary"]
    # a letter the teacher already judged stays judged
    old_items[5]["teacher"] = {"error": True, "code": "unclear"}
    assert letters.upgrade(old)["items"][5]["status"] == "read"

    # model-free energy VAD on synthetic bursts
    import numpy as np
    sr = 16000
    sig = np.zeros(int(sr * 3.0))
    for a, b in [(0.5, 0.8), (1.2, 1.5), (2.0, 2.4)]:
        t = np.arange(int(a * sr), int(b * sr))
        sig[t] = 0.3 * np.sin(2 * np.pi * 300 * t / sr)
    sig += 0.001 * np.random.default_rng(0).standard_normal(len(sig))
    segs = letters.energy_vad(sig, sr)
    assert len(segs) == 3 and abs(segs[0][0] - 0.5) < 0.06 and abs(segs[2][1] - 2.4) < 0.06, segs
    assert letters.energy_vad(np.zeros(sr), sr) == []
    print("[PASS] letters coverage: real incomplete recording -> <=6 read, unread are not errors, normal reading untouched, recompute-on-read")


if __name__ == "__main__":
    test_g2p()
    test_scoring()
    test_free_decoding_noise_alone_is_not_an_error()
    test_ops_and_passage()
    test_letter_mode()
    test_letters_module()
    test_letters_coverage()
