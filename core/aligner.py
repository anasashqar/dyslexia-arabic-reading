"""Three-stage Arabic oral reading analyzer (Forced Alignment + Silero VAD + Phoneme ASR).

Designed to run identically in Colab (GPU batch experiments) and cloud inference
backends (Hugging Face Docker Space / local CPU). Separates display text from undiacritized alignment text,
trims boundary silence to prevent final-word duration artifacts, and extracts tabular
features suitable for training a fusion classifier on child reading data.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any, Dict, List, Optional, Sequence, Tuple

from core.adapter import strip_diacritics


def snap_word_play_windows(
    events: List[Dict[str, Any]],
    vad_segments: Optional[Sequence[Tuple[float, float]]] = None,
    pad_start: float = 0.04,
    pad_end: float = 0.12,
    audio_duration: Optional[float] = None,
) -> List[Tuple[float, float]]:
    """Compute accurate, strictly non-overlapping `[play_start, play_end]` clips for aligned words.

    1. Snaps raw CTC word spans to overlapping Silero VAD speech energy bounds so word endings
       are never cut off and onsets never drift into preceding silence/speech.
    2. Applies safe padding (`-pad_start`, `+pad_end`), strictly clamped at adjacent word midpoints
       so `word[i].play_end <= word[i+1].play_start` (zero bleed into neighbours).
    3. Mutates each event dict with `play_start`, `play_end`, and `has_vad_speech` (when VAD is given).
    """
    n = len(events)
    if n == 0:
        return []

    segs = [(float(a), float(b)) for a, b in vad_segments] if vad_segments else []

    # Step 1: establish base span per word (union of MMS and phoneme bounds, kept ordered)
    raw_spans: List[Tuple[float, float]] = []
    for ev in events:
        s0 = float(ev.get("start", 0.0))
        s1 = max(s0, float(ev.get("end", s0)))
        p0, p1 = ev.get("ph_start"), ev.get("ph_end")
        a = min(s0, float(p0)) if p0 is not None else s0
        b = max(s1, float(p1)) if p1 is not None else s1
        raw_spans.append((max(0.0, a), max(a, b)))

    # Step 2: compute midpoint guardrails between adjacent words
    left_bounds: List[float] = [0.0] * n
    right_bounds: List[float] = [float("inf")] * n
    for i in range(n - 1):
        prev_end = raw_spans[i][1]
        next_start = raw_spans[i + 1][0]
        mid = 0.5 * (prev_end + next_start) if next_start >= prev_end else prev_end
        right_bounds[i] = mid
        left_bounds[i + 1] = mid
    if audio_duration is not None and audio_duration > 0:
        right_bounds[-1] = float(audio_duration)

    # Step 3: snap to VAD speech bounds inside the word's own corridor, then apply clamped padding
    windows: List[Tuple[float, float]] = []
    for i, (a, b) in enumerate(raw_spans):
        lb = left_bounds[i]
        rb = right_bounds[i]
        has_vad = False
        snapped_a, snapped_b = a, b
        if segs:
            # VAD segments overlapping this word (within its corridor [lb, rb])
            matching = []
            for vs, ve in segs:
                ov = min(b + 0.08, ve) - max(a - 0.08, vs)
                if ov > 0.02:
                    matching.append((vs, ve))
            if matching:
                has_vad = True
                # Expand to capture the word's own VAD onset/tail, strictly inside [lb, rb]
                vad_s = max(lb, min(vs for vs, _ in matching))
                vad_e = min(rb, max(ve for _, ve in matching))
                snapped_a = min(a, vad_s) if vad_s <= b else a
                snapped_b = max(b, vad_e) if vad_e >= a else b
            events[i]["has_vad_speech"] = has_vad

        ps = max(0.0, lb, snapped_a - pad_start)
        pe = min(rb, snapped_b + pad_end)
        if windows and ps < windows[-1][1]:
            ps = windows[-1][1]
        if pe <= ps:
            pe = min(rb, max(b, ps + 0.05))
            if pe < ps:
                pe = ps
        ps_r, pe_r = round(ps, 3), round(pe, 3)
        events[i]["play_start"] = ps_r
        events[i]["play_end"] = pe_r
        windows.append((ps_r, pe_r))
    return windows


@dataclass
class WordEvent:
    """Aligned word diagnostics and acoustic-temporal features."""

    index: int
    word: str
    start: float
    end: float
    duration: float
    rel_duration: float
    score: float
    pre_gap: float
    pre_gap_has_speech: bool
    post_gap: float
    post_gap_has_speech: bool
    status: str  # ok | omitted | mismatch_or_disfluent | hesitation_or_repeat
    flags: List[str]
    phonemes: str = ""
    gap_phonemes: str = ""
    vocalized: str = ""
    ph: Optional[Dict[str, Any]] = None  # phoneme-level analysis (core.phonetics), None if unavailable
    ph_start: Optional[float] = None  # word boundaries from the phoneme model (comparison with MMS)
    ph_end: Optional[float] = None


class ReadingAligner:
    """Lazy-loading multi-model reading analyzer."""

    def __init__(self, score_threshold: float = -0.45, omit_threshold: float = -1.50, gap_threshold: float = 0.30) -> None:
        self.score_threshold = score_threshold
        self.omit_threshold = omit_threshold
        self.gap_threshold = gap_threshold
        self._device: Optional[str] = None
        self._dtype = None
        self._align_model = None
        self._align_tok = None
        self._vad_model = None
        self._get_speech_timestamps = None
        self._ph_proc = None
        self._ph_model = None

    def load_models(self) -> None:
        """Load alignment, VAD, and Arabic phoneme models once into memory."""
        if self._align_model is not None:
            return
        import torch
        from ctc_forced_aligner import load_alignment_model
        from transformers import AutoModelForCTC, AutoProcessor

        self._device = "cuda" if torch.cuda.is_available() else "cpu"
        self._dtype = torch.float16 if self._device == "cuda" else torch.float32

        self._align_model, self._align_tok = load_alignment_model(self._device, dtype=self._dtype)
        self._vad_model, vad_utils = torch.hub.load("snakers4/silero-vad", "silero_vad", trust_repo=True)
        self._get_speech_timestamps = vad_utils[0]

        import os

        # NABRAH_PH_MODEL: HF id or local path of a child-adapted phoneme model (same vocabulary); default = base
        ph_id = os.environ.get("NABRAH_PH_MODEL") or "MostafaMaroof/wav2vec2-arabic-phoneme-asr"
        self._ph_proc = AutoProcessor.from_pretrained(ph_id)
        self._ph_model = AutoModelForCTC.from_pretrained(ph_id, torch_dtype=torch.float32).to(self._device).eval()

    def _decode_phonemes(self, seg_audio) -> str:
        import torch

        if len(seg_audio) < 1600:  # < 0.10s
            return ""
        inp = self._ph_proc(seg_audio, sampling_rate=16000, return_tensors="pt").input_values.to(self._device)
        with torch.no_grad():
            logits = self._ph_model(inp).logits
        return self._ph_proc.batch_decode(torch.argmax(logits, dim=-1))[0].strip()

    def _phoneme_logits(self, audio_np, sr: int = 16000):
        """Phoneme-model logits for the whole recording in one pass (20s chunks), 20ms per frame."""
        import numpy as np
        import torch

        chunk = 20 * sr
        outs = []
        for s0 in range(0, len(audio_np), chunk):
            seg = audio_np[s0 : s0 + chunk]
            if len(seg) < 800:
                break
            inp = self._ph_proc(seg, sampling_rate=sr, return_tensors="pt").input_values.to(self._device)
            with torch.no_grad():
                outs.append(self._ph_model(inp).logits[0].float().cpu().numpy())
        return np.concatenate(outs, axis=0) if outs else np.zeros((0, len(self._ph_id2tok())))

    def _ph_id2tok(self):
        return {i: t for t, i in self._ph_proc.tokenizer.get_vocab().items()}

    def _trim_edges(self, audio_np, sr: int = 16000):
        """Trim leading/trailing silence using Silero VAD (0.08s safety pad)."""
        import torch

        segs = self._get_speech_timestamps(torch.from_numpy(audio_np), self._vad_model, sampling_rate=sr)
        if not segs:
            return audio_np, 0.0
        pad = int(0.08 * sr)
        start_idx = max(0, int(segs[0]["start"]) - pad)
        end_idx = min(len(audio_np), int(segs[-1]["end"]) + pad)
        return audio_np[start_idx:end_idx], start_idx / sr

    def analyze(
        self,
        audio_path: str,
        reference_text: str,
        vocalized_text: Optional[str] = None,
        tashkeel_source: str = "teacher",
        task: str = "reading",
    ) -> Dict[str, Any]:
        """Analyze one 16kHz mono WAV recording against its reference Arabic passage.

        `vocalized_text` (same words, with diacritics) enables vowel-level analysis; `tashkeel_source`
        is "teacher" (reviewed), "auto" (diacritizer) or "none".
        `task="letters"`: letter-sound grid (each "word" is one letter + fatha): the final vowel is scored,
        and the phoneme model's own boundaries are used for the word window (MMS has no vowel to anchor on).
        """
        strict = task == "letters"
        import numpy as np
        import soundfile as sf
        import torch
        from ctc_forced_aligner import (
            generate_emissions,
            get_alignments,
            get_spans,
            postprocess_results,
            preprocess_text,
        )

        clean_ref = strip_diacritics(reference_text).strip()
        if not clean_ref:
            raise ValueError("النص المرجعي فارغ")

        self.load_models()
        raw_np, sr = sf.read(audio_path, dtype="float32")
        if sr != 16000:
            raise ValueError(f"Expected 16kHz audio, got {sr}Hz for {audio_path}")
        if getattr(raw_np, "ndim", 1) > 1:
            raw_np = raw_np.mean(axis=1)
        if len(raw_np) < int(0.35 * sr):
            raise ValueError("التسجيل قصير جداً؛ اقرأ الجملة بصوت مسموع ثم أوقف التسجيل")
        if float(np.max(np.abs(raw_np))) < 1e-4:
            raise ValueError("لم يُلتقط صوت من الميكروفون؛ تأكد من إلغاء الكتم وأعد المحاولة")

        trimmed_np, offset_sec = self._trim_edges(raw_np, sr=sr)
        if len(trimmed_np) < int(0.35 * sr):
            trimmed_np, offset_sec = raw_np, 0.0
        wave = torch.from_numpy(trimmed_np).to(dtype=self._align_model.dtype, device=self._align_model.device)

        tokens_starred, text_starred = preprocess_text(clean_ref, romanize=True, language="ara")
        emissions, stride = generate_emissions(self._align_model, wave, batch_size=16)
        segments, scores, blank = get_alignments(emissions, tokens_starred, self._align_tok)
        spans = get_spans(tokens_starred, segments, blank)
        words = postprocess_results(text_starred, spans, stride, scores)

        # Shift timestamps back to original audio timeline for exact UI playback
        for w in words:
            w["start"] += offset_sec
            w["end"] += offset_sec

        durs = [(w["end"] - w["start"]) / max(len(w["text"]), 1) for w in words if w["score"] >= self.score_threshold]
        char_rate = (sum(durs) / len(durs)) if durs else 0.07

        # ---- phoneme-level analysis (axis B): one pass of the phoneme model over the whole recording
        voc_words = self._vocalized_words(reference_text, vocalized_text, len(words))
        if voc_words is None:
            voc_words = [w["text"] for w in words]
            tashkeel_source = "none"
        ph_lp = None
        ph_spans: List[Any] = [None] * len(words)
        try:
            from core.phonetics import align_passage, class_logprobs

            ph_lp = class_logprobs(self._phoneme_logits(raw_np, sr), self._ph_id2tok())
            ph_spans = align_passage(ph_lp, voc_words, strict_final_vowel=strict)
        except Exception as exc:  # phoneme analysis must never break the MMS path
            print(f"[aligner] phoneme analysis unavailable: {exc}")
            ph_lp = None

        events: List[WordEvent] = []
        n_words = len(words)
        for idx, w in enumerate(words):
            dur = w["end"] - w["start"]
            rel_dur = dur / max(len(w["text"]) * char_rate, 0.05)

            pre_gap = (w["start"] - words[idx - 1]["end"]) if idx > 0 else 0.0
            post_gap = (words[idx + 1]["start"] - w["end"]) if idx + 1 < n_words else 0.0
            prev_omitted = idx > 0 and words[idx - 1]["score"] <= self.omit_threshold

            pre_has_speech = False
            gap_ph = ""
            if idx > 0 and pre_gap > self.gap_threshold:
                g_slice = raw_np[int(words[idx - 1]["end"] * sr) : int(w["start"] * sr)]
                speech_segs = self._get_speech_timestamps(torch.from_numpy(g_slice), self._vad_model, sampling_rate=sr)
                pre_has_speech = bool(speech_segs)
                if pre_has_speech:
                    gap_ph = self._decode_phonemes(g_slice)

            post_has_speech = False
            if idx + 1 < n_words and post_gap > self.gap_threshold:
                pg_slice = raw_np[int(w["end"] * sr) : int(words[idx + 1]["start"] * sr)]
                post_has_speech = bool(self._get_speech_timestamps(torch.from_numpy(pg_slice), self._vad_model, sampling_rate=sr))

            flags: List[str] = []
            if w["score"] <= self.omit_threshold:
                status = "omitted"
                flags.append("omitted")
            elif w["score"] < self.score_threshold:
                status = "mismatch_or_disfluent"
                flags.append("low_alignment_score")
            elif rel_dur > 1.75 and idx < n_words - 1:
                status = "hesitation_or_repeat"
                flags.append("prolonged_or_stuttered")
            elif pre_gap > self.gap_threshold and (pre_has_speech or not prev_omitted):
                status = "hesitation_or_repeat"
                flags.append("pre_gap_speech" if pre_has_speech else "pre_gap_silence")
            else:
                status = "ok"

            word_ph = ""
            ph_res = None
            if ph_lp is not None and len(ph_lp):
                from core.phonetics import analyze_word_lp

                # window = union of MMS and phoneme-model boundaries + margin: MMS onsets run ~0.1-0.2s late
                # (word-initial consonants fell outside). Free-edge alignment absorbs neighbouring phonemes.
                sp = ph_spans[idx] if idx < len(ph_spans) else None
                t0 = min(w["start"], sp[0] * 0.02) if sp else w["start"]
                t1 = max(w["end"], (sp[1] + 1) * 0.02) if sp else w["end"]
                if strict and sp:
                    t0, t1 = sp[0] * 0.02, (sp[1] + 1) * 0.02
                f0 = max(0, int((t0 - 0.15) * 50))
                f1 = min(len(ph_lp), int((t1 + 0.15) * 50) + 1)
                try:
                    r = analyze_word_lp(ph_lp[f0:f1], voc_words[idx], tashkeel_source=tashkeel_source, strict_final_vowel=strict)
                except Exception as exc:
                    print(f"[aligner] phoneme analysis failed on word {idx}: {exc}")
                    r = None
                if r is not None:
                    ph_res = r.as_dict()
                    ph_res["tashkeel_source"] = tashkeel_source
                    from core.phonetics import lenient_indices

                    # word-body pronunciation quality (article lam / hamzat al-wasl left out); calibrated on
                    # children (ASMDD) in core.refine
                    skip = set(lenient_indices(voc_words[idx], r.expected))
                    g = [v for k, v in enumerate(r.gop) if v is not None and k not in skip]
                    ph_res["gop_mean"] = round(sum(g) / len(g), 3) if g else None
                    ph_res["gop_body_min"] = round(min(g), 3) if g else None
                    for o in ph_res.get("ops") or []:
                        if o.get("exp_idx", -1) in skip:
                            o["lenient"] = True
                    word_ph = ph_res["observed"]
                    if r.kind != "ok" and status == "ok":
                        status = "mismatch_or_disfluent"
                        flags.append(f"phoneme_{r.kind}")
            elif "low_alignment_score" in flags or "prolonged_or_stuttered" in flags:
                s_i = max(0, int((w["start"] - 0.05) * sr))
                e_i = min(len(raw_np), int((w["end"] + 0.05) * sr))
                word_ph = self._decode_phonemes(raw_np[s_i:e_i])
            span = ph_spans[idx] if idx < len(ph_spans) else None

            events.append(
                WordEvent(
                    index=idx,
                    word=w["text"],
                    start=round(w["start"], 3),
                    end=round(w["end"], 3),
                    duration=round(dur, 3),
                    rel_duration=round(rel_dur, 3),
                    score=round(float(w["score"]), 4),
                    pre_gap=round(pre_gap, 3),
                    pre_gap_has_speech=pre_has_speech,
                    post_gap=round(post_gap, 3),
                    post_gap_has_speech=post_has_speech,
                    status=status,
                    flags=flags,
                    phonemes=word_ph,
                    gap_phonemes=gap_ph,
                    vocalized=voc_words[idx],
                    ph=ph_res,
                    ph_start=round(span[0] * 0.02, 3) if span else None,
                    ph_end=round((span[1] + 1) * 0.02, 3) if span else None,
                )
            )

        ev_dicts = [asdict(e) for e in events]

        # Extract Silero VAD speech segments on original timeline (used for reading word snapping & letters coverage)
        speech_segments = None
        vad_pairs: Optional[List[Tuple[float, float]]] = None
        try:
            vad_kwargs: Dict[str, Any] = {"return_seconds": True}
            if strict:
                from core.letters import LETTER_VAD

                vad_kwargs.update(LETTER_VAD)
            segs = self._get_speech_timestamps(torch.from_numpy(raw_np), self._vad_model, sampling_rate=sr, **vad_kwargs)
            vad_pairs = [(round(float(g["start"]), 3), round(float(g["end"]), 3)) for g in segs]
            if strict:
                speech_segments = [[a, b] for a, b in vad_pairs]
        except Exception as exc:
            print(f"[aligner] speech segments unavailable: {exc}")

        if not strict:
            snap_word_play_windows(ev_dicts, vad_pairs, audio_duration=len(raw_np) / sr)

        refined: Dict[str, Any] = {}
        if not strict:  # recording-level rules (speaker pattern, adaptive pause, phoneme-clean guard): reading only
            from core.refine import refine_events

            refined = refine_events(ev_dicts, base_gap=self.gap_threshold)

        total_time = max((words[-1]["end"] - words[0]["start"]), 0.1) if words else 0.1
        correct_words = sum(1 for e in ev_dicts if e["status"] == "ok")
        wcpm = round((correct_words / total_time) * 60.0, 1)

        return {
            **({"speech_segments": speech_segments} if speech_segments is not None else {}),
            "reference_text": clean_ref,
            "wcpm": wcpm,
            "correct_words": correct_words,
            "total_words": n_words,
            "char_rate": round(char_rate, 4),
            "tashkeel_source": tashkeel_source,
            "phoneme_analysis": ph_lp is not None,
            "task": task,
            **refined,
            "events": ev_dicts,
        }

    @staticmethod
    def _vocalized_words(reference_text: str, vocalized_text: Optional[str], n_words: int) -> Optional[List[str]]:
        """Vocalized words aligned one-to-one with the reference words, or None."""
        for cand in (vocalized_text, reference_text):
            if not cand:
                continue
            from core.phonetics import split_words

            toks = split_words(cand)
            if len(toks) == n_words and any(strip_diacritics(t) != t for t in toks):
                return toks
        return None
