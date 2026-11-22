# Regression check on the 3 adult recordings with deliberate errors: old vs new accuracy decision.
import subprocess, sys, os, glob, json
subprocess.run([sys.executable, "-m", "pip", "install", "-q", "https://github.com/MahmoudAshraf97/ctc-forced-aligner/archive/refs/heads/main.zip"], check=False)
ROOT = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ROOT)
import core.refine as R
from core.aligner import ReadingAligner
TEXT = "ذهب سالم إلى المدرسة صباحا وحمل معه كتاب العلوم وقلما أزرق"
# deliberate errors read: المدرصة، كباب، كلما، أزرك (tests/recording_protocol.md); 03 adds hesitation/repeat
al = ReadingAligner(); al.load_models()
keep = R.GOP_MEAN_BAD
for wav in sorted(glob.glob(os.path.join(ROOT, "adult", "*.wav"))):
    for name, thr in (("old", None), ("new", keep)):
        R.GOP_MEAN_BAD = thr
        res = al.analyze(wav, TEXT, task="reading")
        bad = [(e["word"], e["status"], (e.get("ph") or {}).get("gop_mean"), (e.get("ph") or {}).get("kind")) for e in res["events"] if e["status"] != "ok"]
        print(os.path.basename(wav), name, json.dumps(bad, ensure_ascii=False), flush=True)
R.GOP_MEAN_BAD = keep
