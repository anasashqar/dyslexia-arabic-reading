"""Modal serverless GPU endpoint for ReadingAligner (T4 GPU, pre-baked weights, direct browser & FastAPI support).

Authenticate once (opens browser):
    .\.venv\Scripts\python.exe -m modal setup
Deploy:
    .\.venv\Scripts\python.exe -m modal deploy server/modal_aligner.py

Supports:
1. FastAPI backend forwarding (`{"audio_b64": "...", "reference_text": "..."}`)
2. Direct Cloudflare Pages browser microphone POST (`{"audio_b64": "...", "reference_text": "...", "full_pipeline": true}`)
   with automatic `ffmpeg` conversion to 16kHz mono WAV inside the container.
"""

from __future__ import annotations

import base64
import subprocess
import tempfile
from pathlib import Path

import modal

ROOT = Path(__file__).resolve().parents[1]


def _bake_models() -> None:
    """Pre-download alignment, VAD, and phoneme models into the container image at build time."""
    import torch
    from ctc_forced_aligner import load_alignment_model
    from transformers import AutoModelForCTC, AutoProcessor

    load_alignment_model("cpu", dtype=torch.float32)
    torch.hub.load(
        repo_or_dir="snakers4/silero-vad",
        model="silero_vad",
        force_reload=False,
        onnx=False,
        trust_repo=True,
    )
    phoneme_id = "MostafaMaroof/wav2vec2-arabic-phoneme-asr"
    AutoProcessor.from_pretrained(phoneme_id)
    AutoModelForCTC.from_pretrained(phoneme_id)


image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("ffmpeg", "git")
    .pip_install(
        "torch",
        "torchaudio",
        "transformers",
        "soundfile",
        "numpy",
        "arabic-diacritizer==1.0.0",
        "fastapi[standard]",
        "git+https://github.com/MahmoudAshraf97/ctc-forced-aligner.git",
    )
    .run_function(_bake_models)
    .add_local_dir(str(ROOT / "core"), remote_path="/root/core")
)

app = modal.App("dyslexia-reading-aligner", image=image)


@app.cls(gpu="T4", scaledown_window=180)
class AlignerWorker:
    @modal.enter()
    def startup(self) -> None:
        import sys

        if "/root" not in sys.path:
            sys.path.insert(0, "/root")
        from core.aligner import ReadingAligner

        self.aligner = ReadingAligner()
        self.aligner.load_models()

    @modal.fastapi_endpoint(method="POST")
    def analyze(self, body: dict) -> dict:
        audio_b64 = body["audio_b64"]
        reference_text = body["reference_text"]
        ext = body.get("ext", ".webm")
        if not ext.startswith("."):
            ext = f".{ext}"

        with tempfile.TemporaryDirectory() as tmpdir:
            in_path = Path(tmpdir) / f"input{ext}"
            wav_path = Path(tmpdir) / "norm_16k.wav"
            in_path.write_bytes(base64.b64decode(audio_b64))
            subprocess.run(
                ["ffmpeg", "-y", "-i", str(in_path), "-ar", "16000", "-ac", "1", str(wav_path)],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            return self.aligner.analyze(str(wav_path), reference_text)
