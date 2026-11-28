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
    # Final lexical Shadda must NEVER be stripped in medium or low modes (ثُمَّ / أُمٌّ / ظِلٌّ / كُلُّ / مِقَصٌّ)
    from core.adapter import _selective_word
    for gem_w in ("ثُمَّ", "أُمٌّ", "ظِلٌّ", "كُلُّ", "حُبٌّ", "مِقَصٌّ"):
        for mode in ("high", "medium", "low"):
            out_w, _ = _selective_word(gem_w, mode, set(), False)
            assert "\u0651" in out_w, f"Final Shadda stripped on {gem_w} in {mode}: {out_w}"
    print(f"[PASS] adapter (trouble_words + overrides + final Shadda): {res_trouble.display_text}")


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

    with (ROOT / "tests" / "fixtures" / "demo_cases.json").open("r", encoding="utf-8") as fh:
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


def test_arabic_orthography_and_phonology_upgrades() -> None:
    """Peer-reviewed Arabic dyslexia upgrades (Saiegh-Haddad 2007/2018; Taha et al. 2013;
    Friedmann & Haddad-Hanna 2012; Abu-Rabia & Taha 2004; Tibi & Kirby 2018)."""
    from core.practice import (
        analyze_allograph,
        analyze_shadda,
        analyze_sukun,
        analyze_sun_moon,
        analyze_tanween,
        analyze_transposition,
        build_phonological_syllables,
        build_rhyme_puzzle,
        build_syllable_delete,
    )

    # 1. Fixed destructive normalization: ة/ه, ى/ي, Hamza seats, ك/ل, ال<->لا, Tanween-as-Noon
    r_ta = classify_substitution("مدرسة", "مدرسه")
    assert r_ta["skill_id"] == "visual_dots" and ("ة", "ه") in r_ta["confused_pairs"], r_ta
    r_alif = classify_substitution("على", "علي")
    assert r_alif["skill_id"] == "visual_dots" and ("ى", "ي") in r_alif["confused_pairs"], r_alif
    r_hamza = classify_substitution("أحمد", "إحمد")
    assert r_hamza["skill_id"] == "visual_dots" and ("أ", "إ") in r_hamza["confused_pairs"], r_hamza
    r_kl = classify_substitution("كتاب", "لتـاب")
    assert r_kl["skill_id"] == "visual_dots" and ("ك", "ل") in r_kl["confused_pairs"], r_kl
    r_la = classify_substitution("الإسلام", "لاسلام")
    assert r_la["error_type"] == "letter_transposition" and r_la["skill_id"] == "visual_dots", r_la
    r_tan = classify_substitution("قلما", "قلمن")
    assert r_tan["skill_id"] == "vowel_diacritics", r_tan
    r_sun_drop = classify_substitution("الشمس", "اشمس")
    assert r_sun_drop["skill_id"] == "morphological_structure" and "ل" in r_sun_drop["focus_letters"], r_sun_drop

    # 2. Phonological CV/CVC syllabification: Shadda split & Sun-Lam assimilation (Saiegh-Haddad 2007; Tibi & Kirby 2018)
    assert build_phonological_syllables("سَلَّمَ", "سلم") == ["سَلْ", "لَ", "مَ"]
    assert build_phonological_syllables("تُفَّاحٌ", "تفاح") == ["تُفْ", "فَا", "حٌ"]
    assert build_phonological_syllables("مُدَرِّسٌ", "مدرس") == ["مُ", "دَرْ", "رِ", "سٌ"]
    assert build_phonological_syllables("الشَّمْسُ", "الشمس") == ["أَشْ", "شَمْ", "سُ"]
    assert build_phonological_syllables("الْمَدْرَسَةِ", "المدرسة") == ["أَلْ", "مَدْ", "رَ", "سَ", "ةِ"]

    # Sun-Lam orthographic syllable_chunks fuses silent ال with the Sun syllable
    sun_segs, sun_chips = build_word_segments("الشَّمْسُ", "الشمس")
    assert strip_diacritics("".join(s["text"] for s in sun_segs)) == "الشمس" and sun_segs[0]["lam_type"] == "sun", sun_segs
    assert sun_chips[0].startswith("الش\u0651") and len(sun_chips) == 2, sun_chips

    # 3. Specialized Arabic analyzers (positive orthographic mapping — never emits misspelled non-words!)
    sm_sun = analyze_sun_moon("الشَّمْسُ", "الشمس", ["أَشْ", "شَمْ", "سُ"])
    sm_moon = analyze_sun_moon("الْمَدْرَسَةِ", "المدرسة", ["أَلْ", "مَدْ", "رَ", "سَ", "ةِ"])
    assert sm_sun and sm_sun["lam_type"] == "sun" and sm_moon and sm_moon["lam_type"] == "moon"

    sh = analyze_shadda("سَلَّمَ", "سلم", ["سَلْ", "لَ", "مَ"])
    assert sh and sh["letter"] == "ل" and sh["split_pair"] == ["لْ", "لَ"], sh

    sk = analyze_sukun("الْمَدْرَسَةِ", "المدرسة")
    assert sk and sk["closed_syllable"] == "مَدْ", sk

    tw_fath = analyze_tanween("قَلَمًا", "قلما")
    tw_noon = analyze_tanween("بُسْتَان", "بستان")
    assert tw_fath and tw_fath["is_tanween"] is True and tw_fath["choice_answer"] == "tanween"
    assert "قلمن" not in str(tw_fath), "must never emit misspelled non-word"
    assert tw_noon and tw_noon["is_tanween"] is False and tw_noon["choice_answer"] == "noon"

    ag_ha = analyze_allograph("مهرجان", preferred_letter="ه")
    ag_dal = analyze_allograph("مدرسة", preferred_letter="د")
    assert ag_ha and ag_ha["form"] == "medial" and ag_ha["contextual"] == "ـهـ" and len(ag_ha["options"]) == 3
    assert ag_dal and ag_dal["is_non_connector"] is True

    tr = analyze_transposition("يَعْلَمُونَ", "يعلمون", ["ل", "م"], [("ل", "م")])
    assert tr and tr["correct_seq"] == ["ل", "م"] and tr["prefix_display"] == "يَعْـ", tr

    sd = build_syllable_delete(["أَلْ", "مَدْ", "رَ", "سَ", "ةِ"], "المدرسة")
    assert sd and sd["remove_chunk"] == "الْـ" and sd["remainder"] == "مَدْرَسَةِ" and len(sd["options"]) == 3, sd
    assert all("ْْ" not in o for o in sd["options"]), sd["options"]

    rh = build_rhyme_puzzle("قلما")
    assert rh and rh["odd_word"] == "سَمَكٌ" and len(rh["options"]) == 3, rh

    print("[PASS] peer-reviewed Arabic orthography & phonology upgrades (normalization, Shadda, Sun/Moon, Tanween, Allographs, LPD, PA)")


def test_curriculum_library_and_banks() -> None:
    """Verify the 18-passage research-leveled Arabic library and expanded practice/rhyme banks."""
    import tempfile
    import os
    from core.curriculum import CURRICULUM_LEVELS, LEVELED_TEXTS, extract_curriculum_diacritic_map
    from core.practice import RHYME_FAMILIES, TRANSFER_BANK_BY_LETTER, TRANSFER_BANK_BY_SKILL
    from core.storage import Store

    assert len(LEVELED_TEXTS) == 18, len(LEVELED_TEXTS)
    levels_present = {t["level"] for t in LEVELED_TEXTS}
    assert set(CURRICULUM_LEVELS).issubset(levels_present), levels_present

    # Strict 100% alignment between bare `body` and verified `tashkeel` on every passage
    for t in LEVELED_TEXTS:
        rw = t["body"].split()
        dw = t["tashkeel"].split()
        assert len(rw) == len(dw), (t["code"], len(rw), len(dw))
        assert strip_diacritics(t["tashkeel"]) == t["body"], (t["code"], strip_diacritics(t["tashkeel"]), t["body"])
        assert t.get("source"), f"missing provenance source on {t['code']}"
        if t["code"].startswith(("g1_", "g2_", "g3_", "g4_")):
            assert "BAREC" in t["source"], f"classroom passage must cite BAREC source: {t['code']}"
        if t["code"] == "g1_03":
            assert "تَفَضَّلْ يا سَعيدُ" in t["tashkeel"], "g1_03 dialogue must include teacher reply between Said's turns"
        if t["code"].startswith("g1_"):
            assert 22 <= len(rw) <= 50, f"Grade 1 length check failed on {t['code']}: {len(rw)} words"
        if t["code"].startswith("g2_"):
            assert 28 <= len(rw) <= 62, f"Grade 2 length check failed on {t['code']}: {len(rw)} words"
        if t["code"].startswith("g3_"):
            assert 30 <= len(rw) <= 72, f"Grade 3 length check failed on {t['code']}: {len(rw)} words"
        if t["code"].startswith("g4_"):
            assert 45 <= len(rw) <= 95, f"Grade 4 length check failed on {t['code']}: {len(rw)} words"
        if t["code"].startswith("nw_"):
            assert len(rw) == 20, f"EGRA Nonword card must have 20 items: {t['code']} has {len(rw)}"
            assert not any(m in t["tashkeel"] for m in ("\u064B", "\u064C", "\u064D")), f"no tanween clutter in {t['code']}"
            for bad in ("شمار", "طروس", "بطروس", "مردوش", "كتاف"):
                assert bad not in t["body"], f"real word leaked into {t['code']}: {bad}"

    # Expanded banks check
    unique_transfer = {w for v in TRANSFER_BANK_BY_SKILL.values() for w, _ in v}
    assert len(unique_transfer) >= 140 and all(len(v) == 24 for v in TRANSFER_BANK_BY_SKILL.values()), len(unique_transfer)
    assert len(TRANSFER_BANK_BY_LETTER) == 30 and sum(len(v) for v in TRANSFER_BANK_BY_LETTER.values()) >= 240
    assert len(RHYME_FAMILIES) == 42
    assert len(extract_curriculum_diacritic_map()) >= 220

    # Verify SQLite Store._seed_texts() seeds all 18 passages with tashkeel & levels cleanly
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as td:
        prev = os.environ.get("DYSLEXIA_DATA_DIR")
        os.environ["DYSLEXIA_DATA_DIR"] = td
        try:
            st = Store("real")
            rows = st.texts()
            assert len(rows) == 18, len(rows)
            assert all(r["tashkeel"] for r in rows), "every seeded passage must have verified tashkeel"
            assert rows[0]["body"].startswith("ذهب سالم إلى المدرسة"), rows[0]
            st.db.close()
        finally:
            if prev is None:
                os.environ.pop("DYSLEXIA_DATA_DIR", None)
            else:
                os.environ["DYSLEXIA_DATA_DIR"] = prev

    print(f"[PASS] curriculum & banks: {len(LEVELED_TEXTS)} leveled passages, {len(unique_transfer)} transfer words, {len(RHYME_FAMILIES)} rhyme families")


def test_phase2_comprehension_sight_hamza_taha() -> None:
    """Verify EGRA literal comprehension pairs, 36 Arabic sight words, Hamza seat & Ta-Marbuta/Ha analyzers."""
    from core.curriculum import HIGH_FREQ_SIGHT_WORDS, LEVELED_TEXTS, comprehension_for_body
    from core.practice import (
        SIGHT_WORDS_BANK,
        analyze_hamza_seat,
        analyze_ta_ha,
        generate_sight_word_practice,
        is_sight_word,
        select_transfer_words,
    )

    # 1. EGRA literal comprehension questions: 2 per narrative/informational passage (16), [] for 2 nonword cards
    narrative = [t for t in LEVELED_TEXTS if not t["code"].startswith("nw_")]
    nonwords = [t for t in LEVELED_TEXTS if t["code"].startswith("nw_")]
    assert len(narrative) == 16 and len(nonwords) == 2
    for t in narrative:
        qs = t["comprehension"]
        assert len(qs) == 2, (t["code"], qs)
        for q in qs:
            assert q["q"].endswith("؟") and strip_diacritics(q["q"]) != q["q"], (t["code"], q)
            assert len(q["options"]) == 3 and all(strip_diacritics(o) != o for o in q["options"]), (t["code"], q)
            assert q["answer"] in (0, 1, 2), (t["code"], q)
        looked = comprehension_for_body(t["body"])
        assert len(looked) == 2 and looked == qs, (t["code"], looked)
        # Also matches vocalized text cleanly
        assert len(comprehension_for_body(t["tashkeel"])) == 2
    for t in nonwords:
        assert t["comprehension"] == [] and comprehension_for_body(t["body"]) == [], t["code"]
    assert comprehension_for_body("نص غير موجود") == []

    # 2. High-frequency Arabic sight words (36 vocalized words) integrated in curriculum & practice
    assert len(HIGH_FREQ_SIGHT_WORDS) == 36 and SIGHT_WORDS_BANK == HIGH_FREQ_SIGHT_WORDS
    assert all(strip_diacritics(w) != w for w in HIGH_FREQ_SIGHT_WORDS), "all sight words must be vocalized"
    assert is_sight_word("عَلَى") and is_sight_word("إلى") and is_sight_word("الذي") and not is_sight_word("كتاب")
    sw_items = generate_sight_word_practice(["إلى", "على", "هذا", "هذه"], count=4)
    assert len(sw_items) == 4 and all(it["is_sight_word"] for it in sw_items), sw_items
    assert sw_items[0]["target_display"] == "إِلَى" and sw_items[0]["hamza_info"] is not None, sw_items[0]
    assert sw_items[3]["target_display"] == "هَذِهِ" and sw_items[3]["ta_ha_info"] is not None, sw_items[3]
    sw_tws = select_transfer_words(
        [{"clean_word": "إلى", "skill_id": "fluency_hesitation", "focus_letters": []}],
        passage_text="ذهب سالم إلى المدرسة",
        primary_skill="fluency_hesitation",
        count=3,
    )
    assert len(sw_tws) == 3 and any(is_sight_word(w["target"]) for w in sw_tws), sw_tws

    # 3. Dedicated Hamza Seat analyzer across all 6 Hamza forms (أ إ آ ؤ ئ ء)
    hamza_cases = [
        ("أَحْمَدُ", "أحمد", "أ", "", "حْمَدُ"),
        ("إِلَى", "إلى", "إ", "", "لَى"),
        ("آدَمُ", "آدم", "آ", "", "دَمُ"),
        ("رُؤْيَةٌ", "رؤية", "ؤ", "رُ", "يَةٌ"),
        ("شَاطِئِ", "شاطئ", "ئ", "شَاطِـ", ""),
        ("بِئْرٌ", "بئر", "ئ", "بِـ", "ـرٌ"),
        ("ضَوْءِ", "ضوء", "ء", "ضَوْ", ""),
    ]
    for disp, bare, expected_ch, exp_pre, exp_suf in hamza_cases:
        hz = analyze_hamza_seat(disp, bare)
        assert hz is not None and hz["target_hamza"] == expected_ch and hz["correct_option"] == expected_ch, (bare, hz)
        assert hz["prefix_display"] == exp_pre and hz["suffix_display"] == exp_suf, (bare, hz)
        assert len(hz["options"]) == 3 and expected_ch in hz["options"] and len(set(hz["options"])) == 3, (bare, hz)
        assert hz["cue_ar"] and hz["seat_label_ar"], (bare, hz)
    assert analyze_hamza_seat("كِتَابٌ", "كتاب") is None

    # 4. Dedicated Taa Marbuta / Taa Maftuha / Haa analyzer (ة / ت / ه, len >= 3)
    ta_cases = [
        ("مَدْرَسَة", "مدرسة", "ة", "مَدْرَسَـ", "مَدْرَسَـ[؟]"),
        ("شَجَرَةٌ", "شجرة", "ة", "شَجَرَ", "شَجَرَ[؟]"),
        ("بَيْتٌ", "بيت", "ت", "بَيْـ", "بَيْـ[؟]"),
        ("وَجْهٌ", "وجه", "ه", "وَجْـ", "وَجْـ[؟]"),
        ("صَدِيقُهُ", "صديقه", "ه", "صَدِيقُـ", "صَدِيقُـ[؟]"),
    ]
    for disp, bare, expected_end, exp_pre, exp_mask in ta_cases:
        th = analyze_ta_ha(disp, bare)
        assert th is not None and th["target_ending"] == expected_end and th["correct_option"] == expected_end, (bare, th)
        assert th["prefix_display"] == exp_pre and th["masked_display"] == exp_mask, (bare, th)
        assert th["options"] == ["ة", "ت", "ه"] and th["cue_ar"], (bare, th)
    assert analyze_ta_ha("لَهُ", "له") is None  # len < 3
    assert analyze_ta_ha("كِتَابٌ", "كتاب") is None

    # 5. build_practice_items attaches hamza_info & ta_ha_info cleanly
    ad = TextAdapter()
    p_items = build_practice_items(
        [
            classify_substitution("شاطئ", "شاطء") | {"word": "شاطئ"},
            classify_substitution("مدرسة", "مدرسه") | {"word": "مدرسة"},
        ],
        passage_text="ذهب سالم إلى شاطئ البحر قرب مدرسة جميلة",
        diacritize_word_fn=lambda w: ad.diacritize_word(w),
    )
    assert len(p_items) == 2
    assert p_items[0]["hamza_info"] is not None and p_items[0]["hamza_info"]["target_hamza"] == "ئ", p_items[0]
    assert p_items[1]["ta_ha_info"] is not None and p_items[1]["ta_ha_info"]["target_ending"] == "ة", p_items[1]
    print("[PASS] phase2 EGRA comprehension (16x2), 36 sight words, Hamza seat (6 forms), Ta-Marbuta/Ha boards")


def test_curriculum_audit_fixes():
    import re
    from core.adapter import TextAdapter, compute_adaptive_tokens, strip_diacritics
    from core.curriculum import LEVELED_TEXTS
    from core.practice import (
        RHYME_FAMILIES,
        analyze_allograph,
        analyze_sukun,
        analyze_tanween,
        build_phonological_syllables,
        build_syllable_delete,
        generate_letter_drills,
    )

    ad = TextAdapter()
    # 1. No impossible mid-word Tanween on يعلمون, and سلم preserves Shadda
    assert ad.diacritize_word("يعلمون") == "يَعْلَمُونَ", ad.diacritize_word("يعلمون")
    assert "ّ" in ad.diacritize_word("سلم"), ad.diacritize_word("سلم")

    # 2. Sukun distractors NEVER produce invalid vowel+Alif (مِا / هُا / أُا)
    for w, disp in [("مصباح", "مِصْبَاحٌ"), ("هدهد", "هُدْهُدٌ"), ("أخته", "أُخْتُهُ"), ("يعلمون", "يَعْلَمُونَ")]:
        sk = analyze_sukun(disp, w)
        assert sk is not None
        assert not any(re.search(r"[\u064F\u0650]ا", opt) for opt in sk["options"]), (w, sk["options"])

    # 3. Phonological syllabification: Hamza Wasl after proclitics + geminate after long vowel never start with Sukun
    assert build_phonological_syllables("وَاشْتَدَّ", "واشتد") == ["وَشْ", "تَدْ", "دَ"]
    assert build_phonological_syllables("فَاصْطَحَبَ", "فاصطحب") == ["فَصْ", "طَ", "حَ", "بَ"]
    assert build_phonological_syllables("حَادٍّ", "حاد") == ["حَادْ", "دٍ"]

    # 4. Tanween vs real Noon rejects definite nouns and verbs, accepts genuine indefinite nouns
    assert analyze_tanween("الْبُسْتَانِ", "البستان") is None
    assert analyze_tanween("يَعْلَمُونَ", "يعلمون") is None
    assert analyze_tanween("بُسْتَانَ", "بستان")["choice_answer"] == "noon"
    assert analyze_tanween("قَلَمًا", "قلما")["choice_answer"] == "tanween"

    # 5. Allograph tests positional forms of the SAME letter (not unrelated letters)
    al = analyze_allograph("المدرسة", preferred_letter="م")
    assert al is not None and all("م" in opt for opt in al["options"]), al["options"]

    # 6. Syllable deletion skips Sun-Lam and renders Moon-Lam with الْـ (not أَلْ)
    assert build_syllable_delete(["أَشْ", "شَمْ", "سُ"], "الشمس") is None
    sd_moon = build_syllable_delete(["أَلْ", "قَ", "مَ", "رُ"], "القمر")
    assert sd_moon is not None and sd_moon["remove_chunk"] == "الْـ", sd_moon

    # 7. Rhyme families: odd word never shares final letter with rhyme pair, and pair shares last 2 chars
    for _, (r1, r2, odd) in RHYME_FAMILIES:
        b1, b2, bo = strip_diacritics(r1), strip_diacritics(r2), strip_diacritics(odd)
        assert b1[-1] == b2[-1] and b1[-1] != bo[-1], (r1, r2, odd)
        assert b1[-2:] == b2[-2:], (r1, r2, odd)

    # 8. Letter drills cycle Fatha/Damma/Kasra and include audio anchor words
    ld = generate_letter_drills(["ص", "ض", "ب", "ق"])
    vowel_items = [it for it in ld["items"] if it["practice_mode"] == "letter_vowel"]
    marks = {it["target_display"][1] for it in vowel_items}
    assert len(marks) == 3 and all(it.get("audio_cue_text") for it in vowel_items), vowel_items

    # 9. Pseudoword card nw_02 is 100% end-vocalized, and force_full=True prevents fading
    nw2 = next(t for t in LEVELED_TEXTS if t["code"] == "nw_02")
    for tok in nw2["tashkeel"].split():
        assert tok[-1] in "\u064B\u064C\u064D\u064E\u064F\u0650\u0652", f"missing end mark on {tok}"
    nonword_toks = compute_adaptive_tokens(nw2["body"], pre_diacritized=nw2["tashkeel"], force_full=True)
    assert nonword_toks["fading_pct"] == 0 and nonword_toks["faded_count"] == 0
    print("[PASS] curriculum & methodology audit fixes (12/12 verified)")


if __name__ == "__main__":
    test_tracker()
    test_adapter()
    test_practice_generator()
    test_closed_loop()
    test_error_codes()
    test_classifier_smoke()
    test_selftest_and_summary()
    test_phase2_adaptive_transfer_and_letters()
    test_arabic_orthography_and_phonology_upgrades()
    test_curriculum_library_and_banks()
    test_phase2_comprehension_sight_hamza_taha()
    test_curriculum_audit_fixes()
