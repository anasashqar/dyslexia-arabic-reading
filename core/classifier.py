"""Fusion decision classifier combining alignment, VAD, gap, and duration signals.

Extracts fixed-order numeric feature vectors from WordEvent records and trains/evaluates
a scikit-learn classifier with cross-validation once labeled child reading data is gathered.
"""

from __future__ import annotations

from pathlib import Path
from typing import Dict, List, Sequence, Tuple

import numpy as np

FEATURE_NAMES: Tuple[str, ...] = (
    "score",
    "duration",
    "rel_duration",
    "pre_gap",
    "pre_gap_has_speech",
    "post_gap",
    "post_gap_has_speech",
    "word_len",
    "is_last_word",
    "prev_low_score",
)


def extract_features(events: Sequence[dict]) -> np.ndarray:
    """Convert a passage's WordEvent dicts into an (N, len(FEATURE_NAMES)) float32 matrix."""
    n = len(events)
    rows: List[List[float]] = []
    for idx, ev in enumerate(events):
        prev_low = 1.0 if (idx > 0 and float(events[idx - 1].get("score", 0.0)) < -0.45) else 0.0
        rows.append([
            float(ev.get("score", 0.0)),
            float(ev.get("duration", 0.0)),
            float(ev.get("rel_duration", 1.0)),
            float(ev.get("pre_gap", 0.0)),
            1.0 if ev.get("pre_gap_has_speech") else 0.0,
            float(ev.get("post_gap", 0.0)),
            1.0 if ev.get("post_gap_has_speech") else 0.0,
            float(len(ev.get("word", ""))),
            1.0 if idx == n - 1 else 0.0,
            prev_low,
        ])
    return np.asarray(rows, dtype=np.float32)


class FusionClassifier:
    """Binary or multi-class error/disfluency fusion model over alignment+VAD features."""

    def __init__(self) -> None:
        self.model = None

    def fit_and_eval(self, X: np.ndarray, y: np.ndarray, folds: int = 5) -> Dict[str, float]:
        """Train a regularized gradient-boosted/random-forest fusion classifier with CV."""
        from sklearn.ensemble import RandomForestClassifier
        from sklearn.metrics import f1_score, precision_score, recall_score
        from sklearn.model_selection import StratifiedKFold, cross_val_predict

        unique, counts = np.unique(y, return_counts=True)
        if len(unique) < 2:
            raise ValueError("Need at least two label classes to train fusion classifier.")

        n_splits = max(2, min(folds, int(counts.min())))
        clf = RandomForestClassifier(
            n_estimators=150,
            max_depth=6,
            class_weight="balanced",
            random_state=42,
        )
        cv = StratifiedKFold(n_splits=n_splits, shuffle=True, random_state=42)
        preds = cross_val_predict(clf, X, y, cv=cv)

        clf.fit(X, y)
        self.model = clf
        return {
            "precision": round(float(precision_score(y, preds, zero_division=0)), 4),
            "recall": round(float(recall_score(y, preds, zero_division=0)), 4),
            "f1": round(float(f1_score(y, preds, zero_division=0)), 4),
            "samples": int(len(y)),
            "folds": int(n_splits),
        }

    def predict_proba(self, events: Sequence[dict]) -> np.ndarray:
        """Return per-word probability of error/disfluency class (label 1)."""
        if self.model is None:
            raise RuntimeError("FusionClassifier is not trained or loaded.")
        X = extract_features(events)
        return self.model.predict_proba(X)[:, 1]

    def save(self, path: str | Path) -> None:
        import joblib

        joblib.dump(self.model, path)

    def load(self, path: str | Path) -> None:
        import joblib

        self.model = joblib.load(path)
