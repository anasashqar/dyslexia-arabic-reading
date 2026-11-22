"""Assemble the Hugging Face Space folder at build/space/ (Dockerfile, README, app code, static, sample audio).

    python scripts/build_space.py

Then the lead engineer uploads it:
    HfApi().upload_folder(folder_path="build/space", repo_id="anasashqar/nabrah-api", repo_type="space")
"""

from __future__ import annotations

import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TEMPLATE = ROOT / "scripts" / "space_template"
OUT = ROOT / "build" / "space"
IGNORE = shutil.ignore_patterns("__pycache__", "*.pyc", "*.db", "*.db-journal", "*.db-wal", "*.db-shm", ".pytest_cache")


CODE = ROOT / "build" / "code"


def build(out: Path = OUT, code: Path = CODE, version: str = "dev") -> Path:
    """build/space: public Space (Dockerfile, README, model bake). build/code: app code for the PRIVATE repo."""
    for d in (out, code):
        if d.exists():
            shutil.rmtree(d)
        d.mkdir(parents=True)
    for name in ("README.md", "bake_models.py"):
        shutil.copy2(TEMPLATE / name, out / name)
    df = (TEMPLATE / "Dockerfile").read_text(encoding="utf-8").replace("ARG CODE_VERSION=dev", f"ARG CODE_VERSION={version}")
    (out / "Dockerfile").write_text(df, encoding="utf-8")
    for d in ("core", "server", "static"):
        shutil.copytree(ROOT / d, code / d, ignore=IGNORE)
    fixtures_out = code / "tests" / "fixtures"
    fixtures_out.mkdir(parents=True)
    fixtures_src = ROOT / "tests" / "fixtures"
    shutil.copy2(fixtures_src / "demo_cases.json", fixtures_out / "demo_cases.json")
    for wav in sorted(fixtures_src.glob("reading_0*.wav")):
        shutil.copy2(wav, fixtures_out / wav.name)
    return out


if __name__ == "__main__":
    import subprocess
    ver = subprocess.run(["git", "rev-parse", "--short", "HEAD"], capture_output=True, text=True, cwd=ROOT).stdout.strip() or "dev"
    import time
    path = build(version=f"{ver}-{int(time.time())}")
    files = [p for p in path.rglob("*") if p.is_file()]
    size = sum(p.stat().st_size for p in files) / 1e6
    print(f"built {path}: {len(files)} files, {size:.1f} MB")
    sys.exit(0)
