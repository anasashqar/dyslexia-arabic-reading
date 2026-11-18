"""FastAPI server — reading analysis, teacher confirmation, personalized practice, and rereading transfer."""

from __future__ import annotations

import base64
import hmac
import json
import os
import statistics
import subprocess
import tempfile
import time
from pathlib import Path
from typing import Dict, List, Optional

os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("OMP_NUM_THREADS", "1")
DEFAULT_MODAL_URL = "https://anasashqar--dyslexia-reading-aligner-alignerworker-endpoint.us-east.modal.run"
os.environ.setdefault("MODAL_ANALYZE_URL", DEFAULT_MODAL_URL)

from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

ROOT = Path(__file__).resolve().parents[1]
TESTS_DIR = ROOT / "tests"
STATIC_DIR = ROOT / "static"

import sys

if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from core import auth
from core.adapter import TextAdapter, strip_diacritics
from core.practice import build_practice_items, clean_target_word
from core.skills import SKILL_CURRICULUM, classify_event
from core.storage import Store, get_store
from core.tracker import SkillTracker

app = FastAPI(title="Dyslexia Reading & Practice Loop API", version="0.2.0")
ALLOWED_ORIGINS = [
    o.strip()
    for o in os.environ.get(
        "NABRAH_ALLOWED_ORIGINS",
        "https://nabrah.pages.dev,https://dyslexia-ar.pages.dev,http://127.0.0.1:8000,http://localhost:8000",
    ).split(",")
    if o.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)


def _claims(request: Request) -> dict:
    header = request.headers.get("authorization", "")
    token = header[7:].strip() if header.lower().startswith("bearer ") else ""
    if not token and request.url.path.endswith("/audio"):
        token = request.query_params.get("access_token", "")  # <audio> elements cannot send headers
    claims = auth.verify(token) if token else None
    if claims is None:
        raise HTTPException(status_code=401, detail="سجّل الدخول")
    return claims


def need(*roles: str):
    """Dependency: the caller must hold one of `roles` (an admin may do anything a teacher can)."""

    def dep(claims: dict = Depends(_claims)) -> dict:
        role = claims["role"]
        if role == "admin" or role in roles:
            return claims
        raise HTTPException(status_code=403, detail="غير مسموح")

    return dep


def _teacher_or_service(request: Request) -> dict:
    """`/analyze` accepts a teacher token, or the server-to-server key when a local server forwards audio to Modal."""
    key = os.environ.get("NABRAH_SERVICE_KEY", "").strip()
    given = request.headers.get("x-service-key", "")
    if key and hmac.compare_digest(given.encode("utf-8"), key.encode("utf-8")):
        return {"role": "service", "ws": "real"}
    claims = _claims(request)
    if claims["role"] not in ("teacher", "admin"):
        raise HTTPException(status_code=403, detail="غير مسموح")
    return claims


def _own_student(claims: dict, student_id: str) -> None:
    """A child token can only touch its own student code."""
    if claims["role"] == "child" and claims.get("student") != student_id:
        raise HTTPException(status_code=403, detail="غير مسموح")


def _store(claims: dict) -> Store:
    """The database of the caller's workspace (`real` or `demo`)."""
    return get_store(claims.get("ws", "real"))


def _require_student(st: Store, student_id: str) -> dict:
    row = st.get_student(student_id)
    if row is None:
        raise HTTPException(status_code=404, detail="الطالب غير موجود")
    return row


def _resave(st: Store, sid: str, session: dict) -> None:
    """Persist a modified session result, keeping its workspace metadata."""
    m = st.session_meta(sid) or {}
    st.put_session(
        sid,
        session["student_id"],
        session,
        kind=m.get("kind", "live"),
        speaker_group=m.get("speaker_group", "child"),
        data_origin=m.get("data_origin", "live"),
    )


ADAPTER = TextAdapter()
LOCAL_ALIGNER = None

with (TESTS_DIR / "demo_cases.json").open("r", encoding="utf-8") as fh:
    DEMO_DATA = json.load(fh)


def _tracker_snapshot(tracker: SkillTracker) -> List[dict]:
    items = []
    for sid, inter in SKILL_CURRICULUM.items():
        st = tracker.get_state(sid)
        items.append({
            "skill_id": sid,
            "title_ar": inter.title_ar,
            "p_known": round(st.p_known, 3),
            "attempts": st.attempts,
            "sessions_seen": st.sessions_seen,
            "support_level": st.support_level,
            "mastered": st.mastered,
            "referral_flag": st.referral_flag,
        })
    return items


def _build_practice_payload(
    session_id: str,
    student_id: str,
    primary_skill: str,
    diagnostics: List[dict],
    reference_text: str,
    audio_url: str = "",
) -> dict:
    """Build practice items from confirmed (or candidate) errors, matching game_contract.md."""
    items = build_practice_items(
        confirmed_errors=diagnostics,
        passage_text=reference_text,
        audio_base_url=audio_url,
        diacritize_word_fn=lambda w: ADAPTER.diacritize_word(
            w,
            sentence_context=reference_text,
            strip_final_case=False,
        ),
    )
    inter = SKILL_CURRICULUM.get(primary_skill, SKILL_CURRICULUM["fluency_hesitation"])
    return {
        "session_id": session_id,
        "student_id": student_id,
        "skill_id": primary_skill,
        "title_ar": inter.title_ar,
        "strategy_ar": inter.strategy_ar,
        "status": "ready",
        "items": items,
    }


def _awaiting_practice(session_id: str, student_id: str, primary_skill: str) -> dict:
    """Empty practice shell: nothing is offered to the child until the teacher confirms errors."""
    inter = SKILL_CURRICULUM.get(primary_skill, SKILL_CURRICULUM["fluency_hesitation"])
    return {
        "session_id": session_id,
        "student_id": student_id,
        "skill_id": primary_skill,
        "title_ar": inter.title_ar,
        "strategy_ar": inter.strategy_ar,
        "status": "awaiting_teacher",
        "items": [],
    }


def _evaluate_pipeline(
    st: Store,
    student_id: str,
    session_id: str,
    events: List[dict],
    wcpm: float,
    reference_text: str,
    next_passage: str,
    audio_url: str = "",
    update_bkt: bool = False,
    meta: Optional[dict] = None,
    persist: bool = True,
) -> dict:
    tracker = st.tracker(student_id)
    classified: List[dict] = []
    focus_letters: set[str] = set()
    touched_skills: set[str] = set()
    trouble_words: List[str] = []
    annotated_events: List[dict] = []

    for idx, ev in enumerate(events):
        play_start = ev["start"]
        if ev.get("pre_gap", 0.0) > 0.30 and ev.get("pre_gap_has_speech"):
            play_start = max(0.0, round(ev["start"] - ev["pre_gap"] - 0.05, 3))
        play_end = round(ev["end"] + 0.08, 3)

        prev_word = events[idx - 1]["word"] if idx > 0 else None
        ev_copy = {**ev, "play_start": play_start, "play_end": play_end}
        err = classify_event(ev, prev_word=prev_word)
        if err is not None:
            sid = err["skill_id"]
            touched_skills.add(sid)
            focus_letters.update(err.get("focus_letters", []))
            clean_w = clean_target_word(err["word"])
            if clean_w:
                trouble_words.append(clean_w)
            if update_bkt:
                tracker.update(sid, correct=False, session_id=session_id)
            inter = err["intervention"]
            err_serializable = {
                "diag_index": len(classified),
                "event_index": idx,
                "word": err["word"],
                "clean_word": clean_w,
                "error_type": err["error_type"],
                "skill_id": sid,
                "skill_title": inter.title_ar,
                "strategy_ar": inter.strategy_ar,
                "observed_approx": err.get("observed_approx", ""),
                "confused_pairs": [list(p) for p in err.get("confused_pairs", [])],
                "focus_letters": err.get("focus_letters", []),
                "dialect_alert": bool(err.get("dialect_alert", False)),
                "dialect_note_ar": err.get("dialect_note_ar", ""),
                "play_start": play_start,
                "play_end": play_end,
                "confirmed": None,
            }
            classified.append(err_serializable)
            ev_copy["diagnosis"] = err_serializable
        else:
            ev_copy["diagnosis"] = None
        annotated_events.append(ev_copy)

    candidate_skills = [s for s in SKILL_CURRICULUM if s in touched_skills] or list(SKILL_CURRICULUM.keys())
    primary_skill = min(candidate_skills, key=lambda s: tracker.get_state(s).p_known)
    primary_state = tracker.get_state(primary_skill)

    # Full vowelization on trouble words: a hypothesis under test (evidence is mixed), not an established benefit
    scaffolded_current = ADAPTER.adapt(
        reference_text,
        level="low",
        focus_letters=sorted(focus_letters),
        trouble_words=trouble_words,
    )
    adapted_next = ADAPTER.adapt(
        next_passage,
        level=primary_state.support_level,
        focus_letters=sorted(focus_letters),
        trouble_words=trouble_words,
    )

    # Practice is built only after the teacher confirms errors (`/api/confirm`), never from raw suggestions.
    practice_payload = _awaiting_practice(session_id, student_id, primary_skill)

    errors_count = sum(1 for e in events if e["status"] in ("omitted", "mismatch_or_disfluent"))
    hesitations_count = sum(1 for e in events if e["status"] == "hesitation_or_repeat")

    result = {
        "student_id": student_id,
        "session_id": session_id,
        "reference_text": reference_text,
        "scaffolded_text": scaffolded_current.display_text,
        "audio_url": audio_url,
        "wcpm": wcpm,
        "errors_count": errors_count,
        "hesitations_count": hesitations_count,
        "total_words": len(events),
        "events": annotated_events,
        "diagnostics": classified,
        "primary_skill": primary_skill,
        "support_level": primary_state.support_level,
        "adapted_next": {
            "raw": next_passage,
            "display_text": adapted_next.display_text,
            "aligner_text": adapted_next.aligner_text,
            "focus_letters": sorted(focus_letters),
        },
        "drill": practice_payload,
        "skills": _tracker_snapshot(tracker),
    }

    if persist:
        meta = meta or {}
        st.put_session(
            session_id,
            student_id,
            result,
            kind=meta.get("kind", "live"),
            speaker_group=meta.get("speaker_group", "child"),
            data_origin=meta.get("data_origin", "live"),
            audio_path=meta.get("audio_path"),
        )
        st.put_practice(session_id, None)  # a fresh analysis never inherits an older practice
    return result


class EvaluateCaseRequest(BaseModel):
    student_id: str = "c1"
    session_id: str = "s1"


class ConfirmDecision(BaseModel):
    diag_index: int
    confirmed: bool


class ConfirmRequest(BaseModel):
    session_id: str
    student_id: str = "c1"
    decisions: List[ConfirmDecision]


class AdaptRequest(BaseModel):
    text: str
    level: str = "medium"
    focus_letters: List[str] = []
    trouble_words: List[str] = []


class DrillTrial(BaseModel):
    target: str
    chosen: str
    correct: bool
    rt_ms: int
    item_id: Optional[str] = None
    skill_id: Optional[str] = None


class DrillSubmitRequest(BaseModel):
    student_id: str = "c1"
    session_id: str = "s1"
    skill_id: str = "visual_dots"
    trials: List[DrillTrial]
    next_passage: str = DEMO_DATA["passages"][0]["text"]
    focus_letters: List[str] = []


class RereadCompareRequest(BaseModel):
    session_id: str
    student_id: str = "c1"
    reread_events: Optional[List[dict]] = None
    reread_wcpm: Optional[float] = None


class GoogleLoginRequest(BaseModel):
    credential: str


class UserRequest(BaseModel):
    email: str


class ChildTokenRequest(BaseModel):
    student_id: str


class StudentRegisterRequest(BaseModel):
    age: Optional[int] = None
    grade: str = ""
    consent: bool = False
    scopes: List[str] = ["record", "store"]


class ConsentRequest(BaseModel):
    scopes: List[str] = ["record", "store"]


@app.get("/api/config")
def public_config() -> dict:
    """What the sign-in page needs (the Google client id is public by design)."""
    return {"google_client_id": auth.client_id(), "login_enabled": auth.login_enabled()}


@app.post("/api/login/google")
def login_google(body: GoogleLoginRequest, request: Request) -> dict:
    client = request.client.host if request.client else "?"
    if not auth.login_enabled():
        raise HTTPException(status_code=503, detail="الدخول بحساب Google غير مفعّل بعد")
    if auth.too_many_failures(client):
        raise HTTPException(status_code=429, detail="محاولات كثيرة، انتظر قليلاً")
    email = auth.verify_google(body.credential)
    if email is None:
        auth._FAILS.setdefault(client, []).append(time.time())
        raise HTTPException(status_code=401, detail="تعذّر التحقق من الحساب")
    if email in auth.admin_emails():
        return {**auth.issue("admin", ws="real"), "email": email}
    if get_store("real").has_user(email):
        return {**auth.issue("teacher", ws="real"), "email": email}
    raise HTTPException(status_code=403, detail="هذا الحساب غير مسموح له بالدخول")


@app.post("/api/login/demo")
def login_demo() -> dict:
    """Public demo: sample data only, a separate workspace with no real child data."""
    return auth.demo_session()


@app.get("/api/users")
def list_users(claims: dict = Depends(need("admin"))) -> dict:
    return {"admins": sorted(auth.admin_emails()), "teachers": get_store("real").users()}


@app.post("/api/users")
def add_user(body: UserRequest, claims: dict = Depends(need("admin"))) -> dict:
    email = body.email.strip().lower()
    if "@" not in email:
        raise HTTPException(status_code=400, detail="إيميل غير صحيح")
    get_store("real").add_user(email, claims.get("email") or "admin")
    return {"teachers": get_store("real").users()}


@app.delete("/api/users")
def remove_user(email: str, claims: dict = Depends(need("admin"))) -> dict:
    get_store("real").remove_user(email)
    return {"teachers": get_store("real").users()}


@app.get("/api/me")
def me(claims: dict = Depends(_claims)) -> dict:
    return {k: claims.get(k) for k in ("role", "ws", "student", "exp")}


@app.post("/api/child-token")
def child_token(body: ChildTokenRequest, claims: dict = Depends(need("teacher"))) -> dict:
    """Teacher starts a child session: a short-lived token scoped to one consented student."""
    student = _require_student(_store(claims), body.student_id)
    if not student["consent"]:
        raise HTTPException(status_code=403, detail="لا توجد موافقة ولي الأمر")
    return auth.issue("child", ws=claims.get("ws", "real"), student=body.student_id)


@app.get("/")
def serve_index():
    index_path = STATIC_DIR / "index.html"
    if index_path.exists():
        return FileResponse(index_path)
    return {"status": "ok", "service": "dyslexia-api"}


@app.get("/health")
def health_check() -> dict:
    live_ready = (
        (LOCAL_ALIGNER is not None)
        or bool(os.environ.get("MODAL_ANALYZE_URL", "").strip())
        or os.environ.get("ENABLE_LOCAL_ALIGNER", "0") == "1"
    )
    return {"status": "ok", "live_aligner_ready": live_ready}


@app.get("/api/cases")
def list_cases() -> dict:
    live_ready = (
        (LOCAL_ALIGNER is not None)
        or bool(os.environ.get("MODAL_ANALYZE_URL", "").strip())
        or os.environ.get("ENABLE_LOCAL_ALIGNER", "0") == "1"
    )
    return {
        "live_aligner_ready": live_ready,
        "passages": DEMO_DATA["passages"],
        "cases": [
            {
                "id": c["id"],
                "title": c["title"],
                "reference_text": c["reference_text"],
                "wcpm": c["wcpm"],
            }
            for c in DEMO_DATA["cases"]
        ],
    }


@app.get("/api/cases/{case_id}/audio")
def get_case_audio(case_id: str) -> FileResponse:
    case = next((c for c in DEMO_DATA["cases"] if c["id"] == case_id), None)
    if case is None:
        raise HTTPException(status_code=404, detail="Case not found")
    path = TESTS_DIR / case["audio_file"]
    if not path.exists():
        raise HTTPException(status_code=404, detail="Audio missing")
    return FileResponse(path, media_type="audio/wav")


@app.post("/api/cases/{case_id}/evaluate")
def evaluate_case(case_id: str, body: EvaluateCaseRequest, claims: dict = Depends(need("teacher"))) -> dict:
    case = next((c for c in DEMO_DATA["cases"] if c["id"] == case_id), None)
    if case is None:
        raise HTTPException(status_code=404, detail="Case not found")
    session_id = body.session_id or f"case_{case_id}"
    st = _store(claims)
    _require_student(st, body.student_id)
    return _evaluate_pipeline(
        st,
        student_id=body.student_id,
        session_id=session_id,
        events=case["events"],
        wcpm=case["wcpm"],
        reference_text=case["reference_text"],
        next_passage=case["next_passage"],
        audio_url=f"/api/cases/{case_id}/audio",
        update_bkt=False,
        meta={"kind": "sample", "speaker_group": "adult", "data_origin": "demo"},
    )


@app.post("/api/confirm")
def confirm_diagnostics(body: ConfirmRequest, claims: dict = Depends(need("teacher"))) -> dict:
    """Apply teacher confirm/reject decisions, update BKT ONLY on confirmed errors, and build practice."""
    st = _store(claims)
    session = st.get_session(body.session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="الجلسة غير موجودة")
    if session["student_id"] != body.student_id:
        raise HTTPException(status_code=400, detail="الجلسة لطالب آخر")

    tracker = st.tracker(body.student_id)
    decision_map = {d.diag_index: d.confirmed for d in body.decisions}

    confirmed_diags: List[dict] = []
    rejected_count = 0
    pending_count = 0
    touched_skills: set[str] = set()
    focus_letters: set[str] = set()
    trouble_words: List[str] = []

    seen_confirm = st.seen(body.student_id)
    confirm_key = f"confirm_{body.session_id}"
    should_update_bkt = confirm_key not in seen_confirm
    seen_confirm.add(confirm_key)

    new_labels: List[dict] = []
    for diag in session["diagnostics"]:
        idx = diag["diag_index"]
        # No decision means "pending": never treated as confirmed (no label, no BKT update, no practice).
        is_confirmed = decision_map.get(idx)
        diag["confirmed"] = is_confirmed
        if is_confirmed is None:
            pending_count += 1
            continue

        # Store ground-truth teacher label for classifier training
        ev_idx = diag.get("event_index", -1)
        if 0 <= ev_idx < len(session["events"]):
            new_labels.append({
                "session_id": body.session_id,
                "student_id": body.student_id,
                "word": diag["clean_word"],
                "event": session["events"][ev_idx],
                "teacher_confirmed": is_confirmed,
            })

        if is_confirmed:
            confirmed_diags.append(diag)
            sid = diag["skill_id"]
            touched_skills.add(sid)
            focus_letters.update(diag.get("focus_letters", []))
            if diag.get("clean_word"):
                trouble_words.append(diag["clean_word"])
            if should_update_bkt:
                tracker.update(sid, correct=False, session_id=body.session_id)
        else:
            rejected_count += 1

    if new_labels:
        st.upsert_labels(new_labels)
    st.save_tracker(body.student_id)

    candidate_skills = [s for s in SKILL_CURRICULUM if s in touched_skills] or [session["primary_skill"]]
    primary_skill = min(candidate_skills, key=lambda s: tracker.get_state(s).p_known)

    scaffolded = ADAPTER.adapt(
        session["reference_text"],
        level="low",
        focus_letters=sorted(focus_letters),
        trouble_words=trouble_words,
    )
    session["scaffolded_text"] = scaffolded.display_text

    practice_payload = _build_practice_payload(
        session_id=body.session_id,
        student_id=body.student_id,
        primary_skill=primary_skill,
        diagnostics=confirmed_diags,
        reference_text=session["reference_text"],
        audio_url=session.get("audio_url", ""),
    )
    st.put_practice(body.session_id, practice_payload)
    session["drill"] = practice_payload
    session["skills"] = _tracker_snapshot(tracker)
    _resave(st, body.session_id, session)
    st.append_history({
        "kind": "confirm",
        "session_id": body.session_id,
        "student_id": body.student_id,
        "wcpm": session.get("wcpm"),
        "confirmed_count": len(confirmed_diags),
        "rejected_count": rejected_count,
        "pending_count": pending_count,
        "words": trouble_words,
        "primary_skill": primary_skill,
    })

    return {
        "session_id": body.session_id,
        "student_id": body.student_id,
        "confirmed_count": len(confirmed_diags),
        "rejected_count": rejected_count,
        "pending_count": pending_count,
        "scaffolded_text": scaffolded.display_text,
        "practice": practice_payload,
        "skills": session["skills"],
    }


DEMO_PREFIXES = ("demo", "test")


def _demo_practice(st: Store, session_id: str, student_id: str) -> dict:
    """Explicitly labelled adult demo practice (for the game team and the public demo only). Never persisted."""
    case = DEMO_DATA["cases"][0]
    res = _evaluate_pipeline(
        st,
        student_id=student_id,
        session_id=session_id,
        events=case["events"],
        wcpm=case["wcpm"],
        reference_text=case["reference_text"],
        next_passage=case["next_passage"],
        audio_url=f"/api/cases/{case['id']}/audio",
        update_bkt=False,
        persist=False,
    )
    payload = _build_practice_payload(
        session_id=session_id,
        student_id=student_id,
        primary_skill=res["primary_skill"],
        diagnostics=res["diagnostics"],
        reference_text=case["reference_text"],
        audio_url=f"/api/cases/{case['id']}/audio",
    )
    return {**payload, "demo": True, "speaker_group": "adult", "data_origin": "demo"}


@app.get("/api/practice/{session_id}")
def get_practice(session_id: str, student_id: str = "c1", claims: dict = Depends(need("teacher", "child"))) -> dict:
    payload = _practice_for(_store(claims), session_id, student_id)
    _own_student(claims, payload.get("student_id", student_id))
    return payload


def _practice_for(st: Store, session_id: str, student_id: str) -> dict:
    """Practice for the game (`docs/game_contract.md`): teacher-confirmed items only.

    Unknown sessions return 404. Only ids starting with `demo`/`test` return a labelled adult demo.
    """
    ready = st.get_practice(session_id)
    if ready is not None:
        return ready
    if session_id.startswith(DEMO_PREFIXES):
        return _demo_practice(st, session_id, student_id)
    pending = st.get_session(session_id)
    if pending is not None:
        return pending["drill"]
    raise HTTPException(status_code=404, detail="الجلسة غير موجودة")


@app.post("/api/adapt")
def adapt_passage(body: AdaptRequest, claims: dict = Depends(need("teacher"))) -> dict:
    adapted = ADAPTER.adapt(
        body.text,
        level=body.level,
        focus_letters=body.focus_letters,
        trouble_words=body.trouble_words,
    )
    return {
        "display_text": adapted.display_text,
        "aligner_text": adapted.aligner_text,
        "tokens": adapted.tokens,
    }


@app.post("/api/drill/submit")
def submit_drill(body: DrillSubmitRequest, claims: dict = Depends(need("teacher", "child"))) -> dict:
    _own_student(claims, body.student_id)
    st = _store(claims)
    _require_student(st, body.student_id)
    tracker = st.tracker(body.student_id)
    for t in body.trials:
        trial_skill = t.skill_id if (t.skill_id and t.skill_id in SKILL_CURRICULUM) else body.skill_id
        tracker.update(trial_skill, correct=t.correct, session_id=body.session_id)
    st.save_tracker(body.student_id)

    state = tracker.get_state(body.skill_id)
    rts = [t.rt_ms for t in body.trials if t.rt_ms > 0]
    median_rt = int(statistics.median(rts)) if rts else 0
    acc = round(sum(1 for t in body.trials if t.correct) / max(len(body.trials), 1), 2)
    st.append_history({
        "kind": "drill",
        "session_id": body.session_id,
        "student_id": body.student_id,
        "trials": len(body.trials),
        "correct": sum(1 for t in body.trials if t.correct),
        "median_rt_ms": median_rt,
    })
    adapted = ADAPTER.adapt(body.next_passage, level=state.support_level, focus_letters=body.focus_letters)

    return {
        "skill_id": body.skill_id,
        "accuracy": acc,
        "median_rt_ms": median_rt,
        "p_known": round(state.p_known, 3),
        "support_level": state.support_level,
        "referral_flag": state.referral_flag,
        "adapted_next": {
            "raw": body.next_passage,
            "display_text": adapted.display_text,
            "aligner_text": adapted.aligner_text,
        },
        "skills": _tracker_snapshot(tracker),
    }


@app.post("/api/reread/compare")
def compare_reread_endpoint(body: RereadCompareRequest, claims: dict = Depends(need("teacher", "child"))) -> dict:
    _own_student(claims, body.student_id)
    return compare_reread(_store(claims), body)


def compare_reread(st: Store, body: RereadCompareRequest) -> dict:
    """Measure transfer from practice back to connected text on the same sentence.

    Requires a real re-reading (events + wcpm from an actual recording). Nothing is simulated.
    """
    session = st.get_session(body.session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="الجلسة غير موجودة")
    if session["student_id"] != body.student_id:
        raise HTTPException(status_code=400, detail="الجلسة لطالب آخر")
    if body.reread_events is None or body.reread_wcpm is None:
        raise HTTPException(status_code=400, detail="يلزم تسجيل إعادة القراءة لقياس الأثر")

    tracker = st.tracker(body.student_id)
    confirmed_diags = [d for d in session["diagnostics"] if d.get("confirmed") is True]
    confirmed_words = {d["clean_word"]: d for d in confirmed_diags if d.get("clean_word")}

    reread_events = body.reread_events
    reread_wcpm = body.reread_wcpm
    reread_status_by_word: Dict[str, str] = {}
    for ev in reread_events:
        w = strip_diacritics(ev.get("word", "")).strip()
        if w:
            reread_status_by_word[w] = ev.get("status", "ok")

    comparisons: List[dict] = []
    improved_count = 0
    unmeasured_count = 0
    for word, diag in confirmed_words.items():
        after_status = reread_status_by_word.get(word)
        if after_status is None:
            after_status = "unmeasured"  # word absent from the re-reading: never counted as improved
            unmeasured_count += 1
        improved = after_status == "ok"
        if improved:
            improved_count += 1
            tracker.update(diag["skill_id"], correct=True, session_id=f"{body.session_id}_reread")
        comparisons.append({
            "word": word,
            "skill_id": diag["skill_id"],
            "skill_title": diag["skill_title"],
            "before_error_type": diag["error_type"],
            "after_status": after_status,
            "improved": improved,
        })

    st.save_tracker(body.student_id)
    st.append_history({
        "kind": "reread",
        "session_id": body.session_id,
        "student_id": body.student_id,
        "wcpm_before": session["wcpm"],
        "wcpm_after": reread_wcpm,
        "improved_count": improved_count,
        "unmeasured_count": unmeasured_count,
        "total_confirmed": len(comparisons),
    })
    return {
        "session_id": body.session_id,
        "student_id": body.student_id,
        "reference_text": session["reference_text"],
        "wcpm_before": session["wcpm"],
        "wcpm_after": reread_wcpm,
        "wcpm_delta": round(reread_wcpm - session["wcpm"], 1),
        "improved_count": improved_count,
        "unmeasured_count": unmeasured_count,
        "total_confirmed": len(comparisons),
        "comparisons": comparisons,
        "reread_events": reread_events,
        "skills": _tracker_snapshot(tracker),
    }


@app.get("/api/students")
def list_students(claims: dict = Depends(need("teacher"))) -> dict:
    return {"students": _store(claims).students()}


@app.post("/api/students")
def create_student(body: StudentRegisterRequest, claims: dict = Depends(need("teacher"))) -> dict:
    st = _store(claims)
    try:
        row = st.register_student(age=body.age, grade=body.grade, consent=body.consent, scopes=body.scopes, by=claims["role"])
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {"student": row, "students": st.students()}


@app.post("/api/students/{code}/consent")
def set_consent(code: str, body: ConsentRequest, claims: dict = Depends(need("teacher"))) -> dict:
    st = _store(claims)
    _require_student(st, code)
    return {"student": st.set_consent(code, body.scopes, by=claims["role"])}


@app.delete("/api/students/{code}/consent")
def revoke_consent(code: str, claims: dict = Depends(need("teacher"))) -> dict:
    st = _store(claims)
    _require_student(st, code)
    return {"student": st.revoke_consent(code)}


@app.delete("/api/students/{code}")
def delete_student(code: str, claims: dict = Depends(need("admin"))) -> dict:
    """Erase all data of one child (recordings, sessions, labels, history, consent). Admin only."""
    st = _store(claims)
    _require_student(st, code)
    return {"deleted": code, **st.delete_student(code, claims["role"])}


@app.get("/api/history")
def get_history(student_id: str = "", limit: int = 40, claims: dict = Depends(need("teacher"))) -> dict:
    rows = _store(claims).history(student_id, max(1, min(limit, 200)))
    return {"count": len(rows), "history": rows}


@app.get("/api/student/{student_id}")
def get_student(student_id: str, claims: dict = Depends(need("teacher"))) -> dict:
    st = _store(claims)
    _require_student(st, student_id)
    return {"student_id": student_id, "skills": _tracker_snapshot(st.tracker(student_id))}


@app.post("/api/student/{student_id}/reset")
def reset_student(student_id: str, claims: dict = Depends(need("admin"))) -> dict:
    st = _store(claims)
    _require_student(st, student_id)
    st.reset_tracker(student_id)
    return {"student_id": student_id, "skills": _tracker_snapshot(st.tracker(student_id))}


@app.get("/api/labels")
def get_teacher_labels(claims: dict = Depends(need("admin"))) -> dict:
    rows = _store(claims).labels()
    return {"count": len(rows), "labels": rows}


@app.get("/api/sessions/{session_id}/audio")
def get_session_audio(session_id: str, claims: dict = Depends(need("teacher"))) -> FileResponse:
    path = _store(claims).audio_file(session_id)
    if path is None:
        raise HTTPException(status_code=404, detail="لا يوجد تسجيل")
    return FileResponse(path, media_type="audio/wav")


@app.get("/api/admin/backup")
def backup(claims: dict = Depends(need("admin"))) -> FileResponse:
    """Download a consistent copy of this workspace's database."""
    st = _store(claims)
    dest = Path(tempfile.gettempdir()) / f"nabrah_{st.ws}_{int(time.time())}.db"
    st.backup_to(dest)
    return FileResponse(dest, media_type="application/octet-stream", filename=f"nabrah_{st.ws}.db")


def _normalize_to_16k_wav(raw_bytes: bytes, ext: str = ".webm") -> bytes:
    if len(raw_bytes) < 256:
        raise HTTPException(status_code=400, detail="التسجيل قصير جداً أو فارغ؛ اضغط تسجيل حي واقرأ الجملة")
    if not ext.startswith("."):
        ext = f".{ext}"
    with tempfile.TemporaryDirectory() as tmpdir:
        in_path = Path(tmpdir) / f"input{ext}"
        wav_path = Path(tmpdir) / "norm_16k.wav"
        in_path.write_bytes(raw_bytes)
        proc = subprocess.run(
            ["ffmpeg", "-y", "-i", str(in_path), "-ar", "16000", "-ac", "1", str(wav_path)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
        )
        if proc.returncode != 0 or not wav_path.exists():
            raise HTTPException(status_code=400, detail="تعذر قراءة صيغة الصوت المسجل؛ تأكد من الميكروفون")
        return wav_path.read_bytes()


def _run_aligner_on_wav(wav_bytes: bytes, reference_text: str) -> dict:
    global LOCAL_ALIGNER
    modal_url = os.environ.get("MODAL_ANALYZE_URL", "").strip()
    local_enabled = os.environ.get("ENABLE_LOCAL_ALIGNER", "0") == "1"

    if LOCAL_ALIGNER is not None or local_enabled:
        if LOCAL_ALIGNER is None:
            from core.aligner import ReadingAligner

            LOCAL_ALIGNER = ReadingAligner()
        with tempfile.TemporaryDirectory() as tmpdir:
            wav_path = Path(tmpdir) / "norm_16k.wav"
            wav_path.write_bytes(wav_bytes)
            try:
                return LOCAL_ALIGNER.analyze(str(wav_path), reference_text)
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc))
            except Exception as exc:
                raise HTTPException(status_code=500, detail=f"تعذر تحليل الصوت: {exc}")

    if modal_url:
        import urllib.error
        import urllib.request

        target_url = modal_url if modal_url.rstrip("/").endswith("/analyze") else f"{modal_url.rstrip('/')}/analyze"
        payload = json.dumps({
            "audio_b64": base64.b64encode(wav_bytes).decode("ascii"),
            "reference_text": reference_text,
            "ext": ".wav",
        }).encode("utf-8")
        headers = {"Content-Type": "application/json"}
        service_key = os.environ.get("NABRAH_SERVICE_KEY", "").strip()
        if service_key:
            headers["X-Service-Key"] = service_key
        req = urllib.request.Request(target_url, data=payload, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            err_raw = exc.read().decode("utf-8", errors="ignore")
            try:
                msg = json.loads(err_raw).get("detail") or err_raw
            except Exception:
                msg = err_raw or str(exc)
            raise HTTPException(status_code=400 if 400 <= exc.code < 500 else 502, detail=msg)
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"تعذر الاتصال بخادم التحليل الصوتي: {exc}")

    raise HTTPException(
        status_code=503,
        detail="التحليل الصوتي الحي يتطلب ربط خادم الصوت. اختر إحدى العينات المسجّلة.",
    )


@app.post("/analyze")
def analyze_raw(body: dict, claims: dict = Depends(_teacher_or_service)) -> dict:
    """Direct alignment endpoint accepting `{audio_b64, reference_text, ext}`."""
    raw_bytes = base64.b64decode(body["audio_b64"])
    wav_bytes = _normalize_to_16k_wav(raw_bytes, body.get("ext", ".webm"))
    return _run_aligner_on_wav(wav_bytes, body["reference_text"])


@app.post("/api/analyze-live")
async def analyze_live(
    audio: UploadFile = File(...),
    reference_text: str = Form(...),
    student_id: str = Form("c1"),
    next_passage: str = Form(DEMO_DATA["passages"][1]["text"]),
    is_reread: str = Form("0"),
    base_session_id: str = Form(""),
    speaker_group: str = Form(""),
    claims: dict = Depends(need("teacher", "child")),
) -> dict:
    """Convert browser audio via ffmpeg to 16kHz mono WAV, run the aligner, and keep the recording."""
    _own_student(claims, student_id)
    st = _store(claims)
    student = _require_student(st, student_id)
    if not student["consent"]:
        raise HTTPException(status_code=403, detail="لا توجد موافقة ولي الأمر")
    suffix = Path(audio.filename or "rec.webm").suffix or ".webm"
    raw_bytes = await audio.read()
    wav_bytes = _normalize_to_16k_wav(raw_bytes, suffix)
    result = _run_aligner_on_wav(wav_bytes, reference_text)
    group = speaker_group if speaker_group in ("child", "adult") else ("adult" if st.ws == "demo" else "child")
    origin = "demo" if st.ws == "demo" else "live"
    stamp = int(time.time() * 1000)

    if is_reread == "1" and base_session_id:
        res = compare_reread(
            st,
            RereadCompareRequest(
                session_id=base_session_id,
                student_id=student_id,
                reread_events=result["events"],
                reread_wcpm=result["wcpm"],
            ),
        )
        rid = f"{base_session_id}_rr{stamp}"
        res["reread_session_id"] = rid
        res["audio_url"] = f"/api/sessions/{rid}/audio"
        st.put_session(rid, student_id, res, kind="reread", speaker_group=group, data_origin=origin,
                       audio_path=st.save_audio(rid, wav_bytes))
        return res

    session_id = f"{student_id}_{stamp}"  # server-generated: a new reading never overwrites another
    return _evaluate_pipeline(
        st,
        student_id=student_id,
        session_id=session_id,
        events=result["events"],
        wcpm=result["wcpm"],
        reference_text=reference_text,
        next_passage=next_passage,
        audio_url=f"/api/sessions/{session_id}/audio",
        update_bkt=False,
        meta={"kind": "reading", "speaker_group": group, "data_origin": origin, "audio_path": st.save_audio(session_id, wav_bytes)},
    )


@app.get("/api/disclosure")
def get_disclosure() -> dict:
    return {
        "models_and_libraries": [
            {"name": "ctc-forced-aligner (MMS-300M)", "role": "المحاذاة القسرية الزمنية بالكلمات"},
            {"name": "Silero VAD", "role": "قص الصمت وكشف الكلام داخل الفجوات"},
            {"name": "MostafaMaroof/wav2vec2-arabic-phoneme-asr", "role": "تفريغ الفونيمات للمقاطع المشتبه بها"},
            {"name": "arabic-diacritizer", "role": "تشكيل الكلمات المتعثَّر فيها لدعم القارئ"},
            {"name": "CAMeL Tools / ARETA", "role": "التحليل اللغوي والإملائي المرجعي"},
            {"name": "BKT (Corbett & Anderson 1994)", "role": "تتبع إتقان المهارات بناءً على الأخطاء المؤكدة"},
            {"name": "ffmpeg", "role": "تحويل وتوحيد الصوت إلى 16kHz أحادي"},
        ]
    }


if STATIC_DIR.exists():
    app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")
