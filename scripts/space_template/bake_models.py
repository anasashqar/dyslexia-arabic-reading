"""Pre-download alignment, VAD, Arabic phoneme and diacritizer models at image build time (same as Modal's _bake_models)."""

import torch
from ctc_forced_aligner import load_alignment_model
from diacritize import Diacritizer
from transformers import AutoModelForCTC, AutoProcessor

load_alignment_model("cpu", dtype=torch.float32)
torch.hub.load(repo_or_dir="snakers4/silero-vad", model="silero_vad", force_reload=False, onnx=False, trust_repo=True)
PHONEME_ID = "MostafaMaroof/wav2vec2-arabic-phoneme-asr"
AutoProcessor.from_pretrained(PHONEME_ID)
AutoModelForCTC.from_pretrained(PHONEME_ID)
Diacritizer.from_pretrained(no_cache=True)
print("models baked")
