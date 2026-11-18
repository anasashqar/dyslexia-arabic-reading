"""core/hf_sync.py with a fake HfApi: consistent DB snapshots, audio manifest, debounce, no-token no-op, restore."""

import os
import shutil
import sqlite3
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from core import hf_sync


class FakeApi:
    def __init__(self):
        self.uploads = []  # list of {file rel path: bytes}
        self.created = []
        self.deleted = []

    def create_repo(self, repo_id, repo_type, private, exist_ok):
        assert repo_type == "dataset" and private is True and exist_ok is True
        self.created.append(repo_id)

    def upload_folder(self, repo_id, repo_type, folder_path, commit_message):
        assert repo_type == "dataset" and commit_message
        root = Path(folder_path)
        self.uploads.append({p.relative_to(root).as_posix(): p.read_bytes() for p in root.rglob("*") if p.is_file()})

    def delete_files(self, repo_id, repo_type, delete_patterns, commit_message):
        self.deleted.append(list(delete_patterns))


def make_db(path: Path, rows) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    c = sqlite3.connect(str(path))
    c.execute("CREATE TABLE t(v TEXT)")
    c.executemany("INSERT INTO t VALUES(?)", [(r,) for r in rows])
    c.commit()
    c.close()


def read_rows(path: Path):
    c = sqlite3.connect(str(path))
    try:
        return [r[0] for r in c.execute("SELECT v FROM t ORDER BY rowid")]
    finally:
        c.close()


def reset(data: Path, api: FakeApi, token: str = "hf_fake") -> None:
    os.environ["DYSLEXIA_DATA_DIR"] = str(data)
    if token:
        os.environ["HF_TOKEN"] = token
    else:
        os.environ.pop("HF_TOKEN", None)
    os.environ["NABRAH_DATA_REPO"] = "owner/test-data"
    hf_sync._manifest.clear()
    hf_sync._disabled_reason = None
    hf_sync._repo_ready = False
    hf_sync._worker = None
    hf_sync._first_pending = 0.0
    hf_sync._make_api = lambda: api


def main() -> None:
    tmp = Path(tempfile.mkdtemp(prefix="nabrah_hfsync_"))
    try:
        data = tmp / "data"
        api = FakeApi()
        reset(data, api)
        make_db(data / "real" / "nabrah.db", ["a", "b"])
        make_db(data / "demo" / "nabrah.db", ["x"])
        (data / "real" / "audio").mkdir()
        (data / "real" / "audio" / "r1.wav").write_bytes(b"RIFF-one")

        # a live writer connection stays open: the snapshot must still be consistent
        live = sqlite3.connect(str(data / "real" / "nabrah.db"))
        live.execute("INSERT INTO t VALUES('c')")
        live.commit()

        res = hf_sync.backup_now()
        assert len(api.uploads) == 1 and api.created == ["owner/test-data"], (api.uploads, api.created)
        up = api.uploads[0]
        assert set(up) == {"real/nabrah.db", "demo/nabrah.db", "real/audio/r1.wav"}, set(up)
        assert up["real/audio/r1.wav"] == b"RIFF-one"
        for rel, expect in (("real/nabrah.db", ["a", "b", "c"]), ("demo/nabrah.db", ["x"])):
            copy = tmp / ("copy_" + rel.replace("/", "_"))
            copy.write_bytes(up[rel])
            assert read_rows(copy) == expect, (rel, read_rows(copy))
        assert res["audio"] == ["real/audio/r1.wav"]

        # second call: DBs again, but no audio already in the manifest; a new recording is added
        (data / "real" / "audio" / "r2.wav").write_bytes(b"RIFF-two")
        hf_sync.backup_now()
        assert len(api.uploads) == 2
        assert set(api.uploads[1]) == {"real/nabrah.db", "demo/nabrah.db", "real/audio/r2.wav"}, set(api.uploads[1])

        # a deleted recording leaves the dataset too
        (data / "real" / "audio" / "r1.wav").unlink()
        hf_sync.backup_now()
        assert api.deleted == [["real/audio/r1.wav"]], api.deleted
        assert "real/audio/r1.wav" not in hf_sync._manifest
        live.close()

        # debounce: many schedule() calls -> exactly one upload
        hf_sync.DELAY = 0.3
        n = len(api.uploads)
        for _ in range(6):
            hf_sync.schedule()
            time.sleep(0.03)
        assert hf_sync.wait_idle(15)
        assert len(api.uploads) == n + 1, (len(api.uploads), n)

        # missing token: no-op everywhere
        api2 = FakeApi()
        reset(data, api2, token="")
        assert hf_sync.backup_now() is None
        hf_sync.schedule()
        assert hf_sync._worker is None and api2.uploads == []
        assert hf_sync.restore() == "disabled"

        # restore into an empty data dir (fake snapshot_download writes the dataset layout)
        src = tmp / "remote"
        make_db(src / "real" / "nabrah.db", ["r1", "r2"])
        (src / "real" / "audio").mkdir(parents=True)
        (src / "real" / "audio" / "z.wav").write_bytes(b"RIFF-z")

        def fake_snapshot(**kw):
            assert kw["repo_type"] == "dataset" and kw["repo_id"] == "owner/test-data"
            shutil.copytree(src, kw["local_dir"], dirs_exist_ok=True)

        empty = tmp / "empty"
        reset(empty, FakeApi())
        hf_sync._snapshot_download = fake_snapshot
        assert hf_sync.restore() == "restored"
        assert read_rows(empty / "real" / "nabrah.db") == ["r1", "r2"]
        assert (empty / "real" / "audio" / "z.wav").read_bytes() == b"RIFF-z"
        assert "real/audio/z.wav" in hf_sync._manifest  # restored audio is not re-uploaded
        assert hf_sync.restore() == "skipped"  # data dir no longer empty

        # failed restore (network) must block backups so an empty disk never overwrites the dataset
        def boom(**kw):
            raise ConnectionError("offline")

        api3 = FakeApi()
        reset(tmp / "empty2", api3)
        hf_sync._snapshot_download = boom
        assert hf_sync.restore() == "failed"
        make_db(tmp / "empty2" / "real" / "nabrah.db", ["new"])
        assert hf_sync.backup_now() is None and api3.uploads == []

        # missing repo: start empty, backups stay enabled
        class RepositoryNotFoundError(Exception):
            pass

        def missing(**kw):
            raise RepositoryNotFoundError("404")

        reset(tmp / "empty3", FakeApi())
        hf_sync._snapshot_download = missing
        assert hf_sync.restore() == "empty" and hf_sync.enabled()
    finally:
        for k in ("HF_TOKEN", "NABRAH_DATA_REPO", "DYSLEXIA_DATA_DIR"):
            os.environ.pop(k, None)
        shutil.rmtree(tmp, ignore_errors=True)
    print("test_hf_sync: OK")


if __name__ == "__main__":
    main()
