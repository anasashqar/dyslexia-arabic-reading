"""Modal serverless full-stack FastAPI + Voice Aligner + persistent Volume backend.

Deploy:
    .\.venv\Scripts\python.exe -m modal deploy server/modal_aligner.py
"""

from pathlib import Path

import modal

ROOT = Path(__file__).resolve().parents[1]
# v2 app, volume and secret are fixed in code (a container re-runs this file, so env vars would differ there).
# The old v1 app keeps running from its previous deployment and is never touched by this file.
APP_NAME = "nabrah-v2"
VOLUME_NAME = "nabrah-v2-data"
SECRET_NAME = "nabrah-v2-auth"
vol = modal.Volume.from_name(VOLUME_NAME, create_if_missing=True)


def _bake_models() -> None:
    """Pre-download alignment, VAD, Arabic phoneme, and diacritizer models at build time."""
    import torch
    from ctc_forced_aligner import load_alignment_model
    from diacritize import Diacritizer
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
    Diacritizer.from_pretrained(no_cache=True)


image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("ffmpeg", "git")
    .pip_install(
        "torch",
        "torchaudio",
        "transformers",
        "soundfile",
        "numpy",
        "scikit-learn",
        "arabic-diacritizer==1.0.0",
        "fastapi[standard]",
        "python-multipart",
        "pydantic",
        "git+https://github.com/MahmoudAshraf97/ctc-forced-aligner.git",
    )
    .env(
        {
            "PYTHONUTF8": "1",
            "OPENBLAS_NUM_THREADS": "1",
            "OMP_NUM_THREADS": "1",
            "DYSLEXIA_DATA_DIR": "/data",
            "ENABLE_LOCAL_ALIGNER": "1",
            "MODAL_ANALYZE_URL": "",
        }
    )
    .run_function(_bake_models)
    .add_local_dir(str(ROOT / "core"), remote_path="/root/core")
    .add_local_dir(str(ROOT / "server"), remote_path="/root/server")
    .add_local_dir(str(ROOT / "static"), remote_path="/root/static")
    .add_local_file(str(ROOT / "tests" / "demo_cases.json"), remote_path="/root/tests/demo_cases.json")
    .add_local_file(str(ROOT / "tests" / "reading_01_errors.wav"), remote_path="/root/tests/reading_01_errors.wav")
    .add_local_file(str(ROOT / "tests" / "reading_02_noisy_fast.wav"), remote_path="/root/tests/reading_02_noisy_fast.wav")
    .add_local_file(
        str(ROOT / "tests" / "reading_03_hesitation_repeat.wav"),
        remote_path="/root/tests/reading_03_hesitation_repeat.wav",
    )
)

app = modal.App(APP_NAME, image=image)


@app.cls(
    cpu=4.0,
    memory=8192,
    scaledown_window=300,
    max_containers=1,
    volumes={"/data": vol},
    secrets=[modal.Secret.from_name(SECRET_NAME)],
)
class AlignerWorker:
    @modal.enter()
    def startup(self) -> None:
        import os
        import sys

        if "/root" not in sys.path:
            sys.path.insert(0, "/root")
        os.environ["DYSLEXIA_DATA_DIR"] = "/data"
        os.environ["ENABLE_LOCAL_ALIGNER"] = "1"
        os.environ["MODAL_ANALYZE_URL"] = ""

        import core.storage as storage_mod
        from core.aligner import ReadingAligner

        storage_mod.PERSIST_HOOK = lambda: vol.commit()
        self.aligner = ReadingAligner()
        self.aligner.load_models()

    @modal.asgi_app()
    def endpoint(self):
        import os
        import sys

        if "/root" not in sys.path:
            sys.path.insert(0, "/root")
        os.environ["DYSLEXIA_DATA_DIR"] = "/data"
        os.environ["ENABLE_LOCAL_ALIGNER"] = "1"
        os.environ["MODAL_ANALYZE_URL"] = ""

        import core.storage as storage_mod
        import server.app as server_app

        storage_mod.PERSIST_HOOK = lambda: vol.commit()
        server_app.LOCAL_ALIGNER = self.aligner
        return server_app.app
