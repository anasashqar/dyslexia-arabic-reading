# One pipeline pass (rule off) over ASMDD + the 3 adult recordings, saving per-word phoneme evidence
# so the accuracy rule can be calibrated on the real pipeline: /content/out/feats_kids.json, feats_adult.json
import subprocess, sys, os, glob, json, csv, re, time
subprocess.run([sys.executable, "-m", "pip", "install", "-q", "librosa", "https://github.com/MahmoudAshraf97/ctc-forced-aligner/archive/refs/heads/main.zip"], check=False)
ROOT = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, ROOT)
import numpy as np, soundfile as sf, librosa
import core.refine as R
from core.aligner import ReadingAligner
R.GOP_MEAN_BAD = None
OUT = "/content/out"; os.makedirs(OUT, exist_ok=True)
TAG = os.environ.get("NABRAH_TAG", "")
CAL = set(json.load(open(OUT + "/calib_speakers.json"))["calib_speakers"]) if os.environ.get("NABRAH_CALIB_ONLY") else None
al = ReadingAligner(); al.load_models()

def word_feats(e):
    ph = e.get("ph") or {}
    g = [v for v in (ph.get("gop") or []) if v is not None]
    return {"word": e["word"], "status": e["status"], "flags": e.get("flags"), "score": e.get("score"),
            "gop": g, "gop_mean": ph.get("gop_mean"), "gop_min": ph.get("gop_body_min", min(g) if g else None),
            "kind": ph.get("kind"), "band": ph.get("band"), "strength": ph.get("strength"),
            "ops": [(o.get("op"), o.get("kind"), o.get("exp"), o.get("obs"), bool(o.get("lenient"))) for o in ph.get("ops") or []]}

TEXT = "ذهب سالم إلى المدرسة صباحا وحمل معه كتاب العلوم وقلما أزرق"
adult = {}
for wav in sorted(glob.glob(os.path.join(ROOT, "adult", "*.wav"))):
    adult[os.path.basename(wav)] = [word_feats(e) for e in al.analyze(wav, TEXT, task="reading")["events"]]
json.dump(adult, open(OUT + f"/feats_adult{TAG}.json", "w", encoding="utf-8"), ensure_ascii=False)
print("adult done", flush=True)

words = json.load(open(os.path.join(ROOT, "asmdd_words.json"), encoding="utf-8"))
voc = json.load(open(os.path.join(ROOT, "asmdd_vocalized.json"), encoding="utf-8"))
csv_path = glob.glob("/content/data/**/ASMDD.csv", recursive=True)[0]; root = os.path.dirname(csv_path)
kids = []; t0 = time.time()
for i, r in enumerate(csv.DictReader(open(csv_path, encoding="utf-8"))):
    m_ = re.match(r"\d+", r["Word ID"].strip()); wid = str(int(m_.group())) if m_ else "?"
    if wid not in words or (CAL is not None and r["Speaker ID"] not in CAL):
        continue
    try:
        y, _ = librosa.load(os.path.join(root, r["Path"]), sr=16000, mono=True)
        sf.write("/content/out/tmp.wav", y, 16000)
        ev = al.analyze("/content/out/tmp.wav", words[wid], vocalized_text=voc[wid], tashkeel_source="teacher", task="reading")["events"]
        if ev:
            f = word_feats(ev[0]); f.update(spk=r["Speaker ID"], wid=wid, wrong=r["Pronunciation"] == "Wrong"); kids.append(f)
    except Exception as ex:
        pass
    if i % 500 == 0:
        print(i, int(time.time() - t0), "s", flush=True)
json.dump(kids, open(OUT + f"/feats_kids{TAG}.json", "w", encoding="utf-8"), ensure_ascii=False)
print("kids done", len(kids), flush=True)
