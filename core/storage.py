"""Disk persistence for student BKT states, seen sessions, and teacher-confirmed labels."""

from __future__ import annotations

import json
import os
from dataclasses import asdict
from pathlib import Path
from typing import Dict, List, Tuple

from core.tracker import SkillState, SkillTracker

ROOT = Path(__file__).resolve().parents[1]


def get_data_dir() -> Path:
    custom = os.environ.get("DYSLEXIA_DATA_DIR", "").strip()
    path = Path(custom) if custom else (ROOT / "data")
    path.mkdir(parents=True, exist_ok=True)
    return path


def save_student_store(trackers: Dict[str, SkillTracker], seen_sessions: Dict[str, set[str]]) -> None:
    """Persist all students' BKT states and seen session IDs to `student_states.json`."""
    store_path = get_data_dir() / "student_states.json"
    payload = {
        "students": {
            sid: {
                "states": {k: asdict(v) for k, v in tr.states.items()},
                "seen_sessions": sorted(seen_sessions.get(sid, set())),
            }
            for sid, tr in trackers.items()
        }
    }
    tmp_path = store_path.with_suffix(".tmp")
    tmp_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp_path.replace(store_path)


def load_student_store() -> Tuple[Dict[str, SkillTracker], Dict[str, set[str]]]:
    """Load persisted student BKT trackers and seen session sets from disk."""
    store_path = get_data_dir() / "student_states.json"
    trackers: Dict[str, SkillTracker] = {}
    seen_sessions: Dict[str, set[str]] = {}
    if not store_path.exists():
        return trackers, seen_sessions

    try:
        raw = json.loads(store_path.read_text(encoding="utf-8"))
        for sid, data in raw.get("students", {}).items():
            tr = SkillTracker()
            for skill_id, st_dict in data.get("states", {}).items():
                tr.states[skill_id] = SkillState(
                    skill_id=st_dict["skill_id"],
                    p_known=float(st_dict.get("p_known", 0.25)),
                    attempts=int(st_dict.get("attempts", 0)),
                    sessions_seen=int(st_dict.get("sessions_seen", 0)),
                    last_session_id=st_dict.get("last_session_id"),
                    history=list(st_dict.get("history", [])),
                )
            trackers[sid] = tr
            seen_sessions[sid] = set(data.get("seen_sessions", []))
    except Exception:
        return {}, {}

    return trackers, seen_sessions


def load_teacher_labels() -> List[dict]:
    """Load accumulated teacher confirmation/rejection records from `teacher_labels.json`."""
    labels_path = get_data_dir() / "teacher_labels.json"
    if not labels_path.exists():
        return []
    try:
        return json.loads(labels_path.read_text(encoding="utf-8"))
    except Exception:
        return []


def upsert_teacher_labels(existing: List[dict], new_entries: List[dict]) -> List[dict]:
    """Merge new teacher decisions (by session_id + student_id + event_index) and save to disk."""
    by_key: Dict[tuple, dict] = {}
    for item in existing:
        ev_idx = item.get("event", {}).get("index", item.get("word", ""))
        key = (item.get("session_id", ""), item.get("student_id", ""), ev_idx)
        by_key[key] = item
    for item in new_entries:
        ev_idx = item.get("event", {}).get("index", item.get("word", ""))
        key = (item.get("session_id", ""), item.get("student_id", ""), ev_idx)
        by_key[key] = item

    merged = list(by_key.values())
    labels_path = get_data_dir() / "teacher_labels.json"
    tmp_path = labels_path.with_suffix(".tmp")
    tmp_path.write_text(json.dumps(merged, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp_path.replace(labels_path)
    return merged
