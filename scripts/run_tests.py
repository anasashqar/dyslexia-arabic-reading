"""Unified local test runner for Nabrah (Python core, phonetics, refine, eval, HF sync, E2E API).

Usage:
    python scripts/run_tests.py          # Run all Python test suites
    python scripts/run_tests.py --e2e    # Also run browser Playwright flow (web/e2e/ui_flow.mjs)
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

PYTHON_SUITES = [
    "tests/test_core_local.py",
    "tests/test_phonetics.py",
    "tests/test_refine.py",
    "tests/test_evaluation.py",
    "tests/test_hf_sync.py",
    "tests/test_server_e2e.py",
]


def run_step(label: str, cmd: list[str], cwd: Path, env: dict[str, str]) -> tuple[bool, float]:
    print(f"\n=== {label} ===", flush=True)
    t0 = time.perf_counter()
    res = subprocess.run(cmd, cwd=str(cwd), env=env)
    dt = time.perf_counter() - t0
    ok = res.returncode == 0
    print(f"[{'PASS' if ok else 'FAIL'}] {label} ({dt:.2f}s)", flush=True)
    return ok, dt


def main() -> int:
    parser = argparse.ArgumentParser(description="Run Nabrah test suites.")
    parser.add_argument("--e2e", action="store_true", help="Also run browser E2E suite (web/e2e/ui_flow.mjs)")
    args = parser.parse_args()

    env = os.environ.copy()
    env["PYTHONUTF8"] = "1"
    env.setdefault("OPENBLAS_NUM_THREADS", "1")
    env.setdefault("OMP_NUM_THREADS", "1")

    results: list[tuple[str, bool, float]] = []
    for rel in PYTHON_SUITES:
        ok, dt = run_step(rel, [sys.executable, str(ROOT / rel)], ROOT, env)
        results.append((rel, ok, dt))

    if args.e2e:
        ok, dt = run_step("web/e2e/ui_flow.mjs", ["node", "e2e/ui_flow.mjs"], ROOT / "web", env)
        results.append(("web/e2e/ui_flow.mjs", ok, dt))

    print("\n=== SUMMARY ===")
    for label, ok, dt in results:
        print(f"  {'PASS' if ok else 'FAIL'}  {label:<30} {dt:6.2f}s")

    failed = [label for label, ok, _ in results if not ok]
    if failed:
        print(f"\n{len(failed)} suite(s) failed: {', '.join(failed)}")
        return 1
    print(f"\nAll {len(results)} suite(s) passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
