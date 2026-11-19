"""End-to-end HTTP integration test for FastAPI server, teacher confirmation, practice contract, and reread transfer."""

import json
import math
import os
import sqlite3
import struct
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tests"))
PORT = 8769
FAKE_PORT = 8791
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


# ---- a stand-in for the Modal aligner (no models locally): the server forwards audio to MODAL_ANALYZE_URL.
# It answers the letter task with real phoneme-engine verdicts computed on synthetic posteriors.
FAKE_CALLS: list = []
FAKE_HEARD = {"ث": "s a", "ض": "d a", "خ": ""}  # what the "child" said instead of the letter + fatha


FAKE_SHORT = {"on": False}  # the "child" read ~5 letters then pressed done: all 20 squeezed into 1.55-5.18 s, 6 speech segments


def fake_letter_events() -> list:
    import test_phonetics as tp
    from core import letters
    from core.phonetics import LETTER_TO_CONS

    events = []
    if FAKE_SHORT["on"]:
        for k, (ch, sp) in enumerate(zip(letters.LETTERS, tp._squeezed_spans())):
            ph = tp.run_letter(ch + letters.FATHA, "").as_dict()  # the squeezed letters look like omissions: would all be flagged
            events.append({"index": k, "word": ch, "start": sp[0], "end": sp[1], "status": "ok", "flags": [], "ph": ph,
                           "ph_start": sp[0], "ph_end": sp[1]})
        return events
    for k, ch in enumerate(letters.LETTERS):
        spoken = FAKE_HEARD.get(ch, f"{LETTER_TO_CONS[ch]} a")
        ph = tp.run_letter(ch + letters.FATHA, spoken).as_dict()
        events.append({"index": k, "word": ch, "start": float(k), "end": k + 0.6, "status": "ok", "flags": [],
                       "ph": ph, "ph_start": float(k), "ph_end": k + 0.5})
    return events


class FakeAligner(BaseHTTPRequestHandler):
    def do_POST(self) -> None:  # noqa: N802
        payload = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))).decode("utf-8"))
        FAKE_CALLS.append({**{k: v for k, v in payload.items() if k != "audio_b64"}, "audio_chars": len(payload.get("audio_b64", ""))})
        out = {"events": fake_letter_events(), "wcpm": 0.0, "phoneme_analysis": True, "task": payload.get("task")}
        if FAKE_SHORT["on"]:
            import test_phonetics as tp
            out["speech_segments"] = [list(v) for v in tp.REAL_VAD]
        body = json.dumps(out).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args) -> None:
        pass


def tone_wav(seconds: float = 1.5) -> bytes:
    path = Path(tempfile.mkdtemp()) / "tone.wav"
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1), w.setsampwidth(2), w.setframerate(16000)
        w.writeframes(b"".join(struct.pack("<h", int(6000 * math.sin(2 * math.pi * 440 * t / 16000))) for t in range(int(16000 * seconds))))
    return path.read_bytes()


def post_audio(path: str, data: bytes, token: str, fields: dict | None = None) -> tuple[int, bytes]:
    boundary = "----nabrahtestboundary"
    extra = "".join(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n' for k, v in (fields or {}).items())
    head = f'--{boundary}\r\nContent-Disposition: form-data; name="audio"; filename="rec.wav"\r\nContent-Type: audio/wav\r\n\r\n'
    body = extra.encode("utf-8") + head.encode() + data + f"\r\n--{boundary}--\r\n".encode()
    r = urllib.request.Request(f"{BASE}{path}", data=body, headers={"Authorization": f"Bearer {token}", "Content-Type": f"multipart/form-data; boundary={boundary}"})
    try:
        with urllib.request.urlopen(r, timeout=30) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read()


def main() -> None:
    fake = ThreadingHTTPServer(("127.0.0.1", FAKE_PORT), FakeAligner)
    threading.Thread(target=fake.serve_forever, daemon=True).start()
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp_data_dir:
        env = {
            **os.environ,
            "MODAL_ANALYZE_URL": f"http://127.0.0.1:{FAKE_PORT}",
            "ENABLE_LOCAL_ALIGNER": "0",
            "DYSLEXIA_DATA_DIR": tmp_data_dir,
            "NABRAH_DEV_AUTH": "1",
            "NABRAH_ADMIN_EMAILS": "admin@test.example",
            "NABRAH_SECRET": "test-secret",
        }
        # Server logs go to a file: an unread PIPE fills (4KB on Windows) and freezes the server mid-test.
        log_path = Path(tmp_data_dir).parent / f"nabrah_e2e_server_{PORT}.log"
        log_fh = open(log_path, "wb")
        proc = subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "server.app:app", "--host", "127.0.0.1", "--port", str(PORT)],
            cwd=str(ROOT),
            env=env,
            stdout=log_fh,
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
                log_fh.flush()
                raise RuntimeError(f"Server did not start:\n{log_path.read_text(encoding='utf-8', errors='replace')}")

            # Auth: login, no anonymous access, least privilege
            assert req_status("/api/login/google", {"credential": "garbage"}, token="") == 401
            assert req_status("/api/login/google", {"credential": "dev:stranger@test.example"}, token="") == 403, "unlisted account"
            TOKENS["admin"] = json.loads(req("/api/login/google", {"credential": "dev:admin@test.example"}, token="")[1])["token"]
            assert req_status("/api/users", {"email": "teacher@test.example"}, token=TOKENS["admin"]) == 200
            TOKENS["teacher"] = json.loads(req("/api/login/google", {"credential": "dev:teacher@test.example"}, token="")[1])["token"]
            assert req_status("/api/users", {"email": "x@y.example"}, token=TOKENS["teacher"]) == 403, "only admin manages accounts"
            demo_login = json.loads(req("/api/login/demo", {}, token="")[1])
            assert demo_login["role"] == "admin" and demo_login["ws"] == "demo", demo_login
            # the demo token opens every admin screen of its own workspace, but never real accounts or deletions
            assert req_status("/api/eval?group=adult", token=demo_login["token"]) == 200 and req_status("/api/settings/thresholds", token=demo_login["token"]) == 200
            assert req_status("/api/users", token=demo_login["token"]) == 403, "demo must not list real accounts"
            assert req_status("/api/users", {"email": "evil@x.example"}, token=demo_login["token"]) == 403, "demo must not add real accounts"
            assert req_status("/api/student/c1/reset", {}, token=demo_login["token"]) == 403, "demo must not reset shared demo children"
            assert req_status("/api/students", token="") == 401, "anonymous access must be refused"
            assert req_status("/api/labels") == 403, "teacher must not read the admin labels dump"
            assert req_status("/api/labels", token=TOKENS["admin"]) == 200
            assert req_status("/api/student/c1/reset", {}, token=TOKENS["teacher"]) == 403
            assert req_status("/api/config/modal", {"modal_url": "https://evil.example"}) in (404, 405), "audio redirect endpoint must be gone"
            assert req_status("/api/students", token=TOKENS["teacher"][:-3] + "abc") == 401, "tampered token"

            for _ in range(4):
                req("/api/students", {"age": 9, "grade": "الثالث", "consent": True})
            assert req_status("/api/analyze-live", None) in (401, 405, 422)

            s, html = req("/", token="")
            assert s == 200 and "نبرة" in html.decode("utf-8")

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
            from core.skills import ERROR_CODES
            assert all(d["code"] in ERROR_CODES for d in eval1["diagnostics"]), [d["code"] for d in eval1["diagnostics"]]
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
            # The teacher corrects an error code on an already-decided word: the decision stays, the code is stored
            assert req_status("/api/confirm", {"session_id": "s1", "student_id": "c1", "decisions": [{"diag_index": 1, "code": "bogus"}]}) == 400
            s, rc_raw = req("/api/confirm", {"session_id": "s1", "student_id": "c1", "decisions": [{"diag_index": 1, "code": "unclear"}]})
            assert json.loads(rc_raw.decode("utf-8"))["rejected_count"] == 1, "a code-only change must keep the earlier verdict"
            s1_diags = json.loads(req("/api/sessions/s1")[1].decode("utf-8"))["session"]["diagnostics"]
            assert s1_diags[1]["code"] == "unclear" and s1_diags[1]["code_by"] == "teacher" and s1_diags[1]["confirmed"] is False, s1_diags[1]
            skills_by_id = {sk["skill_id"]: sk for sk in conf["skills"]}
            assert skills_by_id["phonetic_emphatics"]["attempts"] == 1
            assert skills_by_id["visual_dots"]["attempts"] == 1
            assert skills_by_id["omission_tracking"]["attempts"] == 0, "Rejected error should not update BKT!"

            # Verify disk persistence of student states and teacher labels
            db_path = Path(tmp_data_dir) / "real" / "nabrah.db"
            assert db_path.exists(), "SQLite database must be created in the workspace folder"
            s, lbl_raw = req("/api/labels", token=TOKENS["admin"])
            lbl_data = json.loads(lbl_raw.decode("utf-8"))
            assert lbl_data["count"] == 3, lbl_data
            assert {l["word"]: l["code"] for l in lbl_data["labels"]}["صباحا"] == "unclear", "corrected code is stored with the label"
            assert all(l["code"] in ERROR_CODES for l in lbl_data["labels"]), lbl_data["labels"]

            # 3. Verify GET /api/practice/{session_id} matches docs/game_contract.md
            s, prac_raw = req("/api/practice/s1")
            prac = json.loads(prac_raw.decode("utf-8"))
            assert len(prac["items"]) == 2 and prac["status"] == "draft", prac
            assert len(prac.get("transfer_words") or []) == 3, prac
            s1_passage_words = set(cases_data["cases"][0]["reference_text"].split())
            assert all(w["target"] not in s1_passage_words for w in prac["transfer_words"]), prac["transfer_words"]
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

            # Undecided errors are pending: never confirmed, no label, no BKT, no practice, and stage stays analyzed
            s, ev_p_raw = req("/api/cases/reading_01_errors/evaluate", {"student_id": "c2", "session_id": "sp"})
            s, conf_p_raw = req("/api/confirm", {"session_id": "sp", "student_id": "c2", "decisions": []})
            conf_p = json.loads(conf_p_raw.decode("utf-8"))
            assert conf_p["confirmed_count"] == 0 and conf_p["pending_count"] == 3, conf_p
            assert conf_p["practice"]["items"] == [], conf_p["practice"]
            assert all(sk["attempts"] == 0 for sk in conf_p["skills"]), "BKT updated without any teacher decision!"
            sp_sess = json.loads(req("/api/sessions/sp")[1].decode("utf-8"))["session"]
            assert sp_sess["stage"] == "analyzed", "partial/empty confirm must not leave analyzed stage"
            s, lbl_p_raw = req("/api/labels", token=TOKENS["admin"])
            assert json.loads(lbl_p_raw.decode("utf-8"))["count"] == 3, "pending decisions must not create labels"
            # Verify practice item carries unified 8-way error code
            assert all(it.get("code") in ERROR_CODES for it in prac["items"]), prac["items"]

            # 4. Evaluate reading_03 (hesitation & gap phoneme self-correction)
            s, eval3_raw = req("/api/cases/reading_03_hesitation_repeat/evaluate", {"student_id": "c1", "session_id": "s2"})
            eval3 = json.loads(eval3_raw.decode("utf-8"))
            assert eval3["hesitations_count"] == 2 and eval3["errors_count"] == 2, eval3
            assert any(d["word"] == "بعد كتاب" and d["observed_approx"] == "كباب" for d in eval3["diagnostics"]), eval3["diagnostics"]
            assert any(d["word"] == "بعد كتاب" and d["code"] == "self_correction" for d in eval3["diagnostics"]), eval3["diagnostics"]
            assert all(d["code"] in ERROR_CODES for d in eval3["diagnostics"])

            # Child token: scoped to one student, cannot reach teacher or other students' data
            child = json.loads(req("/api/child-token", {"student_id": "c1"})[1])["token"]
            assert req_status("/api/practice/s1", token=child) == 200
            assert req_status("/api/students", token=child) == 403
            child2 = json.loads(req("/api/child-token", {"student_id": "c2"})[1])["token"]
            assert req_status("/api/practice/s1", token=child2) == 403, "child must not read another student's practice"
            one_trial = [{"target": "كتاب", "chosen": "ت", "correct": True, "rt_ms": 800, "skill_id": "visual_dots"}]
            assert req_status("/api/drill/submit", {"student_id": "c2", "session_id": "s1", "skill_id": "visual_dots", "trials": one_trial}, token=child) == 403

            # The child sees nothing until the teacher assigns; then exactly the assigned items
            s, cp = req("/api/practice/s1", token=child)
            assert json.loads(cp.decode("utf-8"))["items"] == [], "child must not see an unassigned draft"
            s, cs = req("/api/child/state", token=child)
            assert json.loads(cs.decode("utf-8"))["mode"] == "read"
            s, asg = req("/api/sessions/s1/assign", {"item_ids": [prac["items"][0]["item_id"]]})
            assert json.loads(asg.decode("utf-8"))["practice"]["status"] == "ready"
            s, cp2 = req("/api/practice/s1", token=child)
            assert len(json.loads(cp2.decode("utf-8"))["items"]) == 1, "only the assigned item"
            # The newest session decides what the child does next: a fresh student shows the full flow
            req("/api/cases/reading_01_errors/evaluate", {"student_id": "c3", "session_id": "s3"})
            req("/api/confirm", {"session_id": "s3", "student_id": "c3", "decisions": [{"diag_index": i, "confirmed": True} for i in range(3)]})
            req("/api/sessions/s3/assign", {"item_ids": None})
            child3 = json.loads(req("/api/child-token", {"student_id": "c3"})[1])["token"]
            s, cs3 = req("/api/child/state", token=child3)
            assert json.loads(cs3.decode("utf-8"))["mode"] == "practice" and json.loads(cs3.decode("utf-8"))["session_id"] == "s3"
            # Missed words + review-complete flag feed the evaluation; earlier decisions are preserved
            s, mc = req("/api/confirm", {"session_id": "s3", "student_id": "c3", "decisions": [], "missed": [0], "review_complete": True})
            mcj = json.loads(mc.decode("utf-8"))
            assert mcj["confirmed_count"] == 4 and mcj["pending_count"] == 0, mcj
            s, ev_raw = req("/api/eval?group=adult", token=TOKENS["admin"])
            evj = json.loads(ev_raw.decode("utf-8"))
            assert evj["complete"]["sessions"] == 1 and evj["precision"]["all"]["value"] is None, "tiny sample: no percentages"
            assert json.loads(req("/api/eval?group=child", token=TOKENS["admin"])[1].decode("utf-8"))["sessions"] == 0, "adult data never enters child numbers"
            assert req_status("/api/eval?group=adult", token=TOKENS["teacher"]) == 403
            s, rc = req("/api/eval/recalibrate", {"threshold": 0, "group": "adult"}, token=TOKENS["admin"])
            assert json.loads(rc.decode("utf-8"))["proposal"] is not None
            assert req_status("/api/settings/thresholds", {"score": -9}, token=TOKENS["admin"]) == 400
            assert req_status("/api/settings/thresholds", {"score": -0.5}, token=TOKENS["admin"]) == 200
            s, qq = req("/api/queue")
            assert json.loads(qq.decode("utf-8"))["total"] >= 1
            s, exp = req("/api/export", token=TOKENS["admin"])
            kinds = {l["kind"] for l in json.loads(exp.decode("utf-8"))["labels"]}
            assert "missed" in kinds and "suggestion" in kinds, kinds

            assert req_status("/api/sessions/s1/assign", {"item_ids": None}, token=child) == 403, "a child cannot assign"

            # Texts library: seeded samples, add, tashkeel suggestion, delete
            s, tx = req("/api/texts")
            texts = json.loads(tx.decode("utf-8"))["texts"]
            assert len(texts) >= 3
            s, newtx = req("/api/texts", {"title": "نص اختبار", "body": "استيقظ طارق مبكرا", "level": "custom"})
            new_id = json.loads(newtx.decode("utf-8"))["text"]["id"]
            s, tk = req("/api/texts/tashkeel", {"text": "استيقظ طارق مبكرا"})
            assert len(json.loads(tk.decode("utf-8"))["words"]) == 3
            req_dt = urllib.request.Request(f"{BASE}/api/texts/{new_id}", method="DELETE", headers={"Authorization": f"Bearer {TOKENS['teacher']}"})
            assert urllib.request.urlopen(req_dt, timeout=15).status == 200
            assert req_status("/api/texts", token=child) == 403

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

            s, sl = req("/api/sessions?student_id=c1")
            rows = {r["id"]: r for r in json.loads(sl.decode("utf-8"))["sessions"]}
            assert rows["s1"]["stage"] == "practiced" and rows["s1"]["pending"] == 0 and rows["s1"]["accuracy"] is not None, rows["s1"]
            assert rows["s2"]["accuracy"] is None, "accuracy stays empty until every suggestion has a decision"
            assert rows["s1"]["speed_wpm"] and rows["s1"]["data_origin"] == "demo"

            # 5b. Unseen 3-word transfer submit (persists score + idempotent BKT update)
            tw_payload = {
                "student_id": "c1",
                "session_id": "s1",
                "results": [
                    {"word_id": "tw1", "target": prac["transfer_words"][0]["target"], "display": prac["transfer_words"][0]["display"], "correct": True, "skill_id": "phonetic_emphatics"},
                    {"word_id": "tw2", "target": prac["transfer_words"][1]["target"], "display": prac["transfer_words"][1]["display"], "correct": True, "skill_id": "visual_dots"},
                    {"word_id": "tw3", "target": prac["transfer_words"][2]["target"], "display": prac["transfer_words"][2]["display"], "correct": False, "skill_id": "visual_dots"},
                ],
            }
            assert req_status("/api/transfer/submit", tw_payload, token=child2) == 403, "child cannot submit transfer for another student"
            s, tr_raw = req("/api/transfer/submit", tw_payload, token=child)
            tr_res = json.loads(tr_raw.decode("utf-8"))
            assert s == 200 and tr_res["correct_count"] == 2 and tr_res["total"] == 3 and tr_res["score_pct"] == 67, tr_res
            att_after_1 = {sk["skill_id"]: sk["attempts"] for sk in tr_res["skills"]}
            assert att_after_1["phonetic_emphatics"] == 3 and att_after_1["visual_dots"] == 4, att_after_1
            # Re-submitting transfer is idempotent on BKT
            s, tr_raw2 = req("/api/transfer/submit", tw_payload, token=child)
            att_after_2 = {sk["skill_id"]: sk["attempts"] for sk in json.loads(tr_raw2.decode("utf-8"))["skills"]}
            assert att_after_2 == att_after_1, "BKT must update idempotently on transfer resubmit"
            assert json.loads(req("/api/sessions/s1")[1].decode("utf-8"))["session"]["transfer"]["correct_count"] == 2

            # Child reading state carries adaptive reading_tokens + fading_pct
            texts_all = json.loads(req("/api/texts")[1].decode("utf-8"))["texts"]
            child_read = json.loads(req("/api/child-token", {"student_id": "c2", "text_id": texts_all[0]["id"]})[1])["token"]
            cs_read = json.loads(req("/api/child/state", token=child_read)[1].decode("utf-8"))
            assert cs_read["mode"] == "read" and len(cs_read.get("reading_tokens") or []) >= 5 and "fading_pct" in cs_read, cs_read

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

            s, created_raw = req("/api/students", {"age": 8, "grade": "الثالث", "consent": True, "name": "  هدى   الأحمد  " + "ا" * 40})
            created = json.loads(created_raw.decode("utf-8"))
            assert created["student"]["code"] == "c5" and created["student"]["consent"] is True
            # Names: optional, trimmed, whitespace collapsed, 30 chars max; rename by the teacher; never in the anonymised export
            assert created["student"]["name"].startswith("هدى الأحمد") and len(created["student"]["name"]) == 30, created["student"]["name"]
            assert all("name" in r for r in st_data["students"]) and st_data["students"][0]["name"] == "", "real workspace: no name until given"
            s, rn = req("/api/students/c5/name", {"name": "  هدى  "})
            assert json.loads(rn.decode("utf-8"))["student"]["name"] == "هدى"
            assert json.loads(req("/api/students")[1].decode("utf-8"))["students"][4]["name"] == "هدى", "the list carries the name"
            assert json.loads(req("/api/students/c5/summary")[1].decode("utf-8"))["student"]["name"] == "هدى", "the profile carries the name"
            assert req_status("/api/students/c9/name", {"name": "x"}) == 404, "unknown student"
            assert req_status("/api/students/c5/name", {"name": "x"}, token=child) == 403, "a child cannot rename"
            assert req_status("/api/students/c5/name", {"name": "x"}, token="") == 401
            assert json.loads(req("/api/students/c5/name", {"name": ""})[1].decode("utf-8"))["student"]["name"] == "", "a name can be cleared"
            req("/api/students/c5/name", {"name": "هدى"})
            exp_all = req("/api/export", token=TOKENS["admin"])[1].decode("utf-8")
            assert "هدى" not in exp_all and '"name"' not in exp_all, "the anonymised export carries codes only"

            s, hist_raw = req("/api/history?student_id=c1")
            hist = json.loads(hist_raw.decode("utf-8"))
            assert hist["count"] >= 2 and {h["kind"] for h in hist["history"]} >= {"confirm", "reread"}, hist
            import sqlite3

            con = sqlite3.connect(str(db_path))
            assert con.execute("SELECT COUNT(*) FROM labels").fetchone()[0] == 7
            assert con.execute("SELECT COUNT(*) FROM sessions").fetchone()[0] >= 2
            assert con.execute("SELECT speaker_group, data_origin FROM sessions WHERE id='s1'").fetchone() == ("adult", "demo")
            assert con.execute("SELECT scopes, by_role FROM consents WHERE student='c5'").fetchone()[0] == '["record", "store"]'
            con.close()

            # Workspaces never mix: the demo workspace has its own seeded students and no real data
            demo_token = demo_login["token"]
            s, demo_st_raw = req("/api/students", token=demo_token)
            demo_students = json.loads(demo_st_raw.decode("utf-8"))["students"]
            assert [r["code"] for r in demo_students] == ["c1", "c2", "c3", "c4"] and demo_students[0]["consent_scopes"] == ["demo"]
            assert [r["name"] for r in demo_students] == ["سلمى", "يوسف", "ليان", "عمر"], "demo children have fictional first names"
            assert req_status("/api/history?student_id=c1", token=demo_token) == 200
            s, demo_hist_raw = req("/api/history?student_id=c1", token=demo_token)
            assert json.loads(demo_hist_raw.decode("utf-8"))["count"] == 0, "real history leaked into demo"

            # Consent: revoke blocks child sessions; deletion erases everything and codes are never reused
            assert req_status("/api/students/c5/consent", None, token=TOKENS["teacher"]) in (405, 422)
            s, rv = req("/api/child-token", {"student_id": "c5"})
            req_del = urllib.request.Request(f"{BASE}/api/students/c5/consent", method="DELETE", headers={"Authorization": f"Bearer {TOKENS['teacher']}"})
            assert urllib.request.urlopen(req_del, timeout=15).status == 200
            assert req_status("/api/child-token", {"student_id": "c5"}) == 403, "no consent, no child session"
            req_wipe = urllib.request.Request(f"{BASE}/api/students/c1", method="DELETE", headers={"Authorization": f"Bearer {TOKENS['teacher']}"})
            try:
                urllib.request.urlopen(req_wipe, timeout=15)
                raise AssertionError("teacher must not delete child data")
            except urllib.error.HTTPError as exc:
                assert exc.code == 403
            req_wipe = urllib.request.Request(f"{BASE}/api/students/c1", method="DELETE", headers={"Authorization": f"Bearer {TOKENS['admin']}"})
            wiped = json.loads(urllib.request.urlopen(req_wipe, timeout=15).read().decode("utf-8"))
            assert wiped["deleted"] == "c1" and wiped["sessions"] >= 1, wiped
            con = sqlite3.connect(str(db_path))
            for table, col in (("sessions", "student"), ("labels", "student"), ("history", "student"), ("trackers", "student"), ("consents", "student")):
                assert con.execute(f"SELECT COUNT(*) FROM {table} WHERE {col}='c1'").fetchone()[0] == 0, table
            assert con.execute("SELECT COUNT(*) FROM audit WHERE action='delete_student' AND target='c1'").fetchone()[0] == 1
            con.close()
            s, again = req("/api/students", {"age": 7, "grade": "الأول", "consent": True})
            assert json.loads(again.decode("utf-8"))["student"]["code"] == "c6", "child codes must never be reused"
            s, bk = req("/api/admin/backup", token=TOKENS["admin"])
            assert bk[:15] == b"SQLite format 3", "backup must be a valid SQLite file"

            # ---------------- letter-sound probe «الحروف»: assign -> child records -> results -> teacher correction
            cfg = json.loads(req("/api/probes/letters/items")[1].decode("utf-8"))
            assert len(cfg["items"]) == 20 and cfg["cols"] == 5 and len(cfg["sets"]) == 9 and len(cfg["codes"]) == 8, cfg
            assert req_status("/api/probes/letters/assign", {"student_id": "zz"}) == 404
            assert req_status("/api/probes/letters/assign", {"student_id": "c5"}) == 403, "no consent, no probe"
            child4 = json.loads(req("/api/child-token", {"student_id": "c4"})[1])["token"]
            assert req_status("/api/probes/letters/assign", {"student_id": "c4"}, token=child4) == 403, "a child cannot assign"
            lsid = json.loads(req("/api/probes/letters/assign", {"student_id": "c4"})[1].decode("utf-8"))["session_id"]
            again = json.loads(req("/api/probes/letters/assign", {"student_id": "c4"})[1].decode("utf-8"))
            assert again["reused"] is True and again["session_id"] == lsid, "one open assignment per child"
            cs4 = json.loads(req("/api/child/state", token=child4)[1].decode("utf-8"))
            assert cs4["mode"] == "letters" and cs4["session_id"] == lsid and len(cs4["items"]) == 20 and cs4["cols"] == 5, cs4
            assert all("ok" not in it and "code" not in it for it in cs4["items"]), "no results leak to the child"
            assert req_status(f"/api/probes/letters/{lsid}", token=child4) == 403, "a child never reads results"
            st4 = {r["code"]: r for r in json.loads(req("/api/students")[1].decode("utf-8"))["students"]}["c4"]
            assert st4["letters"]["stage"] == "assigned" and st4["latest"] is None, st4

            wav = tone_wav()
            child2b = json.loads(req("/api/child-token", {"student_id": "c2"})[1])["token"]
            assert post_audio(f"/api/probes/letters/{lsid}/audio", wav, child2b)[0] == 403, "another child cannot record into it"
            code, raw = post_audio(f"/api/probes/letters/{lsid}/audio", wav, child4)
            assert code == 200 and json.loads(raw.decode("utf-8")) == {"session_id": lsid, "stage": "recorded", "retry": False}, (code, raw)
            call = FAKE_CALLS[-1]
            assert call["task"] == "letters" and call["reference_text"].split() == [i["letter"] for i in cfg["items"]], call
            assert len(call["vocalized_text"].split()) == 20 and all(w.endswith("\u064e") for w in call["vocalized_text"].split()), call
            assert post_audio(f"/api/probes/letters/{lsid}/audio", wav, child4)[0] == 409, "recorded twice"
            assert json.loads(req("/api/child/state", token=child4)[1].decode("utf-8"))["mode"] == "read", "a finished grid never blocks the child"

            view = json.loads(req(f"/api/probes/letters/{lsid}")[1].decode("utf-8"))
            res = view["session"]
            assert res["stage"] == "recorded" and len(res["items"]) == 20 and view["meta"]["speaker_group"] == "child", res["stage"]
            by = {it["letter"]: it for it in res["items"]}
            assert by["ب"]["ok"] is True and by["ث"]["code"] == "substitution" and by["ث"]["heard"].startswith("س"), by["ث"]
            assert by["خ"]["code"] == "omission" and by["ض"]["code"] == "substitution", (by["خ"], by["ض"])
            assert by["ث"]["play_start"] < by["ث"]["play_end"] and res["audio_url"].endswith(f"{lsid}/audio")
            assert res["summary"]["correct"] == 17 and res["summary"]["pending"] == 3, res["summary"]
            assert [x["label"] for x in res["summary"]["error_sets"]] == ["ب ت ث", "ج ح خ", "ص ض"], res["summary"]
            assert req_status(f"/api/sessions/{lsid}/audio") == 200
            assert json.loads(req("/api/sessions?student_id=c4")[1].decode("utf-8"))["sessions"] == [], "probes stay out of the reading list"

            ix = {it["letter"]: it["index"] for it in res["items"]}
            assert req_status(f"/api/probes/letters/{lsid}/review", {"decisions": [{"index": ix["ث"], "code": "bogus"}]}) == 400
            rv = json.loads(req(f"/api/probes/letters/{lsid}/review", {"decisions": [
                {"index": ix["ث"], "error": False},                       # fine after listening
                {"index": ix["خ"], "error": True, "code": "unclear"},     # error, code corrected
                {"index": ix["ض"], "code": "reversal"},                   # code only: still pending
            ]})[1].decode("utf-8"))["session"]
            assert rv["summary"]["correct"] == 18 and rv["summary"]["pending"] == 1 and not rv["summary"]["reviewed"], rv["summary"]
            again = json.loads(req(f"/api/probes/letters/{lsid}")[1].decode("utf-8"))["session"]  # persisted
            ab = {it["letter"]: it for it in again["items"]}
            assert ab["ث"]["teacher"] == {"error": False, "code": None} and ab["خ"]["teacher"] == {"error": True, "code": "unclear"}, (ab["ث"], ab["خ"])
            assert ab["ض"]["teacher"] == {"error": None, "code": "reversal"}, ab["ض"]
            con = sqlite3.connect(str(db_path))
            rows = {r[0]: r[1:] for r in con.execute("SELECT word, confirmed, code, kind FROM labels WHERE session_id=?", (lsid,))}
            con.close()
            assert rows == {"ث": (0, None, "probe_letters"), "خ": (1, "unclear", "probe_letters")}, rows
            st4 = {r["code"]: r for r in json.loads(req("/api/students")[1].decode("utf-8"))["students"]}["c4"]
            assert st4["letters"]["stage"] == "recorded" and st4["letters"]["pending"] == 1, st4
            lp = json.loads(req("/api/probes/letters?student_id=c4")[1].decode("utf-8"))["probes"]
            assert len(lp) == 1 and lp[0]["summary"]["correct"] == 18, lp
            exp = json.loads(req("/api/export", token=TOKENS["admin"])[1].decode("utf-8"))["labels"]
            assert any(l["kind"] == "probe_letters" and l["speaker_group"] == "child" for l in exp), "probe labels are exported with their group"
            assert json.loads(req("/api/eval?group=child", token=TOKENS["admin"])[1].decode("utf-8"))["sessions"] == 0, "probes never enter reading evaluation"
            assert req_status(f"/api/probes/letters/{lsid}", token=demo_token) == 404, "workspaces never mix"
            demo_c2 = {r["code"]: r for r in json.loads(req("/api/students", token=demo_token)[1].decode("utf-8"))["students"]}["c2"]
            assert demo_c2["letters"]["stage"] == "recorded", demo_c2
            dres = json.loads(req(f"/api/probes/letters/{demo_c2['letters']['id']}", token=demo_token)[1].decode("utf-8"))
            assert dres["session"]["demo"] is True and dres["meta"]["data_origin"] == "demo" and dres["meta"]["speaker_group"] == "adult", dres["meta"]
            assert dres["session"]["summary"]["correct"] == 15 and dres["session"]["audio_url"] == ""

            # ---------------- incomplete reading: unread letters are not errors; the child retries (max 2), the latest attempt wins
            def jget(path: str, token: str | None = None) -> dict:
                return json.loads(req(path, token=token)[1].decode("utf-8"))

            def jpost(path: str, token: str, data: bytes) -> dict:
                code_, raw_ = post_audio(path, data, token)
                assert code_ == 200, (code_, raw_)
                return json.loads(raw_.decode("utf-8"))

            child3 = json.loads(req("/api/child-token", {"student_id": "c3"})[1])["token"]
            sid3 = json.loads(req("/api/probes/letters/assign", {"student_id": "c3"})[1].decode("utf-8"))["session_id"]
            FAKE_SHORT["on"] = True
            r1 = jpost(f"/api/probes/letters/{sid3}/audio", child3, wav)
            assert r1 == {"session_id": sid3, "stage": "recorded", "retry": True}, r1
            v3 = jget(f"/api/probes/letters/{sid3}")["session"]
            unread3 = [i for i in v3["items"] if i["status"] == "unread"]
            assert v3["incomplete"] is True and len(unread3) >= 14 and v3["summary"]["incomplete"] and v3["summary"]["total"] == 20, v3["summary"]
            assert all(i["ok"] is None and i["code"] is None and i["band"] is None for i in unread3), unread3[0]
            assert all(i["band"] != "high" for i in v3["items"] if i["status"] == "read"), "squeezed letters are never high confidence"
            assert v3["summary"]["read"] == 20 - len(unread3) and v3["summary"]["pending"] == v3["summary"]["read"], v3["summary"]
            ibox = jget("/api/decisions")
            lit3 = next(i for i in ibox["items"] if i["type"] == "letters" and i["session_id"] == sid3)
            assert lit3["count"] == v3["summary"]["read"] <= 6, ("the inbox counts only the letters that were read", lit3)
            assert {r["code"]: r for r in jget("/api/students")["students"]}["c3"]["letters"]["pending"] == lit3["count"]
            cst = jget("/api/child/state", child3)
            assert cst["mode"] == "letters" and cst["retry"] is True and cst["session_id"] == sid3 and "summary" not in cst, cst
            assert req_status(f"/api/probes/letters/{sid3}/review", {"decisions": [{"index": unread3[0]["index"], "error": True}]}) == 200
            assert jget(f"/api/probes/letters/{sid3}")["session"]["items"][unread3[0]["index"]]["teacher"] is None, "an unread letter cannot be judged"
            r2 = jpost(f"/api/probes/letters/{sid3}/audio", child3, wav)  # retry 1: still short
            assert r2["retry"] is True
            r3 = jpost(f"/api/probes/letters/{sid3}/audio", child3, wav)  # retry 2: still short -> accepted, finish normally
            assert r3["retry"] is False, r3
            assert post_audio(f"/api/probes/letters/{sid3}/audio", wav, child3)[0] == 409, "no third retry"
            assert jget("/api/child/state", child3)["mode"] == "read", "after the last retry the child moves on"
            v3 = jget(f"/api/probes/letters/{sid3}")["session"]
            assert v3["attempt"] == 3 and len(v3["attempts"]) == 2 and v3["incomplete"] is True, (v3["attempt"], v3["attempts"])

            # a retry that is complete replaces the incomplete attempt (which stays on record)
            sid2 = json.loads(req("/api/probes/letters/assign", {"student_id": "c2"})[1].decode("utf-8"))["session_id"]
            assert jpost(f"/api/probes/letters/{sid2}/audio", child2b, wav)["retry"] is True
            FAKE_SHORT["on"] = False
            assert jpost(f"/api/probes/letters/{sid2}/audio", child2b, wav) == {"session_id": sid2, "stage": "recorded", "retry": False}
            v2 = jget(f"/api/probes/letters/{sid2}")["session"]
            assert v2["incomplete"] is False and v2["attempt"] == 2 and len(v2["attempts"]) == 1 and v2["summary"]["unread"] == 0, v2["summary"]
            assert v2["summary"]["correct"] == 17 and v2["summary"]["read"] == 20 and v2["summary"]["pending"] == 3, v2["summary"]
            assert next(i for i in jget("/api/decisions")["items"] if i["session_id"] == sid2)["count"] == 3
            assert post_audio(f"/api/probes/letters/{sid2}/audio", wav, child2b)[0] == 409, "a complete attempt is final"

            # ---------------- teacher inbox «القرارات»: derived from stored data, items vanish when resolved
            def inbox(token: str | None = None) -> dict:
                return json.loads(req("/api/decisions", token=token)[1].decode("utf-8"))

            def find(box: dict, typ: str, sid: str) -> dict | None:
                return next((i for i in box["items"] if i["type"] == typ and i["session_id"] == sid), None)

            assert req_status("/api/decisions", token="") == 401 and req_status("/api/decisions", token=child4) == 403, "teacher only"
            box = inbox()
            lit = find(box, "letters", lsid)  # one flagged letter (ض) is still undecided after the partial review above
            assert lit and lit["count"] == 1 and lit["student_id"] == "c4" and lit["target"] == f"#/letters/{lsid}", lit
            assert {"type", "student_id", "session_id", "count", "ts", "target"} <= set(lit)
            assert [i["ts"] for i in box["items"]] == sorted(i["ts"] for i in box["items"]), "oldest first"
            waiting0 = box["waiting_child"]

            req("/api/cases/reading_01_errors/evaluate", {"student_id": "c2", "session_id": "sx"})
            box = inbox()
            rev = find(box, "review", "sx")
            assert rev and rev["count"] == 3 and rev["student_id"] == "c2" and rev["target"] == "#/review/sx", rev

            req("/api/probes/letters/assign", {"student_id": "c3"})
            assert inbox()["waiting_child"] == waiting0 + 1, "an assigned task counts as waiting for the child"

            # deciding the last flagged letter resolves the letters item and attaches letter_drill
            rv2 = json.loads(req(f"/api/probes/letters/{lsid}/review", {"decisions": [{"index": ix["ض"], "error": True}]})[1].decode("utf-8"))["session"]
            assert rv2["summary"]["pending"] == 0
            assert find(inbox(), "letters", lsid) is None, "decided letters leave the inbox"
            assert rv2.get("letter_drill") and len(rv2["letter_drill"]["items"]) == 4, rv2.get("letter_drill")
            # Release letter drill to Child mode and verify full loop
            asg_ld = json.loads(req(f"/api/probes/letters/{lsid}/assign-drill", {})[1].decode("utf-8"))
            assert asg_ld["practice"]["status"] == "ready"
            cs4_ld = jget("/api/child/state", child4)
            assert cs4_ld["mode"] == "letter_drill" and cs4_ld["session_id"] == lsid, cs4_ld
            ld_prac = jget(f"/api/practice/{lsid}", child4)
            assert ld_prac["kind"] == "letter_drill" and len(ld_prac["items"]) == 4, ld_prac
            req("/api/drill/submit", {"student_id": "c4", "session_id": lsid, "skill_id": "visual_dots",
                                      "trials": [{"target": "خ", "chosen": "خَ", "correct": True, "rt_ms": 600, "skill_id": "visual_dots"}]}, token=child4)
            assert jget("/api/child/state", child4)["mode"] == "read", "completed letter drill unblocks child mode"

            # confirming only 1 of 3 keeps sx in stage=analyzed and inside the inbox
            req("/api/confirm", {"session_id": "sx", "student_id": "c2", "decisions": [{"diag_index": 0, "confirmed": True}]})
            assert find(inbox(), "review", "sx") is not None and find(inbox(), "review", "sx")["count"] == 2, "partial review must stay in inbox"
            # confirming the remaining errors resolves the review item
            req("/api/confirm", {"session_id": "sx", "student_id": "c2", "decisions": [{"diag_index": i, "confirmed": True} for i in range(1, 3)]})
            assert find(inbox(), "review", "sx") is None, "reviewed readings leave the inbox"

            # a finished re-reading appears as a result until the teacher opens the report
            code, raw = post_audio("/api/analyze-live", tone_wav(), TOKENS["teacher"], {
                "reference_text": cases_data["cases"][0]["reference_text"], "student_id": "c2", "is_reread": "1", "base_session_id": "sx"})
            assert code == 200 and "reread_session_id" in json.loads(raw.decode("utf-8")), (code, raw[:200])
            res_item = find(inbox(), "result", "sx")
            assert res_item and res_item["target"] == "#/report/sx" and res_item["total"] == 3, res_item
            s, rep = req("/api/sessions/sx")
            assert find(inbox(), "result", "sx") is not None, "reading the data alone does not mark it seen"
            assert req_status("/api/sessions/sx/seen", {}, token=child4) == 403 and req_status("/api/sessions/nope/seen", {}) == 404
            assert json.loads(req("/api/sessions/sx/seen", {})[1].decode("utf-8"))["seen"] == 1
            assert find(inbox(), "result", "sx") is None, "an opened result leaves the inbox"
            assert json.loads(req("/api/sessions/sx/seen", {})[1].decode("utf-8"))["seen"] == 0, "idempotent"
            assert len(json.loads(req("/api/sessions/sx")[1].decode("utf-8"))["rereads"]) == 1, "nothing is lost"

            # the demo workspace starts with a non-empty inbox, all labelled adult/demo, and never mixes with the real one
            dbox = inbox(demo_token)
            assert {i["type"] for i in dbox["items"]} == {"review", "letters", "result"} and dbox["waiting_child"] == 1, dbox
            assert all(i["data_origin"] == "demo" for i in dbox["items"]), dbox
            assert not any(i["session_id"].endswith("_inbox") for i in inbox()["items"]), "seed stays in the demo workspace"
            assert len(json.loads(req("/api/students", token=demo_token)[1].decode("utf-8"))["students"]) == 4
            newd = json.loads(req("/api/students", {"consent": True, "name": "رنا"}, token=demo_token)[1].decode("utf-8"))["student"]
            assert newd["code"] == "c5" and newd["name"] == "رنا", "a new demo student does not collide with the seeded c1..c4"


            # ---------------- profile summary: derived on read from the stored sessions, never stored twice
            assert req_status("/api/students/c4/summary", token="") == 401 and req_status("/api/students/c4/summary", token=child4) == 403
            assert req_status("/api/students/zz/summary") == 404
            sm4 = jget("/api/students/c4/summary")
            lv4 = sm4["level"]["letters"]
            assert sm4["student"]["code"] == "c4" and (lv4["correct"], lv4["read"], lv4["total"], lv4["auto"]) == (18, 20, 20, False), lv4
            assert lv4["weak_sets"] == ["ج ح خ", "ص ض"] and lv4["pct"] == 90 and sm4["level"]["reading"] is None and sm4["level"]["speed"] is None, sm4["level"]
            assert {e["code"]: (e["count"], e["auto_count"]) for e in sm4["errors"]} == {"reversal": (1, 0), "unclear": (1, 0)}, sm4["errors"]
            assert [p_["value"] for p_ in sm4["progress"]["letters"]] == [90] and [r_["type"] for r_ in sm4["sessions"]] == ["letters"], sm4["progress"]
            assert sm4["sessions"][0]["target"] == f"#/letters/{lsid}" and sm4["demo"] is False
            sm2 = jget("/api/students/c2/summary")
            rd2 = sm2["level"]["reading"]
            assert rd2["auto"] is False and rd2["total"] - rd2["correct"] == 3 and sm2["plan"]["assign_sid"] == "sx", (rd2, sm2["plan"])
            assert sm2["level"]["speed"]["value"] > 0 and len(sm2["progress"]["reading"]) == 2 and sm2["progress"]["reading"][0]["auto"] is True, sm2["progress"]
            assert len(sm2["progress"]["rereads"]) == 1 and sm2["progress"]["rereads"][0]["before"] == 3 and sm2["progress"]["rereads"][0]["decision"] is None
            assert sm2["level"]["letters"]["auto"] is True and sm2["level"]["letters"]["pending"] == 3, sm2["level"]["letters"]
            sm3 = jget("/api/students/c3/summary")
            assert sm3["plan"]["active"] is None and sm3["plan"]["assign_sid"] == "s3" and sm3["plan"]["target_skill"]["skill_id"], sm3["plan"]
            dsm3 = jget("/api/students/c3/summary", demo_token)
            assert dsm3["plan"]["active"]["status"] == "assigned" and dsm3["plan"]["active"]["items"] == 3 and dsm3["flags"]["training"] and dsm3["flags"]["waiting"], dsm3["plan"]
            listed = {r_["code"]: r_ for r_ in jget("/api/students")["students"]}
            assert listed["c4"]["level"]["letters"]["correct"] == 18 and listed["c2"]["level"]["accuracy"]["correct"] == rd2["correct"], listed["c4"]["level"]
            assert listed["c3"]["flags"]["training"] is False and listed["c4"]["flags"]["week"] is True and "_selftest" not in listed
            dsm = jget("/api/students/c2/summary", demo_token)
            assert dsm["demo"] is True and len(dsm["progress"]["letters"]) >= 3 and len(dsm["progress"]["reading"]) >= 2 and dsm["errors"], dsm["progress"]
            assert all(x_["data_origin"] == "demo" for x_ in dsm["sessions"]) and dsm["plan"]["assign_sid"] == "c2_h2"
            assert req_status(f"/api/practice/{dsm['plan']['assign_sid']}", token=demo_token) == 200
            assert len(jget("/api/students/c4/summary", demo_token)["progress"]["rereads"]) >= 2, "demo has coherent re-reading history"
            # Phase 1 checks: demo tier balance (3 attention, 1 normal c4), distinct consistent WCPM, coherent historical reread comparisons
            demo_list = {r_["code"]: r_ for r_ in jget("/api/students", demo_token)["students"]}
            assert demo_list["c4"]["screening"]["tier"] == "normal" and demo_list["c4"]["flags"]["attention"] is False, demo_list["c4"]["screening"]
            assert sum(1 for r_ in demo_list.values() if r_["flags"]["attention"]) == 3, {k: v["screening"] for k, v in demo_list.items()}
            demo_wpms = [demo_list[c]["level"]["wpm"] for c in ("c1", "c2", "c3", "c4")]
            assert len(set(demo_wpms)) == 4, f"demo students must have distinct WCPM: {demo_wpms}"
            c4_sess = jget("/api/sessions/c4_inbox", demo_token)
            assert c4_sess["summary"]["speed_wpm"] == c4_sess["rereads"][0]["wcpm_before"] == demo_list["c4"]["level"]["wpm"], (c4_sess["summary"], c4_sess["rereads"][0])
            assert c4_sess["session"]["transfer"]["correct_count"] == 2 and c4_sess["session"]["transfer"]["total"] == 3, c4_sess["session"].get("transfer")
            c1_h2 = jget("/api/sessions/c1_h2", demo_token)
            assert len(c1_h2["rereads"][0]["comparisons"]) == 2 and sum(1 for x in c1_h2["rereads"][0]["comparisons"] if x["improved"]) == 1, c1_h2["rereads"][0]
            # Cancel pending task unblocks new reading for c3, then demo reset restores clean demo state
            cp_res = json.loads(req("/api/students/c3/cancel-pending", {}, token=demo_token)[1].decode("utf-8"))
            assert cp_res["cancelled"] >= 1, cp_res
            assert jget("/api/students/c3/summary", demo_token)["plan"]["active"] is None
            assert req_status("/api/reset", {}, token=TOKENS["teacher"]) == 403, "real workspace cannot call demo reset"
            rst_res = json.loads(req("/api/reset", {}, token=demo_token)[1].decode("utf-8"))
            assert rst_res["workspace"] == "demo" and len(jget("/api/students", demo_token)["students"]) == 4, rst_res
            assert jget("/api/students/c3/summary", demo_token)["plan"]["active"]["status"] == "assigned"

            # ---------------- re-reading decision (continue / change / refer), stored on the reading
            assert req_status("/api/sessions/sx/reread-decision", {"decision": "bogus"}) == 400
            assert req_status("/api/sessions/sx/reread-decision", {"decision": "change"}, token=child4) == 403
            assert req_status("/api/sessions/nope/reread-decision", {"decision": "change"}) == 404
            rdd = json.loads(req("/api/sessions/sx/reread-decision", {"decision": "change"})[1].decode("utf-8"))
            assert rdd["reread_decision"]["decision"] == "change"
            assert jget("/api/sessions/sx")["session"]["reread_decision"]["decision"] == "change"
            assert jget("/api/students/c2/summary")["progress"]["rereads"][0]["decision"] == "change"

            # ---------------- accuracy self-test: the teacher misreads letters on purpose, the system is compared
            labels_before = jget("/api/labels", TOKENS["admin"])["count"]
            adult_before = jget("/api/eval?group=adult", TOKENS["admin"])["sessions"]
            planned = [ix["ث"], ix["ض"], ix["ب"]]  # the fake aligner flags ث ض خ
            assert post_audio("/api/probes/letters/new/audio", wav, child4, {"selftest": "1", "planned": json.dumps(planned)})[0] == 403, "a child cannot self-test"
            assert post_audio("/api/probes/letters/new/audio", wav, TOKENS["teacher"], {"selftest": "1", "planned": "[99]"})[0] == 400
            assert post_audio("/api/probes/letters/new/audio", wav, TOKENS["teacher"], {"selftest": "1", "planned": "oops"})[0] == 400
            assert jget("/api/selftests")["tests"] == []
            code, raw = post_audio("/api/probes/letters/new/audio", wav, TOKENS["teacher"], {"selftest": "1", "planned": json.dumps(planned)})
            stj = json.loads(raw.decode("utf-8"))
            assert code == 200 and stj["selftest"] is True and stj["session_id"].startswith("st_"), (code, raw)
            stv = jget("/api/selftests")
            assert len(stv["tests"]) == 1 and stv["tests"][0]["id"] == stj["session_id"], stv
            cp = stv["tests"][0]["comparison"]
            assert (cp["planned_n"], cp["caught"], cp["missed"], cp["false_alarms"], cp["flagged"]) == (3, 2, 1, 1, 3), cp
            assert cp["recall"] == 0.667 and cp["precision"] == 0.667, cp
            orow = {r_["letter"]: r_["outcome"] for r_ in cp["rows"]}
            assert orow["ث"] == "caught" and orow["ب"] == "missed" and orow["خ"] == "false_alarm" and orow["ر"] == "ok" and len(cp["rows"]) == 20, orow
            assert stv["totals"]["tests"] == 1 and stv["totals"]["small"] is True and stv["totals"]["recall"] == 0.667, stv["totals"]
            assert req_status(f"/api/sessions/{stj['session_id']}/audio") == 200
            assert req_status("/api/selftests", token=child4) == 403 and req_status("/api/selftests", token="") == 401
            assert req_status(f"/api/probes/letters/{stj['session_id']}") == 404, "a self-test is not a child's result"
            assert jget("/api/labels", TOKENS["admin"])["count"] == labels_before, "a self-test never creates labels"
            assert jget("/api/eval?group=adult", TOKENS["admin"])["sessions"] == adult_before and jget("/api/eval?group=child", TOKENS["admin"])["sessions"] == 0, "self-tests stay out of the evaluation"
            assert not any(i_["session_id"] == stj["session_id"] for i_ in inbox()["items"]), "a self-test never reaches the inbox"
            assert "_selftest" not in {r_["code"] for r_ in jget("/api/students")["students"]}
            con = sqlite3.connect(str(db_path))
            assert con.execute("SELECT speaker_group, data_origin FROM sessions WHERE kind='selftest_letters'").fetchall() == [("adult", "selftest")]
            con.close()
            dst = jget("/api/selftests", demo_token)
            assert len(dst["tests"]) == 0 and dst["totals"]["planned_n"] == 0, "demo never carries invented accuracy numbers"
            assert len(jget("/api/selftests")["tests"]) == 1, "workspaces never mix"

            print("[PASS] e2e server tests: UI, eval_01, teacher_confirm, disk_persistence, students_consent, history, game_contract_api, eval_03, drill_submit, reread_transfer, disclosure, error_codes, letters_probe, decisions_inbox, student_summary, reread_decision, accuracy_selftest")
        finally:
            if os.name == "nt":  # the venv launcher spawns the real python: kill the whole tree so SQLite files unlock
                subprocess.run(["taskkill", "/F", "/T", "/PID", str(proc.pid)], capture_output=True)
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
            log_fh.close()


if __name__ == "__main__":
    main()
