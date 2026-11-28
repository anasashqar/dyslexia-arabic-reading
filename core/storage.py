"""SQLite persistence, one database per workspace (`real` and `demo` never mix).

On Hugging Face Spaces `PERSIST_HOOK` (set by `server/hf_entry.py` via `core/hf_sync.py`) is called
after every committed write so the SQLite database and WAV recordings sync to the private dataset.
Child recordings are kept as WAV files next to the database and are deleted together with the child's data.
"""

from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import threading
import time
from dataclasses import asdict
from pathlib import Path
from typing import Callable, Dict, List, Optional

from core.tracker import SkillState, SkillTracker

ROOT = Path(__file__).resolve().parents[1]
PERSIST_HOOK: Optional[Callable[[], None]] = None
CONSENT_VERSION = "v1"
WORKSPACES = ("real", "demo")
DEMO_STUDENTS = ("c1", "c2", "c3", "c4")
DEMO_NAMES = {"c1": "سلمى", "c2": "يوسف", "c3": "ليان", "c4": "عمر"}  # demo workspace only (fictional first names)
NAME_MAX = 30

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS classrooms(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, grade TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS students(code TEXT PRIMARY KEY, age INTEGER, grade TEXT, created_at INTEGER NOT NULL, name TEXT, classroom_id INTEGER);
CREATE TABLE IF NOT EXISTS student_intake(student TEXT PRIMARY KEY, home_dialect TEXT DEFAULT '',
  vision_hearing TEXT DEFAULT 'unknown', schooling TEXT DEFAULT 'regular', family_history INTEGER DEFAULT 0,
  speech_delay INTEGER DEFAULT 0, teacher_flags TEXT DEFAULT '[]', notes TEXT DEFAULT '', updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS consents(id INTEGER PRIMARY KEY AUTOINCREMENT, student TEXT NOT NULL, version TEXT NOT NULL,
  scopes TEXT NOT NULL, by_role TEXT NOT NULL, ts INTEGER NOT NULL, revoked_ts INTEGER);
CREATE TABLE IF NOT EXISTS trackers(student TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, student TEXT NOT NULL, kind TEXT NOT NULL,
  speaker_group TEXT NOT NULL, data_origin TEXT NOT NULL, audio_path TEXT, created_at INTEGER NOT NULL,
  result TEXT NOT NULL, practice TEXT);
CREATE TABLE IF NOT EXISTS labels(session_id TEXT NOT NULL, student TEXT NOT NULL, event_index INTEGER NOT NULL,
  word TEXT, event TEXT NOT NULL, confirmed INTEGER NOT NULL, ts INTEGER NOT NULL, skill_id TEXT, error_type TEXT,
  kind TEXT DEFAULT 'suggestion', code TEXT, PRIMARY KEY(session_id, event_index));
CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, student TEXT,
  kind TEXT, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users(email TEXT PRIMARY KEY, role TEXT NOT NULL, added_by TEXT, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS texts(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, body TEXT NOT NULL, tashkeel TEXT, level TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, role TEXT,
  action TEXT NOT NULL, target TEXT);
CREATE INDEX IF NOT EXISTS idx_sessions_student ON sessions(student, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_labels_student ON labels(student, ts);
CREATE INDEX IF NOT EXISTS idx_consents_student ON consents(student, revoked_ts);
CREATE INDEX IF NOT EXISTS idx_history_student ON history(student, id DESC);
"""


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


class Store:
    """All persistent state of one workspace. Thread-safe (one writer at a time)."""

    def __init__(self, ws: str) -> None:
        if ws not in WORKSPACES:
            raise ValueError("workspace")
        self.ws = ws
        base = get_data_dir() / ws
        base.mkdir(parents=True, exist_ok=True)
        self.base = base
        self.audio_dir = base / "audio"
        self.audio_dir.mkdir(exist_ok=True)
        self.lock = threading.RLock()
        self.db = sqlite3.connect(str(base / "nabrah.db"), check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA synchronous=NORMAL")
        self.db.execute("PRAGMA foreign_keys=ON")
        self.db.executescript(SCHEMA)
        for col in ("skill_id TEXT", "error_type TEXT", "kind TEXT DEFAULT 'suggestion'", "code TEXT"):  # older databases
            try:
                self.db.execute(f"ALTER TABLE labels ADD COLUMN {col}")
            except sqlite3.OperationalError:
                pass
        try:  # older databases: the optional display name of a student
            self.db.execute("ALTER TABLE students ADD COLUMN name TEXT")
        except sqlite3.OperationalError:
            pass
        try:  # older databases: optional classroom assignment
            self.db.execute("ALTER TABLE students ADD COLUMN classroom_id INTEGER")
        except sqlite3.OperationalError:
            pass
        self.db.commit()
        self._trackers: Dict[str, SkillTracker] = {}
        self._seen: Dict[str, set] = {}
        self._load_trackers()
        self._seed_texts()
        if ws == "demo":
            default_cid = self._ensure_demo_classroom()
            if not self.students():
                for code in DEMO_STUDENTS:
                    self._insert_student(code, None, "الثاني", ["demo"], "system", classroom_id=default_cid)
            for code, nm in DEMO_NAMES.items():  # only fills a missing name; never overwrites a rename
                self.db.execute("UPDATE students SET name=? WHERE code=? AND name IS NULL", (nm, code))
            self.db.execute("UPDATE students SET classroom_id=?, grade=CASE WHEN grade='' OR grade IS NULL THEN 'الثاني' ELSE grade END WHERE classroom_id IS NULL", (default_cid,))
            self.db.commit()
            self._seed_demo_intakes()
            self._seed_demo_probe()

    # ---- internals ----
    def _commit(self) -> None:
        self.db.commit()
        _after_write()

    def _load_trackers(self) -> None:
        for row in self.db.execute("SELECT student, data FROM trackers"):
            raw = json.loads(row["data"])
            tr = SkillTracker()
            for skill_id, d in raw.get("states", {}).items():
                tr.states[skill_id] = SkillState(
                    skill_id=d["skill_id"],
                    p_known=float(d.get("p_known", 0.25)),
                    attempts=int(d.get("attempts", 0)),
                    sessions_seen=int(d.get("sessions_seen", 0)),
                    last_session_id=d.get("last_session_id"),
                    history=list(d.get("history", [])),
                )
            self._trackers[row["student"]] = tr
            self._seen[row["student"]] = set(raw.get("seen", []))

    def _seed_demo_intakes(self) -> None:
        """Seed realistic baseline intakes for the demo students (only when missing)."""
        from core.intake import DEMO_INTAKES

        with self.lock:
            for code, data in DEMO_INTAKES.items():
                if self.get_student(code) is None:
                    continue
                if self.db.execute("SELECT 1 FROM student_intake WHERE student=?", (code,)).fetchone():
                    continue
                self.set_intake(code, data)

    def _seed_demo_probe(self, student: str = "c2") -> None:
        """One synthetic letter-sound result in the demo workspace (adult/demo-labelled, no audio, no real child)."""
        from core.letters import PROBE_KIND, demo_result

        sid = f"demo_letters_{student}"
        with self.lock:
            if self.db.execute("SELECT 1 FROM sessions WHERE id=?", (sid,)).fetchone() or self.get_student(student) is None:
                return
            self.put_session(sid, student, demo_result(student, sid), kind=PROBE_KIND, speaker_group="adult", data_origin="demo")

    # ---- reading texts ----
    def _seed_texts(self) -> None:
        """Seed the research-grounded 18-passage leveled Arabic reading library (idempotent & non-destructive).

        Preserves existing rows and any teacher-authored custom texts; fills missing leveled passages
        and upgrades the original 3 sample rows with manually verified tashkeel & grade levels.
        """
        from core.curriculum import LEGACY_AI_TITLES, LEVELED_TEXTS

        with self.lock:
            if self.db.execute("SELECT 1 FROM meta WHERE k='curriculum_v5_barec_synced'").fetchone():
                return
            # Replace legacy AI-authored seeded rows while preserving p1..p3 and custom teacher texts.
            for old_title in LEGACY_AI_TITLES:
                self.db.execute("DELETE FROM texts WHERE title=?", (old_title,))
            existing_rows = self.db.execute("SELECT id, title, body, tashkeel, level FROM texts").fetchall()
            by_body = {r["body"].strip(): dict(r) for r in existing_rows}
            by_title = {r["title"].strip(): dict(r) for r in existing_rows}
            now = int(time.time())
            for item in LEVELED_TEXTS:
                body = item["body"].strip()
                title = item["title"].strip()
                row = by_body.get(body) or by_title.get(title)
                if row:
                    self.db.execute(
                        "UPDATE texts SET title=?, body=?, tashkeel=?, level=? WHERE id=?",
                        (title, body, item["tashkeel"], item["level"], row["id"]),
                    )
                else:
                    self.db.execute(
                        "INSERT INTO texts(title, body, tashkeel, level, created_at) VALUES(?, ?, ?, ?, ?)",
                        (title, body, item["tashkeel"], item["level"], now),
                    )
            self.db.execute("INSERT OR REPLACE INTO meta(k, v) VALUES('curriculum_v2_seeded', '1')")
            self.db.execute("INSERT OR REPLACE INTO meta(k, v) VALUES('curriculum_v3_synced', '1')")
            self.db.execute("INSERT OR REPLACE INTO meta(k, v) VALUES('curriculum_v4_barec_synced', '1')")
            self.db.execute("INSERT OR REPLACE INTO meta(k, v) VALUES('curriculum_v5_barec_synced', '1')")
            self.db.commit()

    def texts(self) -> List[dict]:
        with self.lock:
            return [dict(r) for r in self.db.execute("SELECT id, title, body, tashkeel, level, created_at FROM texts ORDER BY id")]

    def get_text(self, text_id: int) -> Optional[dict]:
        with self.lock:
            row = self.db.execute("SELECT id, title, body, tashkeel, level, created_at FROM texts WHERE id=?", (text_id,)).fetchone()
            return dict(row) if row else None

    def add_text(self, title: str, body: str, tashkeel: Optional[str], level: str) -> dict:
        with self.lock:
            cur = self.db.execute(
                "INSERT INTO texts(title, body, tashkeel, level, created_at) VALUES(?, ?, ?, ?, ?)",
                (title.strip()[:80], body.strip(), tashkeel, level, int(time.time())),
            )
            self._commit()
            return self.get_text(cur.lastrowid)  # type: ignore[return-value]

    def delete_text(self, text_id: int) -> None:
        with self.lock:
            self.db.execute("DELETE FROM texts WHERE id=?", (text_id,))
            self._commit()

    def list_sessions(self, student: str) -> List[dict]:
        """Sessions of one student, newest first, with their parsed result."""
        with self.lock:
            rows = self.db.execute(
                "SELECT id, kind, speaker_group, data_origin, created_at, result FROM sessions WHERE student=? ORDER BY created_at DESC, rowid DESC",
                (student,),
            ).fetchall()
            return [
                {"id": r["id"], "kind": r["kind"], "speaker_group": r["speaker_group"], "data_origin": r["data_origin"],
                 "created_at": r["created_at"], "result": json.loads(r["result"])}
                for r in rows
            ]

    def sessions_of_kind(self, kind: str) -> List[dict]:
        """Sessions of one kind across all owners, newest first (the teacher's self-tests live under the owner `_selftest`)."""
        with self.lock:
            rows = self.db.execute(
                "SELECT id, student, kind, speaker_group, data_origin, created_at, result FROM sessions WHERE kind=? ORDER BY created_at DESC, rowid DESC",
                (kind,),
            ).fetchall()
            return [{"id": r["id"], "student": r["student"], "kind": r["kind"], "speaker_group": r["speaker_group"],
                     "data_origin": r["data_origin"], "created_at": r["created_at"], "result": json.loads(r["result"])} for r in rows]

    # ---- trackers (BKT) ----
    def tracker(self, student: str) -> SkillTracker:
        with self.lock:
            if student not in self._trackers:
                self._trackers[student] = SkillTracker()
            return self._trackers[student]

    def seen(self, student: str) -> set:
        with self.lock:
            return self._seen.setdefault(student, set())

    def save_tracker(self, student: str) -> None:
        with self.lock:
            tr = self.tracker(student)
            payload = {"states": {k: asdict(v) for k, v in tr.states.items()}, "seen": sorted(self.seen(student))}
            self.db.execute(
                "INSERT INTO trackers(student, data) VALUES(?, ?) ON CONFLICT(student) DO UPDATE SET data=excluded.data",
                (student, json.dumps(payload, ensure_ascii=False)),
            )
            self._commit()

    def reset_tracker(self, student: str) -> None:
        with self.lock:
            self._trackers[student] = SkillTracker()
            self._seen[student] = set()
            self.save_tracker(student)

    # ---- classrooms ----
    def _ensure_demo_classroom(self) -> int:
        row = self.db.execute("SELECT id FROM classrooms ORDER BY id LIMIT 1").fetchone()
        if row:
            return int(row["id"])
        cur = self.db.execute(
            "INSERT INTO classrooms(name, grade, created_at) VALUES(?, ?, ?)",
            ("الثاني أ", "الثاني", int(time.time())),
        )
        self.db.commit()
        return int(cur.lastrowid)

    def classrooms(self) -> List[dict]:
        with self.lock:
            rows = self.db.execute("SELECT id, name, grade, created_at FROM classrooms ORDER BY id").fetchall()
            return [{"id": int(r["id"]), "name": r["name"], "grade": r["grade"], "created_at": r["created_at"]} for r in rows]

    def get_classroom(self, cid: int) -> Optional[dict]:
        with self.lock:
            r = self.db.execute("SELECT id, name, grade, created_at FROM classrooms WHERE id=?", (int(cid),)).fetchone()
            return {"id": int(r["id"]), "name": r["name"], "grade": r["grade"], "created_at": r["created_at"]} if r else None

    def create_classroom(self, name: str, grade: str = "الثاني") -> dict:
        from core.intake import GRADES

        clean_name = " ".join((name or "").split())[:30]
        if not clean_name:
            raise ValueError("اسم الصف مطلوب")
        clean_grade = (grade or "").strip()
        if clean_grade not in GRADES:
            clean_grade = "الثاني"
        now = int(time.time())
        with self.lock:
            cur = self.db.execute(
                "INSERT INTO classrooms(name, grade, created_at) VALUES(?, ?, ?)",
                (clean_name, clean_grade, now),
            )
            self._commit()
            return self.get_classroom(int(cur.lastrowid))  # type: ignore[return-value]

    def delete_classroom(self, cid: int) -> None:
        with self.lock:
            self.db.execute("UPDATE students SET classroom_id=NULL WHERE classroom_id=?", (int(cid),))
            self.db.execute("DELETE FROM classrooms WHERE id=?", (int(cid),))
            self._commit()

    # ---- students and consent ----
    def _consent_row(self, code: str) -> Optional[sqlite3.Row]:
        return self.db.execute(
            "SELECT * FROM consents WHERE student=? AND revoked_ts IS NULL ORDER BY id DESC LIMIT 1", (code,)
        ).fetchone()

    def _student_dict(self, row: sqlite3.Row) -> dict:
        c = self._consent_row(row["code"])
        cid = row["classroom_id"] if "classroom_id" in row.keys() else None
        cname = ""
        if cid is not None:
            cr = self.db.execute("SELECT name FROM classrooms WHERE id=?", (cid,)).fetchone()
            cname = cr["name"] if cr else ""
        return {
            "code": row["code"],
            "age": row["age"],
            "grade": row["grade"],
            "name": row["name"] or "",
            "classroom_id": int(cid) if cid is not None else None,
            "classroom_name": cname,
            "created_at": row["created_at"],
            "consent": c is not None,
            "consent_scopes": json.loads(c["scopes"]) if c else [],
            "consent_ts": c["ts"] if c else None,
            "consent_version": c["version"] if c else None,
        }

    def students(self) -> List[dict]:
        with self.lock:
            rows = self.db.execute("SELECT * FROM students ORDER BY created_at, code").fetchall()
            return [self._student_dict(r) for r in rows]

    def get_student(self, code: str) -> Optional[dict]:
        with self.lock:
            row = self.db.execute("SELECT * FROM students WHERE code=?", (code,)).fetchone()
            return self._student_dict(row) if row else None

    def _next_code(self) -> str:
        row = self.db.execute("SELECT v FROM meta WHERE k='next_code'").fetchone()
        n = int(row["v"]) if row else 1
        while self.db.execute("SELECT 1 FROM students WHERE code=?", (f"c{n}",)).fetchone():  # the demo workspace seeds c1..c4 itself
            n += 1
        self.db.execute("INSERT INTO meta(k, v) VALUES('next_code', ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", (str(n + 1),))
        return f"c{n}"  # codes are never reused, even after a deletion

    @staticmethod
    def clean_name(name: Optional[str]) -> str:
        return " ".join((name or "").split())[:NAME_MAX]

    def _insert_student(self, code: Optional[str], age: Optional[int], grade: str, scopes: List[str], by: str, name: str = "", classroom_id: Optional[int] = None) -> dict:
        code = code or self._next_code()
        now = int(time.time())
        self.db.execute(
            "INSERT INTO students(code, age, grade, created_at, name, classroom_id) VALUES(?, ?, ?, ?, ?, ?)",
            (code, age, grade, now, self.clean_name(name) or None, classroom_id),
        )
        self.db.execute(
            "INSERT INTO consents(student, version, scopes, by_role, ts) VALUES(?, ?, ?, ?, ?)",
            (code, CONSENT_VERSION, json.dumps(scopes), by, now),
        )
        self._commit()
        return self.get_student(code)  # type: ignore[return-value]

    def register_student(self, age: Optional[int], grade: str, consent: bool, scopes: Optional[List[str]], by: str, name: str = "", classroom_id: Optional[int] = None) -> dict:
        """Create the next child code. Parental consent must be explicitly confirmed and is recorded."""
        if not consent:
            raise ValueError("يجب تأكيد موافقة ولي الأمر قبل تسجيل الطالب")
        scopes = [s for s in (scopes or ["record", "store"]) if s in ("record", "store", "research")]
        if "record" not in scopes:
            scopes.insert(0, "record")
        with self.lock:
            cid = None
            clean_grade = (grade or "").strip()[:20]
            if classroom_id is not None:
                cr = self.get_classroom(classroom_id)
                if cr:
                    cid = cr["id"]
                    if not clean_grade:
                        clean_grade = cr["grade"]
            row = self._insert_student(None, age, clean_grade, scopes, by, name, classroom_id=cid)
            self.save_tracker(row["code"])
            return row

    def set_name(self, code: str, name: str) -> dict:
        with self.lock:
            if self.get_student(code) is None:
                raise KeyError(code)
            self.db.execute("UPDATE students SET name=? WHERE code=?", (self.clean_name(name) or None, code))
            self._commit()
            return self.get_student(code)  # type: ignore[return-value]

    # ---- baseline intake (first-time classroom screening context) ----
    def get_intake(self, code: str) -> Optional[dict]:
        with self.lock:
            row = self.db.execute("SELECT * FROM student_intake WHERE student=?", (code,)).fetchone()
            if not row:
                return None
            return {
                "student": row["student"],
                "home_dialect": row["home_dialect"] or "",
                "vision_hearing": row["vision_hearing"] or "unknown",
                "schooling": row["schooling"] or "regular",
                "family_history": bool(row["family_history"]),
                "speech_delay": bool(row["speech_delay"]),
                "teacher_flags": json.loads(row["teacher_flags"] or "[]"),
                "notes": row["notes"] or "",
                "updated_at": row["updated_at"],
            }

    def set_intake(self, code: str, raw: dict) -> dict:
        from core.intake import normalize

        with self.lock:
            if self.get_student(code) is None:
                raise KeyError(code)
            d = normalize(raw)
            now = int(time.time())
            self.db.execute(
                "INSERT INTO student_intake(student, home_dialect, vision_hearing, schooling, family_history, speech_delay, teacher_flags, notes, updated_at) "
                "VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(student) DO UPDATE SET "
                "home_dialect=excluded.home_dialect, vision_hearing=excluded.vision_hearing, schooling=excluded.schooling, "
                "family_history=excluded.family_history, speech_delay=excluded.speech_delay, teacher_flags=excluded.teacher_flags, "
                "notes=excluded.notes, updated_at=excluded.updated_at",
                (code, d["home_dialect"], d["vision_hearing"], d["schooling"], 1 if d["family_history"] else 0,
                 1 if d["speech_delay"] else 0, json.dumps(d["teacher_flags"], ensure_ascii=False), d["notes"], now),
            )
            self._commit()
            return self.get_intake(code)  # type: ignore[return-value]

    def all_intakes(self) -> Dict[str, dict]:
        with self.lock:
            out: Dict[str, dict] = {}
            for row in self.db.execute("SELECT * FROM student_intake").fetchall():
                out[row["student"]] = {
                    "student": row["student"],
                    "home_dialect": row["home_dialect"] or "",
                    "vision_hearing": row["vision_hearing"] or "unknown",
                    "schooling": row["schooling"] or "regular",
                    "family_history": bool(row["family_history"]),
                    "speech_delay": bool(row["speech_delay"]),
                    "teacher_flags": json.loads(row["teacher_flags"] or "[]"),
                    "notes": row["notes"] or "",
                    "updated_at": row["updated_at"],
                }
            return out

    def dataset_stats(self) -> dict:
        """Readiness counters for training/calibration data collection."""
        with self.lock:
            stu_n = self.db.execute("SELECT COUNT(*) FROM students").fetchone()[0]
            intake_n = self.db.execute("SELECT COUNT(*) FROM student_intake").fetchone()[0]
            child_sess = self.db.execute("SELECT COUNT(*) FROM sessions WHERE speaker_group='child'").fetchone()[0]
            adult_sess = self.db.execute("SELECT COUNT(*) FROM sessions WHERE speaker_group='adult'").fetchone()[0]
            audio_n = self.db.execute("SELECT COUNT(*) FROM sessions WHERE audio_path IS NOT NULL AND audio_path != ''").fetchone()[0]
            labels_n = self.db.execute("SELECT COUNT(*) FROM labels").fetchone()[0]
            child_labels = self.db.execute(
                "SELECT COUNT(*) FROM labels l JOIN sessions s ON s.id=l.session_id WHERE s.speaker_group='child'"
            ).fetchone()[0]
            child_speakers = self.db.execute(
                "SELECT COUNT(DISTINCT student) FROM sessions WHERE speaker_group='child' AND kind NOT IN ('reread','selftest_letters')"
            ).fetchone()[0]
            return {
                "workspace": self.ws,
                "students": stu_n,
                "intakes_completed": intake_n,
                "child_speakers": child_speakers,
                "child_sessions": child_sess,
                "adult_sessions": adult_sess,
                "recordings": audio_n,
                "labels_total": labels_n,
                "child_labels": child_labels,
                "target_children_for_loco": 3,
                "target_labels_for_calibration": 60,
            }

    def reset_workspace(self, role: str) -> dict:
        """Wipe all student/session/recording/label state for a clean start (keeps allowed teacher accounts and texts)."""
        with self.lock:
            files = 0
            for p in list(self.audio_dir.glob("*.wav")):
                try:
                    p.unlink()
                    files += 1
                except OSError:
                    pass
            counts = {
                "students": self.db.execute("DELETE FROM students").rowcount,
                "sessions": self.db.execute("DELETE FROM sessions").rowcount,
                "labels": self.db.execute("DELETE FROM labels").rowcount,
                "recordings": files,
            }
            for tbl in ("student_intake", "consents", "trackers", "history"):
                self.db.execute(f"DELETE FROM {tbl}")
            self.db.execute("DELETE FROM meta WHERE k IN ('next_code', 'inbox_seed', 'history_seed')")
            self._trackers.clear()
            self._seen.clear()
            self.db.execute(
                "INSERT INTO audit(ts, role, action, target) VALUES(?, ?, 'reset_workspace', ?)",
                (int(time.time()), role, self.ws),
            )
            if self.ws == "demo":
                for code in DEMO_STUDENTS:
                    self._insert_student(code, None, "", ["demo"], "system", DEMO_NAMES.get(code, ""))
                self._seed_demo_intakes()
                self._seed_demo_probe()
            else:
                self._commit()
            return counts

    def set_consent(self, code: str, scopes: List[str], by: str) -> dict:
        with self.lock:
            if self.get_student(code) is None:
                raise KeyError(code)
            self.db.execute("UPDATE consents SET revoked_ts=? WHERE student=? AND revoked_ts IS NULL", (int(time.time()), code))
            self.db.execute(
                "INSERT INTO consents(student, version, scopes, by_role, ts) VALUES(?, ?, ?, ?, ?)",
                (code, CONSENT_VERSION, json.dumps(scopes), by, int(time.time())),
            )
            self._commit()
            return self.get_student(code)  # type: ignore[return-value]

    def revoke_consent(self, code: str) -> dict:
        with self.lock:
            self.db.execute("UPDATE consents SET revoked_ts=? WHERE student=? AND revoked_ts IS NULL", (int(time.time()), code))
            self._commit()
            return self.get_student(code)  # type: ignore[return-value]

    def delete_student(self, code: str, role: str) -> dict:
        """Erase everything about a child: sessions, recordings, labels, history, BKT, consents."""
        with self.lock:
            if self.get_student(code) is None:
                raise KeyError(code)
            sess = self.db.execute("SELECT id, audio_path FROM sessions WHERE student=?", (code,)).fetchall()
            files = 0
            for r in sess:
                if r["audio_path"]:
                    p = self.audio_dir / r["audio_path"]
                    if p.exists():
                        p.unlink()
                        files += 1
            counts = {"sessions": len(sess), "recordings": files}
            counts["labels"] = self.db.execute("DELETE FROM labels WHERE student=?", (code,)).rowcount
            self.db.execute("DELETE FROM sessions WHERE student=?", (code,))
            self.db.execute("DELETE FROM history WHERE student=?", (code,))
            self.db.execute("DELETE FROM trackers WHERE student=?", (code,))
            self.db.execute("DELETE FROM consents WHERE student=?", (code,))
            self.db.execute("DELETE FROM student_intake WHERE student=?", (code,))
            self.db.execute("DELETE FROM students WHERE code=?", (code,))
            self._trackers.pop(code, None)
            self._seen.pop(code, None)
            self.db.execute(
                "INSERT INTO audit(ts, role, action, target) VALUES(?, ?, 'delete_student', ?)", (int(time.time()), role, code)
            )
            self._commit()
            return counts

    # ---- sessions, practice, audio ----
    def put_session(self, sid: str, student: str, result: dict, kind: str = "live", speaker_group: str = "child",
                    data_origin: str = "live", audio_path: Optional[str] = None, created_at: Optional[int] = None) -> None:
        with self.lock:
            old = self.db.execute("SELECT audio_path, created_at FROM sessions WHERE id=?", (sid,)).fetchone()
            created = old["created_at"] if old else int(created_at or time.time())
            audio_path = audio_path or (old["audio_path"] if old else None)
            self.db.execute(
                "INSERT INTO sessions(id, student, kind, speaker_group, data_origin, audio_path, created_at, result) "
                "VALUES(?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET result=excluded.result, "
                "audio_path=excluded.audio_path, kind=excluded.kind, speaker_group=excluded.speaker_group, "
                "data_origin=excluded.data_origin",
                (sid, student, kind, speaker_group, data_origin, audio_path, created, json.dumps(result, ensure_ascii=False)),
            )
            self._commit()

    def get_session(self, sid: str) -> Optional[dict]:
        with self.lock:
            row = self.db.execute("SELECT result FROM sessions WHERE id=?", (sid,)).fetchone()
            return json.loads(row["result"]) if row else None

    def session_meta(self, sid: str) -> Optional[dict]:
        with self.lock:
            row = self.db.execute(
                "SELECT id, student, kind, speaker_group, data_origin, audio_path, created_at FROM sessions WHERE id=?", (sid,)
            ).fetchone()
            return dict(row) if row else None

    def put_practice(self, sid: str, payload: Optional[dict]) -> None:
        with self.lock:
            self.db.execute(
                "UPDATE sessions SET practice=? WHERE id=?",
                (json.dumps(payload, ensure_ascii=False) if payload is not None else None, sid),
            )
            self._commit()

    def get_practice(self, sid: str) -> Optional[dict]:
        with self.lock:
            row = self.db.execute("SELECT practice FROM sessions WHERE id=?", (sid,)).fetchone()
            return json.loads(row["practice"]) if row and row["practice"] else None

    def save_audio(self, sid: str, wav_bytes: bytes) -> str:
        name = hashlib.sha1(f"{self.ws}:{sid}".encode("utf-8")).hexdigest()[:20] + ".wav"
        (self.audio_dir / name).write_bytes(wav_bytes)
        return name

    def audio_file(self, sid: str) -> Optional[Path]:
        meta = self.session_meta(sid)
        if not meta or not meta["audio_path"]:
            return None
        p = self.audio_dir / meta["audio_path"]
        return p if p.exists() else None

    # ---- labels ----
    def upsert_labels(self, entries: List[dict]) -> None:
        with self.lock:
            now = int(time.time())
            for e in entries:
                ev = e.get("event", {})
                self.db.execute(
                    "INSERT INTO labels(session_id, student, event_index, word, event, confirmed, ts, skill_id, error_type, kind, code) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) "
                    "ON CONFLICT(session_id, event_index) DO UPDATE SET confirmed=excluded.confirmed, ts=excluded.ts, event=excluded.event, "
                    "skill_id=excluded.skill_id, error_type=excluded.error_type, kind=excluded.kind, code=excluded.code",
                    (e["session_id"], e["student_id"], int(ev.get("index", -1)), e.get("word", ""),
                     json.dumps(ev, ensure_ascii=False), 1 if e["teacher_confirmed"] else 0, now,
                     e.get("skill_id"), e.get("error_type"), e.get("kind", "suggestion"), e.get("code")),
                )
            self._commit()

    def labels(self) -> List[dict]:
        with self.lock:
            rows = self.db.execute("SELECT * FROM labels ORDER BY ts, session_id, event_index").fetchall()
            return [
                {"session_id": r["session_id"], "student_id": r["student"], "word": r["word"],
                 "event": json.loads(r["event"]), "teacher_confirmed": bool(r["confirmed"]), "ts": r["ts"],
                 "skill_id": r["skill_id"], "error_type": r["error_type"], "kind": r["kind"], "code": r["code"]}
                for r in rows
            ]

    # ---- history and audit ----
    def append_history(self, entry: dict) -> None:
        with self.lock:
            self.db.execute(
                "INSERT INTO history(ts, student, kind, data) VALUES(?, ?, ?, ?)",
                (int(time.time()), entry.get("student_id"), entry.get("kind"), json.dumps(entry, ensure_ascii=False)),
            )
            self._commit()

    def history(self, student: str = "", limit: int = 40) -> List[dict]:
        with self.lock:
            if student:
                rows = self.db.execute("SELECT ts, data FROM history WHERE student=? ORDER BY id DESC LIMIT ?", (student, limit))
            else:
                rows = self.db.execute("SELECT ts, data FROM history ORDER BY id DESC LIMIT ?", (limit,))
            return [{**json.loads(r["data"]), "ts": r["ts"]} for r in rows.fetchall()]

    # ---- settings and evaluation input ----
    def get_meta(self, key: str, default=None):
        with self.lock:
            row = self.db.execute("SELECT v FROM meta WHERE k=?", (key,)).fetchone()
            return json.loads(row["v"]) if row else default

    def set_meta(self, key: str, value) -> None:
        with self.lock:
            self.db.execute("INSERT INTO meta(k, v) VALUES(?, ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", (key, json.dumps(value)))
            self._commit()

    def eval_sessions(self, group: str) -> List[dict]:
        """Sessions of one speaker group in the shape `core.evaluation` expects."""
        with self.lock:
            rows = self.db.execute(
                "SELECT id, student, result FROM sessions WHERE speaker_group=? AND kind NOT IN ('reread', 'probe_letters', 'selftest_letters')", (group,)
            ).fetchall()
        out = []
        for r in rows:
            res = json.loads(r["result"])
            out.append({
                "id": r["id"], "student": r["student"], "events": res.get("events", []),
                "diagnostics": res.get("diagnostics", []), "missed": res.get("missed", []),
                "review_complete": bool(res.get("review_complete")),
            })
        return out

    # ---- allowed teacher accounts ----
    def users(self) -> List[dict]:
        with self.lock:
            return [dict(r) for r in self.db.execute("SELECT email, role, added_by, ts FROM users ORDER BY ts")]

    def has_user(self, email: str) -> bool:
        with self.lock:
            return self.db.execute("SELECT 1 FROM users WHERE email=?", (email.lower(),)).fetchone() is not None

    def add_user(self, email: str, by: str) -> None:
        with self.lock:
            self.db.execute(
                "INSERT INTO users(email, role, added_by, ts) VALUES(?, 'teacher', ?, ?) ON CONFLICT(email) DO NOTHING",
                (email.strip().lower(), by, int(time.time())),
            )
            self._commit()

    def remove_user(self, email: str) -> None:
        with self.lock:
            self.db.execute("DELETE FROM users WHERE email=?", (email.strip().lower(),))
            self._commit()

    def backup_to(self, dest: Path) -> None:
        with self.lock:
            out = sqlite3.connect(str(dest))
            try:
                self.db.backup(out)
            finally:
                out.close()


_STORES: Dict[str, Store] = {}
_STORES_LOCK = threading.Lock()


def get_store(ws: str = "real") -> Store:
    """One Store per workspace per data directory."""
    key = f"{get_data_dir()}|{ws}"
    with _STORES_LOCK:
        if key not in _STORES:
            _STORES[key] = Store(ws)
        return _STORES[key]


def load_teacher_labels() -> List[dict]:
    """Labels of the real workspace (used by the offline evaluation scripts)."""
    return get_store("real").labels()
