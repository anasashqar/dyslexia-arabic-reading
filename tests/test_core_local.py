"""Local tests for pure-Python BKT tracker, selective/full Arabic text adapter, and practice generator."""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from core.adapter import TextAdapter, strip_diacritics
from core.classifier import FusionClassifier, extract_features
from core.practice import build_practice_items, clean_target_word, find_focus_index, generate_distractors
from core.skills import classify_event, classify_substitution
from core.tracker import SkillTracker


def test_tracker() -> None:
    tr = SkillTracker()
    for _ in range(3):
        st = tr.update("emphatic_s_S", correct=False, session_id="s1")
    for _ in range(3):
        st = tr.update("emphatic_s_S", correct=False, session_id="s2")
    assert st.support_level == "high", st
    assert st.referral_flag is True, st

    for _ in range(5):
        st2 = tr.update("letter_dots_bt", correct=True, session_id="s1")
    assert st2.support_level == "low", st2
    assert st2.mastered is True, st2

    fitted = SkillTracker.fit_params([[0, 0, 1, 1, 1], [0, 1, 1, 1, 1]])
    assert 0.0 < fitted.p_transit <= 0.5, fitted
    print("[PASS] tracker.py | struggling p_known=", round(st.p_known, 3), "| mastered p_known=", round(st2.p_known, 3))


def test_adapter() -> None:
    ad = TextAdapter()
    raw = "انطلقت سارة مسرعة بالماء البارد، ثم سارت في الشارع الهادئ لتزور صديقتها في المكتبة القريبة."
    for lvl in ("high", "medium", "low"):
        res = ad.adapt(raw, level=lvl, focus_letters=("س", "ص"))
        assert res.aligner_text == "انطلقت سارة مسرعة بالماء البارد ثم سارت في الشارع الهادئ لتزور صديقتها في المكتبة القريبة", res.aligner_text
        assert strip_diacritics(res.display_text).replace("\u0640\u200a·\u200a", "") == raw
        print(f"[PASS] adapter ({lvl:6s}): {res.display_text}")

    # Full vowelization on trouble words (Abu-Rabia scaffolding) + lexical overrides
    res_trouble = ad.adapt(
        "ذهب سالم إلى المدرسة صباحا وحمل معه كتاب العلوم وقلما أزرق",
        level="low",
        trouble_words=["المدرسة", "كتاب", "وقلما", "أزرق"],
    )
    trouble_tokens = [t for t in res_trouble.tokens if t["is_trouble"]]
    assert len(trouble_tokens) == 4 and all(t["adapted"] == t["full_diac"] for t in trouble_tokens), trouble_tokens
    assert "وَقَلَمًا" in res_trouble.display_text and "أَزْرَقَ" in res_trouble.display_text, res_trouble.display_text
    assert ad.diacritize_word("مسرعة") == "مُسْرِعَةً"
    print(f"[PASS] adapter (trouble_words + overrides): {res_trouble.display_text}")


def test_practice_generator() -> None:
    assert clean_target_word("بعد كتاب") == "كتاب"
    d_vis = generate_distractors("كتاب", [("ت", "ب")], ["ت", "ب"], prefer_mode="visual", max_distractors=2)
    assert len(d_vis) == 2 and d_vis[0]["text"] == "كباب", d_vis
    assert find_focus_index("كتاب", [("ت", "ب")], ["ت", "ب"]) == 1

    ad = TextAdapter()
    errors = [
        {
            "word": "المدرسة",
            "error_type": "phonetic_substitution",
            "skill_id": "phonetic_emphatics",
            "confused_pairs": [["د", "ض"]],
            "focus_letters": ["د", "ض"],
            "play_start": 2.76,
            "play_end": 3.32,
        },
        {
            "word": "بعد كتاب",
            "error_type": "visual_dot_substitution",
            "skill_id": "visual_dots",
            "confused_pairs": [["ت", "ب"]],
            "focus_letters": ["ب", "ت"],
            "play_start": 5.30,
            "play_end": 5.66,
        },
    ]
    passage = "ذهب سالم إلى المدرسة صباحا وحمل معه كتاب العلوم وقلما أزرق"
    items = build_practice_items(
        errors,
        passage_text=passage,
        audio_base_url="/api/cases/reading_01_errors/audio",
        diacritize_word_fn=lambda w: ad.diacritize_word(w, sentence_context=passage),
    )
    assert len(items) == 2, items
    assert items[0]["target"] == "المدرسة" and "المدرسة" in items[0]["options"], items[0]
    assert items[1]["target"] == "كتاب" and "كباب" in items[1]["options"], items[1]
    assert items[1]["target_display"] != "كتاب", "Expected full tashkeel on target_display"
    assert items[1]["child_audio_url"].endswith("#t=5.30,5.66"), items[1]
    print("[PASS] practice.py | generated items:", [(i["target"], i["target_display"], i["options"]) for i in items])


def test_closed_loop() -> None:
    r1 = classify_substitution("المدرسة", "المدرصة")
    assert r1["error_type"] == "phonetic_substitution" and r1["focus_letters"] == ["س", "ص"], r1

    r2 = classify_substitution("كتاب", "كباب")
    assert r2["error_type"] == "visual_dot_substitution" and r2["focus_letters"] == ["ب", "ت"], r2

    ev_k = classify_event({"word": "كتاب", "status": "mismatch_or_disfluent", "phonemes": "k a b aa b a"})
    assert ev_k["skill_id"] == "visual_dots" and ev_k["observed_approx"] == "كباب", ev_k
    ev_m = classify_event({"word": "المدرسة", "status": "mismatch_or_disfluent", "phonemes": "l m A D r a"})
    assert ev_m["skill_id"] == "phonetic_emphatics", ev_m
    ev_gap = classify_event(
        {"word": "العلوم", "status": "hesitation_or_repeat", "gap_phonemes": "k a b aa b"},
        prev_word="كتاب",
    )
    assert ev_gap["word"] == "بعد كتاب" and ev_gap["observed_approx"] == "كباب" and ev_gap["skill_id"] == "visual_dots", ev_gap
    print("[PASS] closed-loop taxonomy & gap detection")


def test_classifier_smoke() -> None:
    import json
    import numpy as np

    with (ROOT / "tests" / "demo_cases.json").open("r", encoding="utf-8") as fh:
        cases = json.load(fh)["cases"]
    feats = []
    labels = []
    for c in cases:
        feats.append(extract_features(c["events"]))
        labels.extend(0 if e["status"] == "ok" else 1 for e in c["events"])
    X = np.vstack(feats)
    y = np.asarray(labels, dtype=np.int64)
    fc = FusionClassifier()
    metrics = fc.fit_and_eval(X, y, folds=5)
    probs = fc.predict_proba(cases[0]["events"])
    assert len(probs) == len(cases[0]["events"])
    print("[PASS] classifier smoke (33 adult words):", metrics)


if __name__ == "__main__":
    test_tracker()
    test_adapter()
    test_practice_generator()
    test_closed_loop()
    test_classifier_smoke()
