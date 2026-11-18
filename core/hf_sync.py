"""Backup / restore of the data directory to a private Hugging Face dataset repo.

A Hugging Face Space has an ephemeral disk, so after every committed write (`core.storage.PERSIST_HOOK`)
a debounced background thread uploads a consistent snapshot of each workspace database (SQLite backup API)
plus any new or changed child recordings. On start `restore()` pulls the snapshot back.

Layout inside the dataset: `<ws>/nabrah.db` and `<ws>/audio/<name>.wav` (ws = real | demo).
The token is read from the `HF_TOKEN` environment variable only (a Space secret); it is never stored.
Nothing here may break the request path: every error is logged and swallowed.
"""

from __future__ import annotations

import os
import shutil
import sqlite3
import tempfile
import threading
import time
from pathlib import Path
from typing import Dict, Optional, Tuple

WORKSPACES = ("real", "demo")
DB_NAME = "nabrah.db"
DEFAULT_REPO = "anasashqar/nabrah-data"

DELAY = float(os.environ.get("NABRAH_BACKUP_DELAY", "20"))  # seconds of quiet before an upload
MAX_WAIT = float(os.environ.get("NABRAH_BACKUP_MAX_WAIT", "120"))  # never postpone longer than this

_lock = threading.RLock()  # protects the scheduler state below
_backup_lock = threading.Lock()  # one upload at a time
_deadline = 0.0
_first_pending = 0.0
_worker: Optional[threading.Thread] = None
_manifest: Dict[str, Tuple[int, int]] = {}  # "<ws>/audio/<name>" -> (size, mtime_ns) already in the dataset
_disabled_reason: Optional[str] = None
_repo_ready = False


def log(msg: str) -> None:
    print(f"[hf_sync] {msg}", flush=True)


def repo_id() -> str:
    return os.environ.get("NABRAH_DATA_REPO", "").strip() or DEFAULT_REPO


def token() -> str:
    return os.environ.get("HF_TOKEN", "").strip()


def enabled() -> bool:
    return bool(token()) and _disabled_reason is None


def data_dir() -> Path:
    from core.storage import get_data_dir

    return get_data_dir()


def _make_api():
    from huggingface_hub import HfApi

    return HfApi(token=token())


def _snapshot_download(**kwargs):
    from huggingface_hub import snapshot_download

    return snapshot_download(token=token(), **kwargs)


def disable(reason: str) -> None:
    """Stop all backups (used when a restore failed: never overwrite the dataset with an empty disk)."""
    global _disabled_reason
    _disabled_reason = reason
    log(f"backups disabled: {reason}")


def _audio_key(ws: str, name: str) -> str:
    return f"{ws}/audio/{name}"


def _sig(p: Path) -> Tuple[int, int]:
    st = p.stat()
    return (st.st_size, st.st_mtime_ns)


def _snapshot_db(src: Path, dst: Path) -> None:
    """Consistent copy of a live SQLite database through the backup API."""
    dst.parent.mkdir(parents=True, exist_ok=True)
    s = sqlite3.connect(f"file:{src.as_posix()}?mode=ro", uri=True, timeout=30)
    d = sqlite3.connect(str(dst))
    try:
        s.backup(d)
    finally:
        d.close()
        s.close()


def backup_now() -> Optional[dict]:
    """Upload DB snapshots and new/changed audio. Returns a summary, or None when disabled or nothing to do."""
    global _repo_ready
    if not token():
        return None
    if _disabled_reason is not None:
        log(f"skip backup ({_disabled_reason})")
        return None
    with _backup_lock:
        base = data_dir()
        api = _make_api()
        rid = repo_id()
        if not _repo_ready:
            api.create_repo(repo_id=rid, repo_type="dataset", private=True, exist_ok=True)
            _repo_ready = True
        stage = Path(tempfile.mkdtemp(prefix="nabrah_backup_"))
        try:
            dbs, new_audio = 0, {}
            present = set()
            for ws in WORKSPACES:
                wdir = base / ws
                db = wdir / DB_NAME
                if db.exists():
                    _snapshot_db(db, stage / ws / DB_NAME)
                    dbs += 1
                adir = wdir / "audio"
                if adir.is_dir():
                    for f in adir.glob("*.wav"):
                        key = _audio_key(ws, f.name)
                        present.add(key)
                        try:
                            sig = _sig(f)
                        except OSError:
                            continue
                        if _manifest.get(key) != sig:
                            dest = stage / ws / "audio" / f.name
                            dest.parent.mkdir(parents=True, exist_ok=True)
                            shutil.copy2(f, dest)
                            new_audio[key] = sig
            # recordings deleted locally (a child's data was erased) must also leave the dataset
            gone = sorted(k for k in _manifest if k not in present)
            if dbs == 0 and not new_audio and not gone:
                return None
            stamp = time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime())
            if dbs or new_audio:
                api.upload_folder(
                    repo_id=rid,
                    repo_type="dataset",
                    folder_path=str(stage),
                    commit_message=f"backup {stamp} UTC ({dbs} db, {len(new_audio)} audio)",
                )
            if gone:
                api.delete_files(
                    repo_id=rid,
                    repo_type="dataset",
                    delete_patterns=gone,
                    commit_message=f"erase {len(gone)} recording(s) {stamp} UTC",
                )
            _manifest.update(new_audio)
            for k in gone:
                _manifest.pop(k, None)
            return {"db": dbs, "audio": sorted(new_audio), "deleted": gone}
        finally:
            shutil.rmtree(stage, ignore_errors=True)


def _safe_backup() -> None:
    try:
        res = backup_now()
        if res:
            log(f"uploaded {res['db']} db, {len(res['audio'])} audio, deleted {len(res['deleted'])}")
    except Exception as exc:  # never crash the app because of a backup
        log(f"backup failed: {type(exc).__name__}: {exc}")


def _run() -> None:
    global _worker, _first_pending
    while True:
        with _lock:
            now = time.monotonic()
            due = min(_deadline, _first_pending + MAX_WAIT)
            wait = due - now
            if wait <= 0:
                started = now
                _first_pending = 0.0
            else:
                started = None
        if started is None:
            time.sleep(min(wait, 1.0))
            continue
        _safe_backup()
        with _lock:
            if _first_pending == 0.0:  # no write arrived during the upload
                _worker = None
                return


def schedule() -> None:
    """Debounced backup trigger: safe to call after every write (cheap; never raises)."""
    global _deadline, _first_pending, _worker
    try:
        if not enabled():
            return
        with _lock:
            now = time.monotonic()
            _deadline = now + DELAY
            if _first_pending == 0.0:
                _first_pending = now
            if _worker is None or not _worker.is_alive():
                _worker = threading.Thread(target=_run, name="hf-sync", daemon=True)
                _worker.start()
    except Exception as exc:
        log(f"schedule failed: {exc}")


def wait_idle(timeout: float = 30.0) -> bool:
    """Block until no backup is pending or running (tests and shutdown)."""
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        with _lock:
            w = _worker
        if w is None or not w.is_alive():
            return True
        w.join(0.05)
    return False


def flush() -> None:
    """Upload anything pending right now (called on shutdown)."""
    with _lock:
        pending = _first_pending != 0.0
    if pending and enabled():
        _safe_backup()


def restore() -> str:
    """Pull the dataset into an empty data dir. Returns restored | empty | skipped | disabled | failed."""
    if not token():
        log("HF_TOKEN not set: no restore, no backup")
        return "disabled"
    base = data_dir()
    if any((base / ws / DB_NAME).exists() for ws in WORKSPACES):
        log("data dir already holds a database: restore skipped")
        # seed the manifest so existing audio is not re-uploaded needlessly
        _seed_manifest(base)
        return "skipped"
    tmp = Path(tempfile.mkdtemp(prefix="nabrah_restore_"))
    try:
        try:
            _snapshot_download(repo_id=repo_id(), repo_type="dataset", local_dir=str(tmp))
        except Exception as exc:
            name = type(exc).__name__
            if name in ("RepositoryNotFoundError", "RepoNotFoundError") or "404" in str(exc)[:200]:
                log("dataset repo does not exist yet: starting empty")
                return "empty"
            disable(f"restore failed ({name}: {exc})")
            return "failed"
        copied = 0
        for ws in WORKSPACES:
            src = tmp / ws
            if not src.is_dir():
                continue
            dst = base / ws
            dst.mkdir(parents=True, exist_ok=True)
            for f in src.rglob("*"):
                if f.is_file():
                    rel = f.relative_to(src)
                    (dst / rel).parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(f, dst / rel)
                    copied += 1
        _seed_manifest(base)
        log(f"restored {copied} file(s) from {repo_id()}")
        return "restored" if copied else "empty"
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def _seed_manifest(base: Path) -> None:
    for ws in WORKSPACES:
        adir = base / ws / "audio"
        if adir.is_dir():
            for f in adir.glob("*.wav"):
                try:
                    _manifest[_audio_key(ws, f.name)] = _sig(f)
                except OSError:
                    pass
