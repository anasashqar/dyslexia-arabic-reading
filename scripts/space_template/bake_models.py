"""Pre-download alignment, VAD, Arabic phoneme and diacritizer models at image build time (same as Modal's _bake_models)."""

import torch
from ctc_forced_aligner import load_alignment_model
from diacritize import Diacritizer
from transformers import AutoModelForCTC, AutoProcessor

load_alignment_model("cpu", dtype=torch.float32)
torch.hub.load(repo_or_dir="snakers4/silero-vad", model="silero_vad", force_reload=False, onnx=False, trust_repo=True)
import os

kids = os.environ.get("NABRAH_PH_MODEL")  # child-adapted phoneme model (private repo -> HF_TOKEN build secret)
if kids:
    tok_path = "/run/secrets/HF_TOKEN"
    tok = open(tok_path).read().strip() if os.path.exists(tok_path) else None
    AutoProcessor.from_pretrained(kids, token=tok)
    AutoModelForCTC.from_pretrained(kids, token=tok)
else:
    PHONEME_ID = "MostafaMaroof/wav2vec2-arabic-phoneme-asr"
    AutoProcessor.from_pretrained(PHONEME_ID)
    AutoModelForCTC.from_pretrained(PHONEME_ID)
Diacritizer.from_pretrained(no_cache=True)
print("models baked")
