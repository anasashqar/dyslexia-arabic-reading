# Nabrah baseline on ASMDD: does the current detector flag the words experts marked "Wrong"?
import subprocess, sys, os, json, glob, time, csv, shutil
r = subprocess.run([sys.executable, "-m", "pip", "install", "-q",
                    "https://github.com/MahmoudAshraf97/ctc-forced-aligner/archive/refs/heads/main.zip"], check=False)
if r.returncode != 0:
    subprocess.run([sys.executable, "-m", "pip", "install", "-q", "ctc-forced-aligner"], check=False)
subprocess.run([sys.executable, "-m", "pip", "install", "-q", "arabic-diacritizer==1.0.0"], check=False)

def find(pattern):
    hits = glob.glob(pattern, recursive=True)
    return hits[0] if hits else None

core_dir = os.path.dirname(find("/kaggle/input/**/core/aligner.py"))
sys.path.insert(0, os.path.dirname(core_dir))
words = json.load(open(find("/kaggle/input/**/asmdd_words.json"), encoding="utf-8"))
voc = json.load(open(find("/kaggle/input/**/asmdd_vocalized.json"), encoding="utf-8"))
csv_path = find("/kaggle/input/**/ASMDD.csv")
root = os.path.dirname(csv_path)
rows = list(csv.DictReader(open(csv_path, encoding="utf-8")))
print("rows", len(rows), "root", root, flush=True)

import numpy as np, soundfile as sf, librosa, torch
from core.aligner import ReadingAligner
al = ReadingAligner()
al.load_models()
print("device", al._device, flush=True)

os.makedirs("/kaggle/working/wav16", exist_ok=True)
out = []
t0 = time.time()
for i, r in enumerate(rows):
    src = os.path.join(root, r["Path"])
    if not os.path.exists(src):
        alt = find(os.path.join("/kaggle/input/**", r["Path"]))
        if not alt:
            continue
        src = alt
    import re as _re
    m_ = _re.match(r"\d+", r["Word ID"].strip()); wid = str(int(m_.group())) if m_ else "?"
    text = words.get(wid)
    rec = {"speaker": r["Speaker ID"], "gender": r["Gender"], "word_id": wid, "word": text,
           "label": r["Pronunciation"], "path": r["Path"]}
    try:
        y, _ = librosa.load(src, sr=16000, mono=True)
        dst = "/kaggle/working/wav16/tmp.wav"
        sf.write(dst, y, 16000)
        import core.refine as _R
        _keep = _R.GOP_MEAN_BAD
        _R.GOP_MEAN_BAD = None  # old decision (MMS score + phoneme ops)
        res_old = al.analyze(dst, text, vocalized_text=voc.get(wid), tashkeel_source="teacher", task="reading")
        _R.GOP_MEAN_BAD = _keep  # new decision (calibrated gop_mean)
        res = al.analyze(dst, text, vocalized_text=voc.get(wid), tashkeel_source="teacher", task="reading")
        ev = res["events"][0] if res["events"] else {}
        ev_old = res_old["events"][0] if res_old["events"] else {}
        rec.update(old_status=ev_old.get("status"), gop_mean=(ev.get("ph") or {}).get("gop_mean"))
        rec.update(status=ev.get("status"), score=ev.get("score"), flags=ev.get("flags"),
                   ph_kind=[o.get("kind") for o in ((ev.get("ph") or {}).get("ops") or [])][:6],
                   ph=(ev.get("ph") or {}).get("verdict") if isinstance(ev.get("ph"), dict) else None,
                   dur=len(y) / 16000)
    except Exception as e:
        rec["error"] = str(e)[:200]
    out.append(rec)
    if i % 250 == 0:
        print(i, round(time.time() - t0), "s", flush=True)

json.dump(out, open("/kaggle/working/asmdd_baseline.json", "w", encoding="utf-8"), ensure_ascii=False)

# ---- metrics: predicted Wrong = status != ok, for the old and the new decision
from collections import Counter
ok = [o for o in out if "error" not in o and o.get("status")]
y = np.array([o["label"] == "Wrong" for o in ok])
summary = {"n": len(ok), "errors": len(out) - len(ok), "wrong": int(y.sum())}
for name, key in (("old", "old_status"), ("new", "status")):
    p = np.array([o[key] != "ok" for o in ok])
    tp, fp, fn, tn = int((y & p).sum()), int((~y & p).sum()), int((y & ~p).sum()), int((~y & ~p).sum())
    prec = tp / max(tp + fp, 1); rec_ = tp / max(tp + fn, 1)
    summary[name] = {"tp": tp, "fp": fp, "fn": fn, "tn": tn, "precision": round(prec, 3), "recall": round(rec_, 3),
                     "false_alarm_rate": round(fp / max(fp + tn, 1), 3), "f1": round(2 * prec * rec_ / max(prec + rec_, 1e-9), 3),
                     "status_by_label": {lab: dict(Counter(o[key] for o in ok if o["label"] == lab)) for lab in ("Right", "Wrong")}}
summary["flags_right_new"] = dict(Counter(f for o in ok if o["label"] == "Right" for f in (o.get("flags") or [])).most_common(12))
json.dump(summary, open("/kaggle/working/summary.json", "w"), indent=1)
print("SUMMARY", json.dumps(summary, indent=1), flush=True)
shutil.rmtree("/kaggle/working/wav16", ignore_errors=True)
