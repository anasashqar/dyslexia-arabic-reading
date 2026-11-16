"""Three-stage Arabic oral reading analyzer (Forced Alignment + Silero VAD + Phoneme ASR).

Designed to run identically in Colab (GPU batch experiments) and cloud inference
backends (Modal / Docker). Separates display text from undiacritized alignment text,
trims boundary silence to prevent final-word duration artifacts, and extracts tabular
features suitable for training a fusion classifier on child reading data.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any, Dict, List, Optional

from core.adapter import strip_diacritics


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

        ph_id = "MostafaMaroof/wav2vec2-arabic-phoneme-asr"
        self._ph_proc = AutoProcessor.from_pretrained(ph_id)
        self._ph_model = AutoModelForCTC.from_pretrained(ph_id).to(self._device).eval()

    def _decode_phonemes(self, seg_audio) -> str:
        import torch

        if len(seg_audio) < 1600:  # < 0.10s
            return ""
        inp = self._ph_proc(seg_audio, sampling_rate=16000, return_tensors="pt").input_values.to(self._device)
        with torch.no_grad():
            logits = self._ph_model(inp).logits
        return self._ph_proc.batch_decode(torch.argmax(logits, dim=-1))[0].strip()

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

    def analyze(self, audio_path: str, reference_text: str) -> Dict[str, Any]:
        """Analyze one 16kHz mono WAV recording against its reference Arabic passage."""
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
            has_emphatic_candidate = any(c in w["text"] for c in "سصتطدضذظ")
            if "low_alignment_score" in flags or "prolonged_or_stuttered" in flags or (status == "ok" and has_emphatic_candidate):
                s_i = max(0, int((w["start"] - 0.05) * sr))
                e_i = min(len(raw_np), int((w["end"] + 0.05) * sr))
                word_ph = self._decode_phonemes(raw_np[s_i:e_i])
                if status == "ok" and word_ph:
                    ph_tokens = set(word_ph.split())
                    word_has_emph = any(c in w["text"] for c in "صضطظ")
                    obs_has_emph = bool(ph_tokens & {"S", "D", "T", "Z", "SS", "DD", "TT", "ZZ"})
                    if obs_has_emph and not word_has_emph:
                        status = "mismatch_or_disfluent"
                        flags.append("emphatic_phoneme_mismatch")
                    else:
                        word_ph = ""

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
                )
            )

        total_time = max((words[-1]["end"] - words[0]["start"]), 0.1) if words else 0.1
        correct_words = sum(1 for e in events if e.status == "ok")
        wcpm = round((correct_words / total_time) * 60.0, 1)

        return {
            "reference_text": clean_ref,
            "wcpm": wcpm,
            "correct_words": correct_words,
            "total_words": n_words,
            "char_rate": round(char_rate, 4),
            "events": [asdict(e) for e in events],
        }
