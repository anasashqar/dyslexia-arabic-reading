"""Modal serverless GPU endpoint for ReadingAligner (T4 GPU, pre-baked weights, CORS-enabled).

Deploy:
    .\.venv\Scripts\python.exe -m modal deploy server/modal_aligner.py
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
        "fastapi[standard]",
        "git+https://github.com/MahmoudAshraf97/ctc-forced-aligner.git",
    )
    .run_function(_bake_models)
    .add_local_dir(str(ROOT / "core"), remote_path="/root/core")
)

app = modal.App("dyslexia-reading-aligner", image=image)


@app.cls(cpu=4.0, memory=8192, scaledown_window=180)
class AlignerWorker:
    @modal.enter()
    def startup(self) -> None:
        import sys

        if "/root" not in sys.path:
            sys.path.insert(0, "/root")
        from core.aligner import ReadingAligner

        self.aligner = ReadingAligner()
        self.aligner.load_models()

    @modal.asgi_app()
    def endpoint(self):
        from fastapi import FastAPI, Request
        from fastapi.middleware.cors import CORSMiddleware

        web_app = FastAPI(title="Modal GPU Reading Aligner")
        web_app.add_middleware(
            CORSMiddleware,
            allow_origins=["*"],
            allow_methods=["*"],
            allow_headers=["*"],
        )

        @web_app.get("/")
        def health() -> dict:
            return {"status": "ok", "gpu": "T4"}

        @web_app.post("/")
        @web_app.post("/analyze")
        async def analyze_route(req: Request) -> dict:
            body = await req.json()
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

        return web_app
