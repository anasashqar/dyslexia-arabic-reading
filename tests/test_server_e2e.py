"""End-to-end HTTP integration test for FastAPI server, teacher confirmation, practice contract, and reread transfer."""

import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PORT = 8769
BASE = f"http://127.0.0.1:{PORT}"


TOKENS = {"teacher": "", "admin": ""}


def req(path: str, data: dict | None = None, token: str | None = None) -> tuple[int, bytes]:
    """`token=None` uses the teacher token; pass `token=""` to send no credentials."""
    url = f"{BASE}{path}"
    headers = {}
    bearer = TOKENS["teacher"] if token is None else token
    if bearer:
        headers["Authorization"] = f"Bearer {bearer}"
    if data is not None:
        headers["Content-Type"] = "application/json"
        r = urllib.request.Request(url, data=json.dumps(data).encode("utf-8"), headers=headers)
    else:
        r = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(r, timeout=15) as resp:
        return resp.status, resp.read()


def req_status(path: str, data: dict | None = None, token: str | None = None) -> int:
    """Return the HTTP status even for error responses."""
    try:
        return req(path, data, token)[0]
    except urllib.error.HTTPError as exc:
        return exc.code


def main() -> None:
    with tempfile.TemporaryDirectory() as tmp_data_dir:
        env = {
            **os.environ,
            "DYSLEXIA_DATA_DIR": tmp_data_dir,
            "NABRAH_TEACHER_CODE": "t-code",
            "NABRAH_ADMIN_CODE": "a-code",
            "NABRAH_DEMO_CODE": "d-code",
            "NABRAH_SECRET": "test-secret",
        }
        proc = subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "server.app:app", "--host", "127.0.0.1", "--port", str(PORT)],
            cwd=str(ROOT),
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
        )
        try:
            for _ in range(30):
                try:
                    status, _ = req("/api/cases")
                    if status == 200:
                        break
                except Exception:
                    time.sleep(0.3)
            else:
                out = proc.stdout.read().decode("utf-8", errors="replace") if proc.stdout else ""
                raise RuntimeError(f"Server did not start:\n{out}")

            # Auth: login, no anonymous access, least privilege
            assert req_status("/api/login", {"code": "bad"}, token="") == 401
            TOKENS["teacher"] = json.loads(req("/api/login", {"code": "t-code"}, token="")[1])["token"]
            TOKENS["admin"] = json.loads(req("/api/login", {"code": "a-code"}, token="")[1])["token"]
            demo_login = json.loads(req("/api/login", {"code": "d-code"}, token="")[1])
            assert demo_login["role"] == "teacher" and demo_login["ws"] == "demo", demo_login
            assert req_status("/api/students", token="") == 401, "anonymous access must be refused"
            assert req_status("/api/labels") == 403, "teacher must not read the admin labels dump"
            assert req_status("/api/labels", token=TOKENS["admin"]) == 200
            assert req_status("/api/student/c1/reset", {}, token=TOKENS["teacher"]) == 403
            assert req_status("/api/config/modal", {"modal_url": "https://evil.example"}) in (404, 405), "audio redirect endpoint must be gone"
            assert req_status("/api/students", token=TOKENS["teacher"][:-3] + "abc") == 401, "tampered token"

            s, html = req("/", token="")
            assert s == 200 and "مقياس القراءة التكيفي" in html.decode("utf-8")

            s, cases_raw = req("/api/cases", token="")
            cases_data = json.loads(cases_raw.decode("utf-8"))
            assert len(cases_data["cases"]) == 3

            s, wav_bytes = req("/api/cases/reading_01_errors/audio", token="")
            assert s == 200 and len(wav_bytes) == 256718

            # 1. Evaluate reading_01: BKT must NOT update before teacher confirmation
            s, eval1_raw = req("/api/cases/reading_01_errors/evaluate", {"student_id": "c1", "session_id": "s1"})
            eval1 = json.loads(eval1_raw.decode("utf-8"))
            assert eval1["errors_count"] == 3 and len(eval1["diagnostics"]) == 3, eval1
            assert all(sk["attempts"] == 0 for sk in eval1["skills"]), "BKT updated before teacher confirmation!"
            # Honesty: no practice from unconfirmed suggestions
            assert eval1["drill"]["items"] == [] and eval1["drill"]["status"] == "awaiting_teacher", eval1["drill"]
            s, pre_raw = req("/api/practice/s1")
            pre = json.loads(pre_raw.decode("utf-8"))
            assert pre["items"] == [] and pre["status"] == "awaiting_teacher", pre

            # 2. Teacher confirms 2 errors (diag 0: المدرسة, diag 2: كتاب) and rejects 1 (diag 1: صباحا)
            s, conf_raw = req(
                "/api/confirm",
                {
                    "session_id": "s1",
                    "student_id": "c1",
                    "decisions": [
                        {"diag_index": 0, "confirmed": True},
                        {"diag_index": 1, "confirmed": False},
                        {"diag_index": 2, "confirmed": True},
                    ],
                },
            )
            conf = json.loads(conf_raw.decode("utf-8"))
            assert conf["confirmed_count"] == 2 and conf["rejected_count"] == 1, conf
            skills_by_id = {sk["skill_id"]: sk for sk in conf["skills"]}
            assert skills_by_id["phonetic_emphatics"]["attempts"] == 1
            assert skills_by_id["visual_dots"]["attempts"] == 1
            assert skills_by_id["omission_tracking"]["attempts"] == 0, "Rejected error should not update BKT!"

            # Verify disk persistence of student states and teacher labels
            assert (Path(tmp_data_dir) / "student_states.json").exists()
            assert (Path(tmp_data_dir) / "teacher_labels.json").exists()
            s, lbl_raw = req("/api/labels", token=TOKENS["admin"])
            lbl_data = json.loads(lbl_raw.decode("utf-8"))
            assert lbl_data["count"] == 3, lbl_data

            # 3. Verify GET /api/practice/{session_id} matches docs/game_contract.md
            s, prac_raw = req("/api/practice/s1")
            prac = json.loads(prac_raw.decode("utf-8"))
            assert len(prac["items"]) == 2 and prac["status"] == "ready", prac
            targets = [it["target"] for it in prac["items"]]
            assert targets == ["المدرسة", "كتاب"], targets
            assert "trials" not in prac, "legacy trials (misspelled words) must be gone"
            for it in prac["items"]:
                assert "options" not in it and "distractors" not in it
                assert len(it["real_context_options"]) >= 2
                assert "target_display" in it and "focus_index" in it and "sentence" in it
            # Unknown sessions are 404, never a fabricated demo; only demo*/test* ids give a labelled demo
            assert req_status("/api/practice/no_such_session") == 404
            s, demo_raw = req("/api/practice/test1")
            demo = json.loads(demo_raw.decode("utf-8"))
            assert demo["demo"] is True and demo["speaker_group"] == "adult" and demo["items"], demo

            # Undecided errors are pending: never confirmed, no label, no BKT, no practice
            s, ev_p_raw = req("/api/cases/reading_01_errors/evaluate", {"student_id": "c2", "session_id": "sp"})
            s, conf_p_raw = req("/api/confirm", {"session_id": "sp", "student_id": "c2", "decisions": []})
            conf_p = json.loads(conf_p_raw.decode("utf-8"))
            assert conf_p["confirmed_count"] == 0 and conf_p["pending_count"] == 3, conf_p
            assert conf_p["practice"]["items"] == [], conf_p["practice"]
            assert all(sk["attempts"] == 0 for sk in conf_p["skills"]), "BKT updated without any teacher decision!"
            s, lbl_p_raw = req("/api/labels", token=TOKENS["admin"])
            assert json.loads(lbl_p_raw.decode("utf-8"))["count"] == 3, "pending decisions must not create labels"

            # 4. Evaluate reading_03 (hesitation & gap phoneme self-correction)
            s, eval3_raw = req("/api/cases/reading_03_hesitation_repeat/evaluate", {"student_id": "c1", "session_id": "s2"})
            eval3 = json.loads(eval3_raw.decode("utf-8"))
            assert eval3["hesitations_count"] == 2 and eval3["errors_count"] == 2, eval3
            assert any(d["word"] == "بعد كتاب" and d["observed_approx"] == "كباب" for d in eval3["diagnostics"]), eval3["diagnostics"]

            # Child token: scoped to one student, cannot reach teacher or other students' data
            child = json.loads(req("/api/child-token", {"student_id": "c1"})[1])["token"]
            assert req_status("/api/practice/s1", token=child) == 200
            assert req_status("/api/students", token=child) == 403
            child2 = json.loads(req("/api/child-token", {"student_id": "c2"})[1])["token"]
            assert req_status("/api/practice/s1", token=child2) == 403, "child must not read another student's practice"
            one_trial = [{"target": "كتاب", "chosen": "ت", "correct": True, "rt_ms": 800, "skill_id": "visual_dots"}]
            assert req_status("/api/drill/submit", {"student_id": "c2", "session_id": "s1", "skill_id": "visual_dots", "trials": one_trial}, token=child) == 403

            # 5. Submit drill trials (verify per-trial skill_id routing)
            s, drill_raw = req(
                "/api/drill/submit",
                {
                    "student_id": "c1",
                    "session_id": "s1",
                    "skill_id": "visual_dots",
                    "trials": [
                        {"target": "كتاب", "chosen": "ت", "correct": True, "rt_ms": 820, "item_id": "i2", "skill_id": "visual_dots"},
                        {"target": "المدرسة", "chosen": "د", "correct": True, "rt_ms": 910, "item_id": "i1", "skill_id": "phonetic_emphatics"},
                    ],
                },
            )
            drill = json.loads(drill_raw.decode("utf-8"))
            assert drill["accuracy"] == 1.0 and drill["median_rt_ms"] == 865, drill
            drill_skills = {sk["skill_id"]: sk for sk in drill["skills"]}
            assert drill_skills["visual_dots"]["attempts"] == 2 and drill_skills["phonetic_emphatics"]["attempts"] == 2, drill_skills

            # 6. Mandatory rereading comparison (transfer check)
            # No recording, no measurement (nothing is simulated); unknown session is 404
            assert req_status("/api/reread/compare", {"session_id": "s1", "student_id": "c1"}) == 400
            assert req_status("/api/reread/compare", {"session_id": "nope", "student_id": "c1", "reread_events": [], "reread_wcpm": 10.0}) == 404
            real_events = [
                {"word": "المدرسة", "status": "ok"},
                {"word": "كتاب", "status": "mismatch_or_disfluent"},
            ]
            s, reread_raw = req(
                "/api/reread/compare",
                {"session_id": "s1", "student_id": "c1", "reread_events": real_events, "reread_wcpm": 50.0},
            )
            reread = json.loads(reread_raw.decode("utf-8"))
            assert reread["total_confirmed"] == 2 and reread["improved_count"] == 1, reread
            assert "simulated" not in reread
            # A confirmed word absent from the re-reading is "unmeasured", never counted as improved
            s, reread2_raw = req(
                "/api/reread/compare",
                {"session_id": "s1", "student_id": "c1", "reread_events": [{"word": "المدرسة", "status": "ok"}], "reread_wcpm": 50.0},
            )
            reread2 = json.loads(reread2_raw.decode("utf-8"))
            assert reread2["unmeasured_count"] == 1 and reread2["improved_count"] == 1, reread2

            # 7. Adapt endpoint & Disclosure
            s, adapt_raw = req("/api/adapt", {"text": "استبشر الصياد قرب الساحل", "level": "high", "focus_letters": ["س", "ص"]})
            adapt = json.loads(adapt_raw.decode("utf-8"))
            assert "الص" in adapt["display_text"] or "استب" in adapt["display_text"], adapt

            s, disc_raw = req("/api/disclosure")
            disc = json.loads(disc_raw.decode("utf-8"))
            assert len(disc["models_and_libraries"]) >= 7

            # 8. Student registry (requires consent) & persisted session history
            s, st_raw = req("/api/students")
            st_data = json.loads(st_raw.decode("utf-8"))
            assert [r["code"] for r in st_data["students"][:4]] == ["c1", "c2", "c3", "c4"]

            try:
                req("/api/students", {"age": 8, "grade": "الثالث", "consent": False})
                raise AssertionError("Should reject student registration without parental consent")
            except urllib.error.HTTPError as exc:
                assert exc.code == 400

            s, created_raw = req("/api/students", {"age": 8, "grade": "الثالث", "consent": True})
            created = json.loads(created_raw.decode("utf-8"))
            assert created["student"]["code"] == "c5" and created["student"]["consent"] is True

            s, hist_raw = req("/api/history?student_id=c1")
            hist = json.loads(hist_raw.decode("utf-8"))
            assert hist["count"] >= 2 and {h["kind"] for h in hist["history"]} >= {"confirm", "reread"}, hist
            assert (Path(tmp_data_dir) / "students.json").exists()
            assert (Path(tmp_data_dir) / "history.json").exists()
            assert (Path(tmp_data_dir) / "sessions_cache.json").exists()

            print("[PASS] e2e server tests: UI, eval_01, teacher_confirm, disk_persistence, students_consent, history, game_contract_api, eval_03, drill_submit, reread_transfer, disclosure")
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()


if __name__ == "__main__":
    main()
