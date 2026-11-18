"""Hugging Face Space entry point: restore data, load the speech models once, serve the FastAPI app.

    python -m server.hf_entry

Env: HF_TOKEN (Space secret, enables restore/backup), NABRAH_DATA_REPO, DYSLEXIA_DATA_DIR,
NABRAH_SKIP_MODELS=1 (smoke test without loading any model), PORT (default 7860).
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


def main() -> None:
    os.environ.setdefault("MODAL_ANALYZE_URL", "")  # this server aligns locally, never forwards

    from core import hf_sync
    import core.storage as storage_mod

    status = hf_sync.restore()  # (a) data dir from the private dataset (no-op without HF_TOKEN)
    print(f"[hf_entry] restore: {status}", flush=True)
    storage_mod.PERSIST_HOOK = hf_sync.schedule  # (b) debounced backup after every committed write

    import server.app as server_app

    if os.environ.get("NABRAH_SKIP_MODELS", "0") == "1":
        print("[hf_entry] NABRAH_SKIP_MODELS=1: models not loaded", flush=True)
    else:
        from core.aligner import ReadingAligner

        aligner = ReadingAligner()  # (c) models loaded once, before the port opens
        aligner.load_models()
        server_app.LOCAL_ALIGNER = aligner

    import uvicorn

    try:
        uvicorn.run(server_app.app, host="0.0.0.0", port=int(os.environ.get("PORT", "7860")), workers=1)  # (d)
    finally:
        hf_sync.flush()


if __name__ == "__main__":
    main()
