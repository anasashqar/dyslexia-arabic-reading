"""Leave-One-Child-Out (LOCO) evaluation of the rule-based detector vs FusionClassifier.

Prevents speaker/recording leakage by holding out an entire child (`c1..c4`) or recording
per fold, computing Precision, Recall, F1, and False Alarm Rate (FPR).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Dict, List

import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import confusion_matrix, f1_score, precision_score, recall_score

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from core.classifier import extract_features


def evaluate_loco(records: List[dict]) -> Dict[str, dict]:
    """Run Leave-One-Group-Out evaluation across child/recording groups."""
    groups = sorted({r.get("child_id") or r["id"] for r in records})
    y_true_all: List[int] = []
    y_rule_all: List[int] = []
    y_clf_all: List[int] = []

    for held_out in groups:
        train_X, train_y = [], []
        test_X, test_y, test_rule = [], [], []

        for rec in records:
            grp = rec.get("child_id") or rec["id"]
            evs = rec["events"]
            X_rec = extract_features(evs)
            # Ground-truth label: teacher_confirmed if present, else non-ok status
            y_rec = [
                int(ev["teacher_confirmed"])
                if "teacher_confirmed" in ev
                else (0 if ev.get("status", "ok") == "ok" else 1)
                for ev in evs
            ]
            rule_rec = [0 if ev.get("status", "ok") == "ok" else 1 for ev in evs]

            if grp == held_out:
                test_X.append(X_rec)
                test_y.extend(y_rec)
                test_rule.extend(rule_rec)
            else:
                train_X.append(X_rec)
                train_y.extend(y_rec)

        if not test_X or not train_X:
            continue

        X_tr = np.vstack(train_X)
        y_tr = np.asarray(train_y, dtype=np.int64)
        X_te = np.vstack(test_X)

        clf = RandomForestClassifier(
            n_estimators=120,
            max_depth=4,
            min_samples_leaf=2,
            class_weight="balanced",
            random_state=42,
        )
        if len(set(y_tr.tolist())) > 1:
            clf.fit(X_tr, y_tr)
            preds = clf.predict(X_te).tolist()
        else:
            preds = test_rule

        y_true_all.extend(test_y)
        y_rule_all.extend(test_rule)
        y_clf_all.extend(preds)

    def _stats(y_t: List[int], y_p: List[int]) -> dict:
        tn, fp, fn, tp = confusion_matrix(y_t, y_p, labels=[0, 1]).ravel()
        fpr = fp / max(fp + tn, 1)
        return {
            "precision": round(float(precision_score(y_t, y_p, zero_division=0)), 3),
            "recall": round(float(recall_score(y_t, y_p, zero_division=0)), 3),
            "f1": round(float(f1_score(y_t, y_p, zero_division=0)), 3),
            "false_alarm_rate": round(float(fpr), 3),
            "tp": int(tp),
            "fp": int(fp),
            "fn": int(fn),
            "tn": int(tn),
        }

    return {
        "groups_count": len(groups),
        "total_words": len(y_true_all),
        "rule_baseline": _stats(y_true_all, y_rule_all),
        "fusion_classifier_loco": _stats(y_true_all, y_clf_all),
    }


def main() -> None:
    cases_path = ROOT / "tests" / "fixtures" / "demo_cases.json"
    with cases_path.open("r", encoding="utf-8") as fh:
        cases = json.load(fh)["cases"]
    res = evaluate_loco(cases)
    print(json.dumps(res, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
