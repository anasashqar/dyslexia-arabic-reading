"""Batch ingestion, normalization, alignment, and LOCO evaluation for child recordings (`c1..c4`).

Usage:
  1. Place child audio files (`.m4a`, `.wav`, `.mp3`, `.ogg`, `.webm`) in `tests/children_audio/`
     named according to `docs/recording_protocol.md`:
         c1_9_A1.m4a, c1_9_A2.m4a, c1_9_B1.m4a, c1_9_B2.m4a, c2_10_A1.m4a, ...
  2. Run with a remote analyze endpoint (or inside Colab / a local environment):
         python scripts/tools/ingest_children.py --audio-dir tests/children_audio --modal-url <URL>
  3. Or evaluate an already-aligned JSON bundle locally:
         python scripts/tools/ingest_children.py --from-json tests/fixtures/demo_cases.json
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import re
import subprocess
import sys
import urllib.request
from pathlib import Path
from typing import Dict, List, Optional, Tuple

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from core.adapter import strip_diacritics
from core.skills import classify_event
from core.storage import get_data_dir, load_teacher_labels
from scripts.tools.evaluate_children import evaluate_loco

# Exact reference texts from `docs/recording_protocol.md`
SCENARIO_TEXTS: Dict[str, str] = {
    "A1": "ذهب سالم إلى المدرسة صباحا وحمل معه كتاب العلوم وقلما أزرق ليكتب درسه",
    "A2": "استبشر الصياد حين ابصر السرب يطير فوق الساحل فاصطحب صاحبه مسرعا واستعان بمسطرته ليقيس مسافة الصخور الصلبة قرب الشاطئ الضيق",
    "A3": "يتعاون التلاميذ في المختبر المدرسي لإجراء تجربة علمية بسيطة حيث يلاحظون تغير لون المحلول عندما تزداد درجة الحرارة تدريجيا",
    "A4": "سطربون صنفور تطريس ضرسوم مستصر مبتثر نستغزر قلطمة",
    "B1": "استيقظ طارق مبكرا وغسل وجهه بالماء البارد ثم شرب كوبا من الحليب الدافئ وقرأ قصة جميلة عن الصقر الصغير",
    "B2": "انطلقت سارة مسرعة وحملت حقيبتها الزرقاء ثم سارت في الشارع الهادئ لتزور صديقتها في المكتبة القريبة",
    "C1": "ذهب سالم إلى المدرسة صباحا وحمل معه كتاب العلوم وقلما أزرق",
    "C2": "استيقظ طارق مبكرا وغسل وجهه بالماء البارد وقرأ قصة جميلة",
    "C3": "يتعاون التلاميذ في المختبر المدرسي لإجراء تجربة علمية بسيطة",
    "P1": "ذهب سالم إلى المدرسة صباحا وحمل معه كتاب العلوم وقلما أزرق",
    "P2": "استبشر الصياد حين أبصر السرب يطير فوق الساحل فاصطحب صاحبه مسرعا",
    "P3": "انطلقت سارة مسرعة بالماء البارد ثم سارت في الشارع الهادئ لتزور صديقتها في المكتبة القريبة",
}

AUDIO_EXTS = {".wav", ".m4a", ".mp3", ".ogg", ".webm", ".aac", ".flac"}
FILENAME_RE = re.compile(r"^(c\d+)(?:_(\d+))?_([A-Za-z]\d+)", re.IGNORECASE)


def parse_recording_filename(path: Path) -> Tuple[str, Optional[int], str, str]:
    """Extract (child_id, age, scenario_id, reference_text) from filename like `c1_9_A2.m4a`."""
    m = FILENAME_RE.match(path.stem)
    if not m:
        raise ValueError(
            f"اسم الملف '{path.name}' لا يطابق الصيغة المطلوبة c{{رقم}}_{{العمر}}_{{السيناريو}} مثل c1_9_A1.m4a"
        )
    child_id = m.group(1).lower()
    age = int(m.group(2)) if m.group(2) else None
    scenario = m.group(3).upper()
    if scenario not in SCENARIO_TEXTS:
        raise ValueError(f"السيناريو '{scenario}' غير معروف في {path.name}. المتاح: {sorted(SCENARIO_TEXTS)}")
    return child_id, age, scenario, SCENARIO_TEXTS[scenario]


def convert_to_16k_wav(src: Path, dst: Path) -> Path:
    """Convert any audio file to 16kHz mono WAV using ffmpeg."""
    dst.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ["ffmpeg", "-y", "-i", str(src), "-ar", "16000", "-ac", "1", str(dst)],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    return dst


def analyze_via_modal(wav_path: Path, reference_text: str, modal_url: str) -> dict:
    payload = json.dumps({
        "audio_b64": base64.b64encode(wav_path.read_bytes()).decode("ascii"),
        "reference_text": strip_diacritics(reference_text),
    }).encode("utf-8")
    req = urllib.request.Request(modal_url, data=payload, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=90) as resp:
        return json.loads(resp.read().decode("utf-8"))


def annotate_record(rec: dict, teacher_labels_map: Dict[tuple, bool]) -> dict:
    """Attach `classify_event` diagnostics and any saved teacher confirmations to a record."""
    events = rec.get("events", [])
    diagnostics = []
    rec_id = rec.get("id", "")
    child_id = rec.get("child_id", "c1")

    for idx, ev in enumerate(events):
        prev_word = events[idx - 1]["word"] if idx > 0 else None
        key = (rec_id, child_id, idx)
        if key in teacher_labels_map:
            ev["teacher_confirmed"] = teacher_labels_map[key]
        err = classify_event(ev, prev_word=prev_word)
        if err is not None:
            diagnostics.append({
                "event_index": idx,
                "word": err["word"],
                "error_type": err["error_type"],
                "skill_id": err["skill_id"],
                "observed_approx": err.get("observed_approx", ""),
                "confused_pairs": [list(p) for p in err.get("confused_pairs", [])],
            })

    rec["diagnostics"] = diagnostics
    rec["errors_count"] = sum(1 for e in events if e.get("status") in ("omitted", "mismatch_or_disfluent"))
    rec["hesitations_count"] = sum(1 for e in events if e.get("status") == "hesitation_or_repeat")
    return rec


def compute_b1_b2_summary(records: List[dict]) -> Optional[dict]:
    """Compare unadapted (B1) vs adapted (B2) passages across children."""
    b1 = [r for r in records if str(r.get("scenario", "")).upper() == "B1"]
    b2 = [r for r in records if str(r.get("scenario", "")).upper() == "B2"]
    if not b1 or not b2:
        return None

    b1_wcpm = round(sum(float(r["wcpm"]) for r in b1) / len(b1), 1)
    b2_wcpm = round(sum(float(r["wcpm"]) for r in b2) / len(b2), 1)
    b1_err = round(sum(int(r.get("errors_count", 0)) for r in b1) / len(b1), 2)
    b2_err = round(sum(int(r.get("errors_count", 0)) for r in b2) / len(b2), 2)
    return {
        "b1_count": len(b1),
        "b2_count": len(b2),
        "b1_mean_wcpm": b1_wcpm,
        "b2_mean_wcpm": b2_wcpm,
        "wcpm_delta": round(b2_wcpm - b1_wcpm, 1),
        "b1_mean_errors": b1_err,
        "b2_mean_errors": b2_err,
    }


def format_markdown_report(summary: dict) -> str:
    loco = summary["loco"]
    rb = loco["rule_baseline"]
    fc = loco["fusion_classifier_loco"]
    lines = [
        "### ملخص نتائج التقييم (`LOCO`)",
        f"- عدد المجموعات/الأطفال: `{loco['groups_count']}` | إجمالي الكلمات المقيمة: `{loco['total_words']}`",
        f"- **القاعدة الصوتية-الزمنية (Rule Baseline):** الدقة `{rb['precision']}` | الاستدعاء `{rb['recall']}` | F1 `{rb['f1']}` | معدل الإنذار الكاذب `{rb['false_alarm_rate']}`",
        f"- **مصنّف الدمج (`FusionClassifier LOCO`):** الدقة `{fc['precision']}` | الاستدعاء `{fc['recall']}` | F1 `{fc['f1']}` | معدل الإنذار الكاذب `{fc['false_alarm_rate']}`",
    ]
    b12 = summary.get("b1_vs_b2")
    if b12:
        lines.append(
            f"- **مقارنة B1 مقابل B2:** السرعة `{b12['b1_mean_wcpm']} ← {b12['b2_mean_wcpm']} ك/د` (`{b12['wcpm_delta']:+.1f}`) | متوسط الأخطاء `{b12['b1_mean_errors']} ← {b12['b2_mean_errors']}`"
        )
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(description="Ingest and evaluate child reading recordings.")
    parser.add_argument("--audio-dir", type=Path, default=ROOT / "tests" / "children_audio")
    parser.add_argument("--wav-out-dir", type=Path, default=ROOT / "tests" / "children_wav")
    parser.add_argument("--from-json", type=Path, default=None, help="Evaluate pre-aligned JSON records.")
    parser.add_argument("--modal-url", type=str, default=os.environ.get("MODAL_ANALYZE_URL", "").strip())
    parser.add_argument("--out-json", type=Path, default=get_data_dir() / "children_evaluated.json")
    args = parser.parse_args()

    saved_labels = load_teacher_labels()
    labels_map: Dict[tuple, bool] = {}
    for item in saved_labels:
        ev_idx = item.get("event", {}).get("index", -1)
        labels_map[(item.get("session_id", ""), item.get("student_id", ""), ev_idx)] = bool(
            item.get("teacher_confirmed", True)
        )

    records: List[dict] = []

    if args.from_json is not None:
        raw_data = json.loads(args.from_json.read_text(encoding="utf-8"))
        raw_cases = raw_data["cases"] if isinstance(raw_data, dict) and "cases" in raw_data else raw_data
        for c in raw_cases:
            rec = dict(c)
            rec.setdefault("child_id", rec.get("student_id", rec["id"]))
            records.append(annotate_record(rec, labels_map))
    else:
        if not args.audio_dir.exists():
            raise SystemExit(f"مجلد الصوتيات غير موجود: {args.audio_dir}")
        audio_files = sorted(p for p in args.audio_dir.iterdir() if p.suffix.lower() in AUDIO_EXTS)
        if not audio_files:
            raise SystemExit(f"لا توجد ملفات صوتية داخل {args.audio_dir}")

        local_aligner = None
        for src in audio_files:
            child_id, age, scenario, ref_text = parse_recording_filename(src)
            wav_path = convert_to_16k_wav(src, args.wav_out_dir / f"{src.stem}.wav")
            if args.modal_url:
                aligned = analyze_via_modal(wav_path, ref_text, args.modal_url)
            else:
                if local_aligner is None:
                    from core.aligner import ReadingAligner

                    local_aligner = ReadingAligner()
                aligned = local_aligner.analyze(str(wav_path), ref_text)

            rec = {
                "id": src.stem,
                "child_id": child_id,
                "age": age,
                "scenario": scenario,
                "title": f"طفل {child_id} ({scenario})",
                "audio_file": str(wav_path.relative_to(ROOT)),
                "reference_text": aligned["reference_text"],
                "wcpm": aligned["wcpm"],
                "events": aligned["events"],
            }
            records.append(annotate_record(rec, labels_map))

    loco_stats = evaluate_loco(records)
    b1_b2 = compute_b1_b2_summary(records)
    output_bundle = {
        "records_count": len(records),
        "loco": loco_stats,
        "b1_vs_b2": b1_b2,
        "records": records,
    }
    args.out_json.parent.mkdir(parents=True, exist_ok=True)
    args.out_json.write_text(json.dumps(output_bundle, ensure_ascii=False, indent=2), encoding="utf-8")
    print(format_markdown_report(output_bundle))
    print(f"[SAVED] {args.out_json}")


if __name__ == "__main__":
    main()
