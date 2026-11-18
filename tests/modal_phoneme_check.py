"""One-off phoneme-analysis check on Modal (separate ephemeral app; never touches the live nabrah-v2).

Run:  .\\.venv\\Scripts\\python.exe -m modal run tests/modal_phoneme_check.py
Prints, per adult test recording, the MMS status next to the phoneme-level verdict for every word.
These are 3 adult recordings: a smoke check, not an accuracy measurement.
"""

import json
import sys
from pathlib import Path

import modal

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server.modal_aligner import image  # noqa: E402  (same image as production, models baked)

app = modal.App("nabrah-ph-check", image=image)

VOCALIZED = "ذَهَبَ سَالِمٌ إِلَى الْمَدْرَسَةِ صَبَاحًا وَحَمَلَ مَعَهُ كِتَابَ الْعُلُومِ وَقَلَمًا أَزْرَقَ"
FILES = ["reading_01_errors.wav", "reading_02_noisy_fast.wav", "reading_03_hesitation_repeat.wav"]


@app.function(cpu=4.0, memory=8192, timeout=900)
def check(vocalized: str) -> list:
    import os
    import sys

    sys.path.insert(0, "/root")
    os.environ["PYTHONUTF8"] = "1"
    from core.adapter import strip_diacritics
    from core.aligner import ReadingAligner
    from core.skills import classify_event

    al = ReadingAligner()
    al.load_models()
    out = []
    for f in FILES:
        res = al.analyze(f"/root/tests/{f}", strip_diacritics(vocalized), vocalized_text=vocalized, tashkeel_source="teacher")
        rows = []
        for ev in res["events"]:
            ph = ev.get("ph") or {}
            d = classify_event(ev)
            rows.append({
                "word": ev["word"], "status": ev["status"], "flags": ev["flags"], "mms": [ev["start"], ev["end"]],
                "ph_span": [ev.get("ph_start"), ev.get("ph_end")], "expected": ph.get("expected"),
                "variant": ph.get("variant"), "observed": ph.get("observed"), "gop": ph.get("gop"),
                "kind": ph.get("kind"), "band": ph.get("band"), "ops": ph.get("ops"),
                "error_type": d["error_type"] if d else None,
            })
        out.append({"file": f, "wcpm": res["wcpm"], "phoneme_analysis": res.get("phoneme_analysis"), "words": rows})

    # server path when the text has no teacher tashkeel: automatic diacritics
    os.environ["DYSLEXIA_DATA_DIR"] = "/tmp/nabrah_check"
    from server.app import _vocalize

    auto, src = _vocalize(None, strip_diacritics(vocalized))
    res = al.analyze(f"/root/tests/{FILES[0]}", strip_diacritics(vocalized), vocalized_text=auto, tashkeel_source=src)
    out.append({"file": f"{FILES[0]} (auto: {src}) {auto}", "wcpm": res["wcpm"], "phoneme_analysis": res.get("phoneme_analysis"),
                "words": [{"word": e["word"], "status": e["status"], "kind": (e.get("ph") or {}).get("kind"),
                           "band": (e.get("ph") or {}).get("band"), "expected": (e.get("ph") or {}).get("expected"),
                           "observed": (e.get("ph") or {}).get("observed"), "ops": (e.get("ph") or {}).get("ops")}
                          for e in res["events"]]})
    return out


@app.local_entrypoint()
def main():
    data = check.remote(VOCALIZED)
    dest = Path(__file__).resolve().parent / "phoneme_check_result.json"
    dest.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    for rec in data:
        print(f"\n== {rec['file']}  wcpm={rec['wcpm']}  phoneme={rec['phoneme_analysis']}")
        for r in rec["words"]:
            print(f"  {r['word']:<10} {r['status']:<22} ph={r['kind']}/{r['band']}  exp=[{r['expected']}] obs=[{r['observed']}]  ops={[(o['op'], o['exp'], o['obs']) for o in (r['ops'] or [])]}")
    print(f"\nsaved {dest}")
