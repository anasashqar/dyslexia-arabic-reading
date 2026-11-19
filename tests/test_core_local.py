"""Local tests for pure-Python BKT tracker, selective/full Arabic text adapter, and practice generator."""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from core.adapter import TextAdapter, strip_diacritics
from core.classifier import FusionClassifier, extract_features
from core.practice import (
    build_diacritized_cloze,
    build_positional_dot_info,
    build_practice_items,
    build_word_segments,
    clean_target_word,
    find_focus_index,
    generate_distractors,
)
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
    assert items[0]["target"] == "المدرسة" and items[1]["target"] == "كتاب", items
    for it in items:
        assert "options" not in it and "distractors" not in it, "legacy misspelled-word fields must not be emitted"
    assert items[1]["target_display"] != "كتاب", "Expected full tashkeel on target_display"
    assert items[1]["child_audio_url"].endswith("#t=5.30,5.66"), items[1]
    assert items[1]["prefix_display"] == "كِـ" and items[1]["suffix_display"] == "ـابَ", items[1]
    assert items[1]["dot_info"]["form"] == "medial" and items[1]["dot_info"]["rasm_positional"] == "ٮ", items[1]["dot_info"]

    dot_nun = build_positional_dot_info("بنت", 1)
    assert dot_nun is not None and dot_nun["form"] == "medial" and dot_nun["rasm_positional"] == "ٮ", dot_nun
    segs, chips = build_word_segments("الْمَدْرَسَةِ", "المدرسة")
    assert "".join(s["text"] for s in segs) == "الْمَدْرَسَةِ" and segs[0]["role"] == "prefix" and len(chips) >= 3, (segs, chips)

    edge_items = build_practice_items(
        [
            {"word": "لم", "error_type": "omission", "skill_id": "omission_tracking", "confused_pairs": [], "focus_letters": []},
            {"word": "البارد،", "error_type": "hesitation_or_self_correction", "skill_id": "fluency_hesitation", "confused_pairs": [], "focus_letters": []},
        ],
        passage_text="لم يذهب بالماء البارد، ثم عاد",
        diacritize_word_fn=lambda w: ad.diacritize_word(w),
    )
    assert len(edge_items) == 2, edge_items
    assert edge_items[0]["practice_mode"] == "context_word_pick" and edge_items[0]["confused_with"] == "", edge_items[0]
    assert edge_items[1]["practice_mode"] == "syllable_chunk" and edge_items[1]["sentence_word_index"] == 3, edge_items[1]
    pre_d, suf_d, mask_d = build_diacritized_cloze("كِتَابَ", "كتاب", 1)
    assert mask_d == "كِـ[؟]ـابَ" and pre_d == "كِـ" and suf_d == "ـابَ", mask_d

    # Scientific Arabic error practice generation: vowel contrast, LPD position, morph, left omission, hesitation
    sci_errs = [
        classify_event({"word": "كتاب", "status": "mismatch_or_disfluent", "phonemes": "k i t a b"}),
        classify_substitution("يعلمون", "يعملون") | {"word": "يعلمون"},
        classify_event({"word": "المدرسة", "status": "mismatch_or_disfluent", "phonemes": "m a d r a s a"}),
        classify_substitution("بابا", "باب") | {"word": "بابا"},
        classify_event({"word": "معه", "status": "hesitation_or_repeat", "gap_phonemes": "m"}),
    ]
    sci_passage = "ذهب سالم إلى المدرسة صباحا وحمل معه كتاب العلوم و يعلمون بابا"
    sci_items = build_practice_items(
        sci_errs,
        passage_text=sci_passage,
        diacritize_word_fn=lambda w: ad.diacritize_word(w, sentence_context=sci_passage),
    )
    by_mode = {it["confusion"] + ":" + it["error_type"]: it for it in sci_items}
    v_it = by_mode["vowel_diacritics:vowel_length_or_diacritic"]
    assert v_it["practice_mode"] == "vowel_contrast" and v_it["letter_options"] == [] and v_it["vowel_contrast"]["target_option"] == "تَا", v_it
    lpd_it = by_mode["visual_dots:letter_transposition"]
    assert lpd_it["practice_mode"] == "position_match" and lpd_it["dot_info"] is None, lpd_it
    m_it = by_mode["morphological_structure:morphological_substitution"]
    assert m_it["practice_mode"] == "morph_pick" and m_it["letter_options"] == [] and m_it["morph_segments"][0]["role"] == "prefix", m_it
    o_it = by_mode["omission_tracking:intra_word_omission"]
    assert o_it["practice_mode"] == "context_word_pick" and o_it["left_end_focus"] is True, o_it
    f_it = by_mode["fluency_hesitation:hesitation_or_self_correction"]
    assert f_it["practice_mode"] == "syllable_chunk" and f_it["letter_options"] == [] and f_it["phrase_context"] == "وحمل معه كتاب", f_it

    print("[PASS] practice.py | generated items:", [(i["target"], i["target_display"], i["letter_options"]) for i in items])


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

    # Scientific Arabic dyslexia patterns + Kuwaiti dialect warning
    assert classify_substitution("بحار", "بحر")["skill_id"] == "vowel_diacritics"
    assert classify_substitution("جهاز", "جاهز")["error_type"] == "vowel_migration"
    assert classify_substitution("يعلمون", "يعملون")["error_type"] == "letter_transposition"
    assert classify_substitution("تفاحة", "تفاح")["skill_id"] == "morphological_structure"
    assert classify_substitution("أكلت", "أت")["error_type"] == "intra_word_omission"
    r_kw = classify_substitution("قطار", "غطار")
    assert r_kw["skill_id"] == "phonetic_emphatics" and r_kw["dialect_alert"] is True, r_kw
    print("[PASS] closed-loop taxonomy & gap detection (6 Arabic dyslexia skills + dialect guard)")


def test_error_codes() -> None:
    """Every diagnosis carries one of the 8 unified codes; error_type / skill_id stay as before."""
    from core.skills import ERROR_CODES, classify_phoneme_result

    assert classify_event({"word": "كتاب", "status": "omitted"})["code"] == "omission"
    assert classify_event({"word": "معه", "status": "hesitation_or_repeat", "gap_phonemes": ""})["code"] == "hesitation"
    sc = classify_event({"word": "العلوم", "status": "hesitation_or_repeat", "gap_phonemes": "k a b aa b"}, prev_word="كتاب")
    assert sc["code"] == "self_correction" and sc["error_type"] == "hesitation_or_self_correction", sc
    rp = classify_event({"word": "كتاب", "status": "hesitation_or_repeat", "gap_phonemes": "k i t aa b"}, prev_word="ذهب")
    assert rp["code"] == "repetition", rp  # the gap repeats the word about to be read
    assert classify_event({"word": "كتاب", "status": "mismatch_or_disfluent", "phonemes": "k a b aa b a"})["code"] == "substitution"
    assert classify_event({"word": "جهاز", "status": "mismatch_or_disfluent", "phonemes": "j aa h z"})["code"] in ERROR_CODES
    assert classify_event({"word": "يعلمون", "status": "mismatch_or_disfluent", "phonemes": "y E m l uu n"})["code"] == "reversal"
    assert classify_event({"word": "المدرسة", "status": "ok"}) is None

    def ph(kind, ops, exp="m a d r a s a", obs="m a d a s a", band="high"):
        return {"kind": kind, "ops": ops, "expected": exp, "observed": obs, "band": band}

    sw = classify_phoneme_result("مسرح", ph("swap", [{"op": "swap", "kind": "consonant", "exp_idx": 2, "obs_idx": 2, "exp": "sr", "obs": "rs"}], exp="m a s r a H", obs="m a r s a H"))
    assert sw["code"] == "reversal" and sw["error_type"] == "letter_transposition", sw
    om = classify_phoneme_result("مدرسة", ph("omission", [{"op": "del", "kind": "consonant", "exp_idx": 3, "obs_idx": 3, "exp": "r", "obs": ""}]))
    assert om["code"] == "omission" and om["error_type"] == "intra_word_omission", om
    ad = classify_phoneme_result("كتاب", ph("addition", [{"op": "ins", "kind": "consonant", "exp_idx": 2, "obs_idx": 2, "exp": "", "obs": "n"}], exp="k i t aa b", obs="k i n t aa b"))
    assert ad["code"] == "insertion", ad
    vw = classify_phoneme_result("كتاب", ph("vowel", [{"op": "sub", "kind": "vowel", "exp_idx": 1, "obs_idx": 1, "exp": "i", "obs": "a"}], exp="k i t aa b", obs="k a t aa b"))
    assert vw["code"] == "substitution" and vw["skill_id"] == "vowel_diacritics", vw
    un = classify_phoneme_result("كتاب", ph("unclear", [], exp="k i t aa b", obs="k i t aa b", band="low"))
    assert un["code"] == "unclear", un
    print("[PASS] unified error codes: omission, hesitation, self_correction, repetition, substitution, reversal, insertion, unclear")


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


def test_selftest_and_summary() -> None:
    """Accuracy self-test comparison and the student summary are pure and honest about small / unreviewed data."""
    from core import letters, summary

    res = letters.demo_selftest_result("st_t", ["ب", "ث", "ص"], ["ث", "ص"], ["خ"])
    cmp_ = res["comparison"]
    assert (cmp_["planned_n"], cmp_["caught"], cmp_["missed"], cmp_["false_alarms"], cmp_["flagged"]) == (3, 2, 1, 1, 3), cmp_
    assert cmp_["recall"] == 0.667 and cmp_["precision"] == 0.667, cmp_
    out = {r["letter"]: r["outcome"] for r in cmp_["rows"]}
    assert out["ب"] == "missed" and out["ث"] == "caught" and out["خ"] == "false_alarm" and out["ر"] == "ok", out
    none = letters.selftest_compare(res["items"], [])
    assert none["recall"] is None and none["false_alarms"] == 3, none
    tot = letters.selftest_totals([{"incomplete": False, "comparison": cmp_}, {"incomplete": True, "comparison": cmp_}])
    assert tot["tests"] == 1 and tot["planned_n"] == 3 and tot["small"] is True, tot
    assert letters.selftest_totals([])["recall"] is None

    probe = letters.demo_history_result("c1", "p1", ["ث", "ص"])
    assert probe["summary"]["correct"] == 18 and probe["summary"]["pending"] == 0, probe["summary"]
    sess = [
        {"id": "p1", "kind": letters.PROBE_KIND, "data_origin": "demo", "created_at": 200, "result": probe},
        {"id": "r1", "kind": "sample", "data_origin": "demo", "created_at": 100, "speaker_group": "adult", "result": {
            "stage": "analyzed", "events": [{"start": 0, "end": 1}] * 10, "diagnostics": [{"confirmed": None, "code": "omission"}, {"confirmed": None, "code": "substitution"}]}},
    ]
    sm = summary.build({"code": "c1"}, sess, [], 300)
    assert sm["level"]["letters"]["correct"] == 18 and sm["level"]["reading"] == {"id": "r1", "ts": 100, "value": 80, "correct": 8, "total": 10, "auto": True}, sm["level"]
    assert {e["code"]: (e["count"], e["auto_count"]) for e in sm["errors"]} == {"substitution": (3, 1), "omission": (1, 1)}, sm["errors"]
    assert sm["plan"]["active"] is None and sm["plan"]["assign_sid"] is None and sm["flags"]["week"] is True, sm["plan"]
    print("[PASS] selftest comparison + student summary (auto-marked, small-sample flag)")


def test_phase2_adaptive_transfer_and_letters() -> None:
    """Phase 2 unit tests: diacritic segmentation/fading, strictly unseen transfer words, letter-probe drills."""
    from core.adapter import compute_adaptive_tokens, segment_arabic_word
    from core.practice import generate_letter_drills, select_transfer_words

    # 1. Diacritic segmentation + mark kinds
    segs = segment_arabic_word("مُدَرِّسٌ")
    kinds = [s["mark_kind"] for s in segs]
    assert kinds == ["damma", "fatha", "shadda", "damma"], segs
    assert segment_arabic_word("كِتَابْ")[0]["mark_kind"] == "kasra"
    assert segment_arabic_word("كِتَابْ")[-1]["mark_kind"] == "sukun"

    # 2. Adaptive diacritic fading from BKT + confirmed errors
    passage = "ذهب سالم إلى المدرسة صباحا وحمل كتاب العلوم"
    pre_diac = "ذَهَبَ سَالِمٌ إِلَى الْمَدْرَسَةِ صَبَاحًا وَحَمَلَ كِتَابَ الْعُلُومِ"
    mastered_bkt = {"vowel_diacritics": 0.90, "visual_dots": 0.88, "phonetic_emphatics": 0.85}
    ad_res = compute_adaptive_tokens(
        passage,
        tracker_states=mastered_bkt,
        confirmed_errors=[{"clean_word": "المدرسة", "focus_letters": ["د"]}],
        pre_diacritized=pre_diac,
    )
    by_raw = {t["raw"]: t for t in ad_res["tokens"]}
    assert by_raw["المدرسة"]["level"] == "full" and by_raw["المدرسة"]["adapted"] == by_raw["المدرسة"]["full"], by_raw["المدرسة"]
    assert by_raw["سالم"]["level"] == "faded" and by_raw["سالم"]["adapted"] == "سالم", by_raw["سالم"]
    assert by_raw["سالم"]["full"] == "سَالِمٌ", "faded words keep full diacritics for click-to-peek"
    assert ad_res["fading_pct"] > 50, ad_res

    # 3. Unseen transfer words: strictly zero overlap with passage (even when passage uses bank words)
    tricky_passage = "ذهب صقر وضفدع وطائر وتفاح إلى المدرسة"
    errs = [{"clean_word": "المدرسة", "skill_id": "phonetic_emphatics", "focus_letters": ["ص", "ض"], "confused_pairs": [["ص", "س"]]}]
    tws = select_transfer_words(errs, passage_text=tricky_passage, primary_skill="phonetic_emphatics", count=3)
    assert len(tws) == 3, tws
    passage_bare = {strip_diacritics(w) for w in tricky_passage.split()}
    assert all(w["target"] not in passage_bare for w in tws), (tws, passage_bare)
    assert all(w["display"] != w["target"] for w in tws), "transfer words must be vocalized"

    # 4. Letter-probe drill generator (visual contrast + vowel contrast + 2 unseen words per letter)
    ld = generate_letter_drills(["ص", "ث"])
    assert ld["kind"] == "letter_drill" and ld["letters"] == ["ص", "ث"], ld
    modes = [it["practice_mode"] for it in ld["items"]]
    assert modes == ["letter_contrast", "letter_vowel", "letter_contrast", "letter_vowel"], modes
    assert all(len(it["letter_options"]) == 3 for it in ld["items"]), ld["items"]
    assert all(len(it["unseen_words"]) == 2 for it in ld["items"]), ld["items"]
    assert len(ld["transfer_words"]) == 3, ld["transfer_words"]
    print("[PASS] phase2: adaptive diacritics, unseen transfer words, letter-probe drills")


if __name__ == "__main__":
    test_tracker()
    test_adapter()
    test_practice_generator()
    test_closed_loop()
    test_error_codes()
    test_classifier_smoke()
    test_selftest_and_summary()
    test_phase2_adaptive_transfer_and_letters()
