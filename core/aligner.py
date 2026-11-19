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
        refined: Dict[str, Any] = {}
        if not strict:  # recording-level rules (speaker pattern, adaptive pause, short words): reading only
            from core.refine import refine_events

            refined = refine_events(ev_dicts, base_gap=self.gap_threshold)

        total_time = max((words[-1]["end"] - words[0]["start"]), 0.1) if words else 0.1
        correct_words = sum(1 for e in ev_dicts if e["status"] == "ok")
        wcpm = round((correct_words / total_time) * 60.0, 1)

        speech_segments = None
        if strict:  # letters: real speech segments (original timeline, seconds) so the server can tell which letters were read
            from core.letters import LETTER_VAD

            try:
                segs = self._get_speech_timestamps(torch.from_numpy(raw_np), self._vad_model, sampling_rate=sr,
                                                   return_seconds=True, **LETTER_VAD)
                speech_segments = [[round(float(g["start"]), 3), round(float(g["end"]), 3)] for g in segs]
            except Exception as exc:
                print(f"[aligner] speech segments unavailable: {exc}")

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
