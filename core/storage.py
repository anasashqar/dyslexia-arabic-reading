"""Disk persistence: student BKT states, teacher labels, student registry, and session history.

On Modal the data directory is a persistent Volume; `PERSIST_HOOK` (set by the Modal wrapper) is called
after every write so the Volume is committed and survives container restarts.
"""

from __future__ import annotations

import json
import os
import re
import time
from dataclasses import asdict
from pathlib import Path
from typing import Callable, Dict, List, Optional, Tuple

from core.tracker import SkillState, SkillTracker

ROOT = Path(__file__).resolve().parents[1]
PERSIST_HOOK: Optional[Callable[[], None]] = None

DEFAULT_STUDENTS = ("c1", "c2", "c3", "c4")


def get_data_dir() -> Path:
    custom = os.environ.get("DYSLEXIA_DATA_DIR", "").strip()
    path = Path(custom) if custom else (ROOT / "data")
    path.mkdir(parents=True, exist_ok=True)
    return path


def _after_write() -> None:
    if PERSIST_HOOK is not None:
        try:
            PERSIST_HOOK()
        except Exception:
            pass


def _write_json(path: Path, payload) -> None:
    tmp_path = path.with_suffix(".tmp")
    tmp_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp_path.replace(path)
    _after_write()


def _read_json(path: Path, default):
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


def save_student_store(trackers: Dict[str, SkillTracker], seen_sessions: Dict[str, set[str]]) -> None:
    """Persist all students' BKT states and seen session IDs to `student_states.json`."""
    payload = {
        "students": {
            sid: {
                "states": {k: asdict(v) for k, v in tr.states.items()},
                "seen_sessions": sorted(seen_sessions.get(sid, set())),
            }
            for sid, tr in trackers.items()
        }
    }
    _write_json(get_data_dir() / "student_states.json", payload)


def load_student_store() -> Tuple[Dict[str, SkillTracker], Dict[str, set[str]]]:
    """Load persisted student BKT trackers and seen session sets from disk."""
    raw = _read_json(get_data_dir() / "student_states.json", None)
    trackers: Dict[str, SkillTracker] = {}
    seen_sessions: Dict[str, set[str]] = {}
    if not raw:
        return trackers, seen_sessions
    try:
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
    return _read_json(get_data_dir() / "teacher_labels.json", [])


def upsert_teacher_labels(existing: List[dict], new_entries: List[dict]) -> List[dict]:
    """Merge new teacher decisions (by session_id + student_id + event_index) and save to disk."""
    by_key: Dict[tuple, dict] = {}
    for item in list(existing) + list(new_entries):
        ev_idx = item.get("event", {}).get("index", item.get("word", ""))
        by_key[(item.get("session_id", ""), item.get("student_id", ""), ev_idx)] = item
    merged = list(by_key.values())
    _write_json(get_data_dir() / "teacher_labels.json", merged)
    return merged


# ----- Student registry (child codes only, parental consent required) -----

_CODE_RE = re.compile(r"^c\d{1,3}$")


def load_students() -> List[dict]:
    """Return registered students; seeds c1..c4 (consent recorded as pending) on first use."""
    path = get_data_dir() / "students.json"
    rows = _read_json(path, None)
    if rows is None:
        rows = [
            {"code": c, "age": None, "grade": "", "consent": False, "created_at": int(time.time())}
            for c in DEFAULT_STUDENTS
        ]
        _write_json(path, rows)
    return rows


def register_student(age: Optional[int], grade: str, consent: bool) -> dict:
    """Create the next child code (c5, c6, ...). Parental consent must be explicitly confirmed."""
    if not consent:
        raise ValueError("يجب تأكيد موافقة ولي الأمر قبل تسجيل الطالب")
    rows = load_students()
    nums = [int(r["code"][1:]) for r in rows if _CODE_RE.match(r["code"])]
    code = f"c{(max(nums) if nums else 0) + 1}"
    row = {
        "code": code,
        "age": age,
        "grade": (grade or "").strip()[:20],
        "consent": True,
        "created_at": int(time.time()),
    }
    rows.append(row)
    _write_json(get_data_dir() / "students.json", rows)
    return row


# ----- Session history (reading -> confirmation -> reread outcomes) -----


def load_history() -> List[dict]:
    return _read_json(get_data_dir() / "history.json", [])


def append_history(entry: dict) -> None:
    rows = load_history()
    entry = {**entry, "ts": int(time.time())}
    rows.append(entry)
    _write_json(get_data_dir() / "history.json", rows[-2000:])


# ----- Ephemeral-safe session cache (prevents 404 across serverless restarts) -----


def _strip_audio_data(sess: dict) -> dict:
    clean = dict(sess)
    if str(clean.get("audio_url", "")).startswith("data:"):
        clean["audio_url"] = ""
    return clean


def load_sessions_cache() -> Tuple[Dict[str, dict], Dict[str, dict]]:
    raw = _read_json(get_data_dir() / "sessions_cache.json", {})
    pending = raw.get("pending", {}) if isinstance(raw, dict) else {}
    practice = raw.get("practice", {}) if isinstance(raw, dict) else {}
    return dict(pending), dict(practice)


def save_sessions_cache(pending: Dict[str, dict], practice: Dict[str, dict]) -> None:
    keep_keys = list(pending.keys())[-40:]
    p_trimmed = {k: _strip_audio_data(pending[k]) for k in keep_keys}
    pr_keys = list(practice.keys())[-40:]
    pr_trimmed = {k: dict(practice[k]) for k in pr_keys}
    _write_json(get_data_dir() / "sessions_cache.json", {"pending": p_trimmed, "practice": pr_trimmed})
