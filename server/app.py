"""FastAPI server — reading analysis, teacher confirmation, personalized practice, and rereading transfer."""

from __future__ import annotations

import base64
import hmac
import json
import os
import statistics
import subprocess
import tempfile
import threading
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
FIXTURES_DIR = TESTS_DIR / "fixtures" if (TESTS_DIR / "fixtures" / "demo_cases.json").exists() else TESTS_DIR
STATIC_DIR = ROOT / "static"

import sys

if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from core import auth
from core import letters
from core.adapter import TextAdapter, compute_adaptive_tokens, strip_diacritics
from core.curriculum import comprehension_for_body
from core.practice import build_practice_items, clean_target_word, generate_letter_drills, select_transfer_words
from core import evaluation
from core import summary as summary_mod
from core.skills import ERROR_CODES, SKILL_CURRICULUM, classify_event, code_for_error_type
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
    allow_origin_regex=r"https://([a-z0-9-]+\.)?(nabrah|dyslexia-ar)\.pages\.dev",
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


def _not_demo(claims: dict) -> None:
    """The public demo session carries the admin role (judges see every screen) but never touches real accounts or deletes demo data."""
    if claims.get("ws") == "demo":
        raise HTTPException(status_code=403, detail="غير متاح في التجريبي")


def _span(ev: dict) -> tuple:
    """Word span = union of MMS and phoneme-model boundaries (MMS onsets run ~0.1-0.2 s late)."""
    s0, s1 = ev.get("start", 0.0), ev.get("end", 0.0)
    p0, p1 = ev.get("ph_start"), ev.get("ph_end")
    return (min(s0, p0) if p0 is not None else s0, max(s1, p1) if p1 is not None else s1)


def _play_window(events: List[dict], idx: int, pad_start: float = 0.04, pad_end: float = 0.12) -> tuple:
    """Strictly non-overlapping clip bounds for one word: respects VAD-snapped aligner bounds when present,
    otherwise clamps padding at adjacent word midpoints so playback never bleeds into neighbours."""
    ev = events[idx]
    ps_pre, pe_pre = ev.get("play_start"), ev.get("play_end")
    if isinstance(ps_pre, (int, float)) and isinstance(pe_pre, (int, float)) and pe_pre > ps_pre:
        return round(float(ps_pre), 3), round(float(pe_pre), 3)

    a, b = _span(ev)
    left_mid = 0.0
    if idx > 0:
        prev_end = _span(events[idx - 1])[1]
        left_mid = 0.5 * (prev_end + a) if a >= prev_end else prev_end
    right_mid = float("inf")
    if idx + 1 < len(events):
        next_start = _span(events[idx + 1])[0]
        right_mid = 0.5 * (b + next_start) if next_start >= b else b

    start = max(0.0, left_mid, a - pad_start)
    end = min(right_mid, b + pad_end)
    if end <= start:
        end = min(right_mid, max(b, start + 0.05))
    return round(start, 3), round(max(end, start), 3)


def _teacher_or_service(request: Request) -> dict:
    """`/analyze` accepts a teacher token, or the server-to-server key when a local server forwards audio to a remote aligner."""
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

with (FIXTURES_DIR / "demo_cases.json").open("r", encoding="utf-8") as fh:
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
    """Build practice items from confirmed (or candidate) errors for the child drill engine."""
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
    transfer_words = (
        select_transfer_words(diagnostics, reference_text, primary_skill=primary_skill, count=3)
        if diagnostics
        else []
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
        "transfer_words": transfer_words,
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
        play_start, play_end = _play_window(events, idx)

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
                "code": err.get("code") or code_for_error_type(err["error_type"]),
                "skill_id": sid,
                "skill_title": inter.title_ar,
                "strategy_ar": inter.strategy_ar,
                "observed_approx": err.get("observed_approx", ""),
                "confused_pairs": [list(p) for p in err.get("confused_pairs", [])],
                "focus_letters": err.get("focus_letters", []),
                "dialect_alert": bool(err.get("dialect_alert", False)),
                "dialect_note_ar": err.get("dialect_note_ar", ""),
                "expected_approx": err.get("expected_approx", ""),
                "confidence_band": err.get("confidence_band", ""),
                "phoneme_kind": err.get("phoneme_kind", ""),
                "phoneme_ops": err.get("phoneme_ops", []),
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
        "stage": "analyzed",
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
            created_at=meta.get("created_at"),
        )
        st.put_practice(session_id, None)  # a fresh analysis never inherits an older practice
    return result


class EvaluateCaseRequest(BaseModel):
    student_id: str = "c1"
    session_id: str = "s1"


class ConfirmDecision(BaseModel):
    diag_index: int
    confirmed: Optional[bool] = None  # None: no new verdict (e.g. only the code was changed)
    code: Optional[str] = None  # teacher's correction of the error code (one of core.skills.ERROR_CODES)


class ConfirmRequest(BaseModel):
    session_id: str
    student_id: str = "c1"
    decisions: List[ConfirmDecision]
    missed: List[int] = []  # word indexes the teacher says were wrong but the system did not flag
    review_complete: bool = False  # the teacher listened to every word (enables recall / false-alarm numbers)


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


class TransferWordResult(BaseModel):
    word_id: str = ""
    target: str
    display: str = ""
    correct: bool
    skill_id: Optional[str] = None


class TransferSubmitRequest(BaseModel):
    student_id: str = "c1"
    session_id: str
    results: List[TransferWordResult]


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
    text_id: Optional[int] = None


class ClassroomCreateRequest(BaseModel):
    name: str
    grade: str = "الثاني"


class StudentRegisterRequest(BaseModel):
    age: Optional[int] = None
    grade: str = ""
    name: str = ""
    classroom_id: Optional[int] = None
    consent: bool = False
    scopes: List[str] = ["record", "store"]
    intake: Optional[dict] = None


class StudentIntakeRequest(BaseModel):
    home_dialect: str = ""
    vision_hearing: str = "unknown"
    schooling: str = "regular"
    family_history: bool = False
    speech_delay: bool = False
    teacher_flags: List[str] = []
    notes: str = ""


class ResetWorkspaceRequest(BaseModel):
    confirm: str = ""


class StudentNameRequest(BaseModel):
    name: str = ""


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
    _ensure_demo_seed(get_store("demo"))
    return auth.demo_session()


@app.get("/api/users")
def list_users(claims: dict = Depends(need("admin"))) -> dict:
    _not_demo(claims)
    return {"admins": sorted(auth.admin_emails()), "teachers": get_store("real").users()}


@app.post("/api/users")
def add_user(body: UserRequest, claims: dict = Depends(need("admin"))) -> dict:
    _not_demo(claims)
    email = body.email.strip().lower()
    if "@" not in email:
        raise HTTPException(status_code=400, detail="إيميل غير صحيح")
    get_store("real").add_user(email, claims.get("email") or "admin")
    return {"teachers": get_store("real").users()}


@app.delete("/api/users")
def remove_user(email: str, claims: dict = Depends(need("admin"))) -> dict:
    _not_demo(claims)
    get_store("real").remove_user(email)
    return {"teachers": get_store("real").users()}


@app.get("/api/me")
def me(claims: dict = Depends(_claims)) -> dict:
    return {k: claims.get(k) for k in ("role", "ws", "student", "text_id", "exp")}


@app.post("/api/child-token")
def child_token(body: ChildTokenRequest, claims: dict = Depends(need("teacher"))) -> dict:
    """Teacher starts a child session: a short-lived token scoped to one consented student."""
    student = _require_student(_store(claims), body.student_id)
    if not student["consent"]:
        raise HTTPException(status_code=403, detail="لا توجد موافقة ولي الأمر")
    return auth.issue("child", ws=claims.get("ws", "real"), student=body.student_id, text_id=body.text_id)


@app.get("/")
def serve_index():
    index_path = STATIC_DIR / "index.html"
    if index_path.exists():
        return FileResponse(index_path)
    return {"status": "ok", "service": "dyslexia-api"}


@app.get("/healthz")
def healthz() -> dict:
    """Liveness only (no auth, no model access): used to wake a sleeping Space."""
    return {"ok": True}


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
    path = FIXTURES_DIR / case["audio_file"]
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
    decision_map = {d.diag_index: d.confirmed for d in body.decisions if d.confirmed is not None}
    code_map = {d.diag_index: d.code for d in body.decisions if d.code}
    if any(c not in ERROR_CODES for c in code_map.values()):
        raise HTTPException(status_code=400, detail="رمز غير صحيح")

    confirmed_diags: List[dict] = []
    rejected_count = 0
    pending_count = 0
    touched_skills: set[str] = set()
    focus_letters: set[str] = set()
    trouble_words: List[str] = []

    st.seen(body.student_id).add(f"confirm_{body.session_id}")

    new_labels: List[dict] = []
    events = session["events"]
    have = {d.get("event_index") for d in session["diagnostics"]}
    for ev_idx in dict.fromkeys(body.missed):
        if 0 <= ev_idx < len(events) and ev_idx not in have:
            ev = events[ev_idx]
            inter = SKILL_CURRICULUM["fluency_hesitation"]
            session["diagnostics"].append({
                "diag_index": len(session["diagnostics"]), "event_index": ev_idx, "word": ev["word"],
                "clean_word": clean_target_word(ev["word"]), "error_type": "decoding_substitution",
                "skill_id": "fluency_hesitation", "skill_title": inter.title_ar, "strategy_ar": inter.strategy_ar,
                "observed_approx": "", "confused_pairs": [], "focus_letters": [], "dialect_alert": False,
                "code": "unclear", "dialect_note_ar": "", "play_start": _play_window(events, ev_idx)[0], "play_end": _play_window(events, ev_idx)[1],
                "confirmed": True, "kind": "missed",
            })
            have.add(ev_idx)
    session["missed"] = [d["event_index"] for d in session["diagnostics"] if d.get("kind") == "missed"]
    if body.review_complete:
        session["review_complete"] = True
    for diag in session["diagnostics"]:
        idx = diag["diag_index"]
        if idx in code_map:
            diag["code"] = code_map[idx]
            diag["code_by"] = "teacher"
        # No NEW decision keeps the earlier one; never decided means "pending" (no label, no BKT, no practice).
        is_confirmed = decision_map.get(idx, diag.get("confirmed"))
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
                "skill_id": diag.get("skill_id"),
                "error_type": diag.get("error_type"),
                "kind": diag.get("kind", "suggestion"),
                "code": diag.get("code") or code_for_error_type(diag.get("error_type", "")),
            })

        if is_confirmed:
            confirmed_diags.append(diag)
            sid = diag["skill_id"]
            touched_skills.add(sid)
            focus_letters.update(diag.get("focus_letters", []))
            if diag.get("clean_word"):
                trouble_words.append(diag["clean_word"])
            if not diag.get("bkt_applied"):  # each confirmed error updates BKT once, even across partial confirms
                tracker.update(sid, correct=False, session_id=body.session_id)
                diag["bkt_applied"] = True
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
    practice_payload["status"] = "draft"  # the child sees nothing until the teacher assigns it
    st.put_practice(body.session_id, practice_payload)
    # Only transition from analyzed -> reviewed once zero suggestions remain pending.
    if pending_count == 0:
        session["stage"] = "reviewed"
    else:
        session["stage"] = session.get("stage") or "analyzed"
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
    if claims["role"] == "child" and payload.get("status") not in ("ready",):
        return {**payload, "items": [], "status": "awaiting_teacher"}
    return payload


def _practice_for(st: Store, session_id: str, student_id: str) -> dict:
    """Practice payload for the child drill: teacher-confirmed items only.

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
    done = st.get_session(body.session_id)
    if done is not None and done.get("student_id") == body.student_id:
        if done.get("stage") == "assigned":
            done["stage"] = "practiced"
            _resave(st, body.session_id, done)
        elif done.get("probe") == "letters" and done.get("drill_stage") == "assigned":
            done["drill_stage"] = "done"
            _resave(st, body.session_id, done)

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


@app.post("/api/transfer/submit")
def submit_transfer(body: TransferSubmitRequest, claims: dict = Depends(need("teacher", "child"))) -> dict:
    """Persist unseen 3-word skill-transfer results and update BKT idempotently."""
    _own_student(claims, body.student_id)
    st = _store(claims)
    _require_student(st, body.student_id)
    session = st.get_session(body.session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="الجلسة غير موجودة")
    if session.get("student_id") != body.student_id:
        raise HTTPException(status_code=400, detail="الجلسة لطالب آخر")
    if not body.results:
        raise HTTPException(status_code=400, detail="لا توجد نتائج كلمات جديدة")

    tracker = st.tracker(body.student_id)
    default_skill = session.get("primary_skill") or "visual_dots"
    items_out = []
    correct_count = 0
    already_applied = bool(session.get("transfer_bkt_applied"))
    for idx, r in enumerate(body.results):
        sk = r.skill_id if (r.skill_id and r.skill_id in SKILL_CURRICULUM) else default_skill
        if r.correct:
            correct_count += 1
        if not already_applied:
            tracker.update(sk, correct=r.correct, session_id=f"{body.session_id}_transfer")
        items_out.append({
            "word_id": r.word_id or f"tw{idx + 1}",
            "target": r.target,
            "display": r.display or r.target,
            "correct": bool(r.correct),
            "skill_id": sk,
        })

    total = len(items_out)
    score_pct = round(100 * correct_count / total) if total else 0
    transfer_record = {
        "items": items_out,
        "correct_count": correct_count,
        "total": total,
        "score_pct": score_pct,
        "ts": int(time.time()),
    }
    session["transfer"] = transfer_record
    session["transfer_bkt_applied"] = True
    st.save_tracker(body.student_id)
    _resave(st, body.session_id, session)
    st.append_history({
        "kind": "transfer",
        "session_id": body.session_id,
        "student_id": body.student_id,
        "correct_count": correct_count,
        "total": total,
        "score_pct": score_pct,
    })
    return {
        "session_id": body.session_id,
        "student_id": body.student_id,
        **transfer_record,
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
    session["stage"] = "done"
    _resave(st, body.session_id, session)
    wcpm_before = summary_mod.session_wcpm(session)
    wcpm_after = round(float(reread_wcpm), 1)
    st.append_history({
        "kind": "reread",
        "session_id": body.session_id,
        "student_id": body.student_id,
        "wcpm_before": wcpm_before,
        "wcpm_after": wcpm_after,
        "improved_count": improved_count,
        "unmeasured_count": unmeasured_count,
        "total_confirmed": len(comparisons),
    })
    return {
        "session_id": body.session_id,
        "student_id": body.student_id,
        "reference_text": session["reference_text"],
        "wcpm_before": wcpm_before,
        "wcpm_after": wcpm_after,
        "wcpm_delta": round(wcpm_after - (wcpm_before or 0.0), 1),
        "improved_count": improved_count,
        "unmeasured_count": unmeasured_count,
        "total_confirmed": len(comparisons),
        "comparisons": comparisons,
        "reread_events": reread_events,
        "skills": _tracker_snapshot(tracker),
    }


# ---------------------------------------------------------------- teacher inbox («القرارات»)
def _decision_items(st: Store) -> tuple:
    """What waits for the teacher, derived from the stored sessions (nothing is duplicated): oldest first.

    review: a reading in stage `analyzed` | letters: a recorded grid with flagged letters still undecided |
    result: a re-reading comparison the teacher has not opened yet (`seen` is set by POST /api/sessions/{id}/seen).
    Also counts the children whose assigned task is not done yet.
    """
    items: List[dict] = []
    waiting = 0
    for stu in st.students():
        code = stu["code"]
        every = st.list_sessions(code)
        mine = [x for x in every if x["kind"] not in ("reread", letters.PROBE_KIND)]
        probes = [x for x in every if x["kind"] == letters.PROBE_KIND]
        for x in mine:
            res = x["result"]
            if res.get("stage", "analyzed") == "analyzed":
                pending = sum(1 for d in (res.get("diagnostics") or []) if d.get("confirmed") is None)
                items.append({"type": "review", "student_id": code, "name": stu["name"], "session_id": x["id"], "count": pending, "ts": x["created_at"],
                              "target": f"#/review/{x['id']}", "data_origin": x["data_origin"]})
        for x in probes:
            res = _up(st, x["id"], x["result"])
            pending = (res.get("summary") or {}).get("pending", 0)
            if res.get("stage") == "recorded" and pending > 0:
                items.append({"type": "letters", "student_id": code, "name": stu["name"], "session_id": x["id"], "count": pending, "ts": x["created_at"],
                              "target": f"#/letters/{x['id']}", "data_origin": x["data_origin"]})
        fresh: Dict[str, dict] = {}
        for x in sorted((y for y in every if y["kind"] == "reread"), key=lambda y: y["created_at"]):
            res = x["result"]
            base = res.get("session_id")
            if base and not res.get("seen") and base not in fresh:
                fresh[base] = {"type": "result", "student_id": code, "name": stu["name"], "session_id": base, "count": res.get("improved_count", 0),
                               "total": res.get("total_confirmed", 0), "ts": x["created_at"], "target": f"#/report/{base}",
                               "data_origin": x["data_origin"]}
        items += list(fresh.values())
        if (probes and probes[0]["result"].get("stage") == "assigned") or (mine and mine[0]["result"].get("stage") in ("assigned", "practiced")):
            waiting += 1
    items.sort(key=lambda i: i["ts"])
    return items, waiting


@app.get("/api/decisions")
def list_decisions(claims: dict = Depends(need("teacher"))) -> dict:
    st = _store(claims)
    _ensure_demo_seed(st)
    items, waiting = _decision_items(st)
    return {"items": items, "waiting_child": waiting}


@app.post("/api/sessions/{session_id}/seen")
def mark_seen(session_id: str, claims: dict = Depends(need("teacher"))) -> dict:
    """The teacher opened the report: its re-reading results leave the inbox."""
    st = _store(claims)
    res = st.get_session(session_id)
    if res is None:
        raise HTTPException(status_code=404, detail="الجلسة غير موجودة")
    n = 0
    for r in st.list_sessions(res["student_id"]):
        if r["kind"] == "reread" and r["id"].startswith(f"{session_id}_rr") and not r["result"].get("seen"):
            r["result"]["seen"] = True
            st.put_session(r["id"], res["student_id"], r["result"], kind=r["kind"], speaker_group=r["speaker_group"],
                           data_origin=r["data_origin"])
            n += 1
    return {"seen": n}


REREAD_DECISIONS = ("continue", "change", "refer")


class RereadDecisionRequest(BaseModel):
    decision: str


@app.post("/api/sessions/{session_id}/reread-decision")
def reread_decision(session_id: str, body: RereadDecisionRequest, claims: dict = Depends(need("teacher"))) -> dict:
    """The teacher's call after seeing the re-reading: continue the plan / change it / refer to a specialist. Stored on the reading."""
    if body.decision not in REREAD_DECISIONS:
        raise HTTPException(status_code=400, detail="قرار غير صحيح")
    st = _store(claims)
    res = st.get_session(session_id)
    if res is None or res.get("student_id") is None:
        raise HTTPException(status_code=404, detail="الجلسة غير موجودة")
    res["reread_decision"] = {"decision": body.decision, "ts": int(time.time())}
    _resave(st, session_id, res)
    st.append_history({"kind": "reread_decision", "session_id": session_id, "student_id": res["student_id"], "decision": body.decision})
    return {"session_id": session_id, "reread_decision": res["reread_decision"]}


_SEED_LOCK = threading.Lock()


def _ensure_demo_seed(st: Store) -> None:
    """Once per demo workspace: one child in each stage of the loop so the inbox is never empty for the committee.

    c1 waits for a review, c2 has the letters result (seeded by the store), c3 has a task assigned, c4 has a finished
    re-reading. All adult / demo-labelled; ids avoid the `demo*`/`test*` prefixes used for fabricated game demos.
    """
    if st.ws != "demo":
        return
    if st.get_meta("inbox_seed"):
        _seed_demo_history(st)
        return
    with _SEED_LOCK:
        if st.get_meta("inbox_seed"):
            return
        try:
            claims = {"role": "teacher", "ws": "demo"}
            cases = {c["id"]: c for c in DEMO_DATA["cases"]}

            def analyse(code: str, case_id: str, wcpm: Optional[float] = None) -> str:
                sid, case = f"{code}_inbox", cases[case_id]
                if st.get_session(sid) is None and st.get_student(code):
                    _evaluate_pipeline(st, student_id=code, session_id=sid, events=case["events"],
                                       wcpm=wcpm if wcpm is not None else case["wcpm"],
                                       reference_text=case["reference_text"], next_passage=case["next_passage"],
                                       audio_url=f"/api/cases/{case_id}/audio", update_bkt=False,
                                       meta={"kind": "sample", "speaker_group": "adult", "data_origin": "demo"})
                    return sid
                return ""

            def confirm_diags(code: str, sid: str, confirm_count: Optional[int] = None) -> None:
                n = len(st.get_session(sid)["diagnostics"])
                limit = n if confirm_count is None else confirm_count
                confirm_diagnostics(ConfirmRequest(
                    session_id=sid, student_id=code,
                    decisions=[ConfirmDecision(diag_index=i, confirmed=(i < limit)) for i in range(n)],
                ), claims)

            analyse("c1", "reading_01_errors", wcpm=54.0)
            # c3 (ليان): rich multi-mechanic showcase session from our leveled curriculum
            # (Sun-Lam الشمس, Tanween قلما, LPD transposition يعلمون, Shadda سلم, Dot-builder كتاب)
            # so live demo judges experience every peer-reviewed Arabic board immediately!
            c3_sid = "c3_inbox"
            if st.get_session(c3_sid) is None and st.get_student("c3"):
                c3_ref = "أشرقت الشمس في الصباح وحمل سالم قلما أزرق ثم سلم على أصدقائه وهم يعلمون الدرس من كتاب"
                c3_words = c3_ref.split()
                c3_err_map = {
                    "الشمس": ("mismatch_or_disfluent", "a $ m s"),
                    "قلما": ("mismatch_or_disfluent", "q a l a m a n"),
                    "سلم": ("mismatch_or_disfluent", "s a l a m a"),
                    "يعلمون": ("mismatch_or_disfluent", "y E m l uu n"),
                    "كتاب": ("mismatch_or_disfluent", "k a b aa b a"),
                }
                c3_events = []
                for idx_w, w_tok in enumerate(c3_words):
                    st_w, ph_w = c3_err_map.get(w_tok, ("ok", ""))
                    c3_events.append({
                        "index": idx_w,
                        "word": w_tok,
                        "start": round(0.5 + idx_w * 0.55, 2),
                        "end": round(0.95 + idx_w * 0.55, 2),
                        "duration": 0.45,
                        "rel_duration": 1.0,
                        "score": -1.15 if st_w != "ok" else -0.05,
                        "pre_gap": 0.1,
                        "pre_gap_has_speech": False,
                        "post_gap": 0.1,
                        "post_gap_has_speech": False,
                        "status": st_w,
                        "flags": ["low_alignment_score"] if st_w != "ok" else [],
                        "phonemes": ph_w,
                        "gap_phonemes": "",
                    })
                _evaluate_pipeline(
                    st,
                    student_id="c3",
                    session_id=c3_sid,
                    events=c3_events,
                    wcpm=61.5,
                    reference_text=c3_ref,
                    next_passage=DEMO_DATA["passages"][2]["text"],
                    audio_url="",
                    update_bkt=False,
                    meta={"kind": "sample", "speaker_group": "adult", "data_origin": "demo"},
                )
                # Ensure exact skill tagging on the Shadda showcase word (سلم)
                c3_s = st.get_session(c3_sid)
                if c3_s:
                    for dg in c3_s.get("diagnostics") or []:
                        if dg.get("clean_word") == "سلم":
                            dg["skill_id"] = "vowel_diacritics"
                            dg["error_type"] = "vowel_length_or_diacritic"
                            dg["focus_letters"] = ["ل"]
                    _resave(st, c3_sid, c3_s)
                confirm_diags("c3", c3_sid)
                assign_practice(c3_sid, AssignRequest(item_ids=None), claims)
            # c4 (عمر): normal-tier student (82% accuracy >= 80%, 1/2 confirmed words improved on reread).
            sid = analyse("c4", "reading_03_hesitation_repeat", wcpm=72.4)
            if sid:
                confirm_diags("c4", sid, confirm_count=2)
                assign_practice(sid, AssignRequest(item_ids=None), claims)
                words = [d["clean_word"] for d in st.get_session(sid)["diagnostics"] if d.get("confirmed") and d.get("clean_word")]
                events = [{"word": w, "status": "ok" if i == 0 else "mismatch_or_disfluent"} for i, w in enumerate(dict.fromkeys(words))]
                res = compare_reread(st, RereadCompareRequest(session_id=sid, student_id="c4", reread_events=events, reread_wcpm=78.5))
                rid = f"{sid}_rr{int(time.time() * 1000)}"
                res["reread_session_id"] = rid
                st.put_session(rid, "c4", res, kind="reread", speaker_group="adult", data_origin="demo")
                # Seed realistic 3-word unseen transfer check on c4_inbox (2/3 read correctly)
                c4_sess = st.get_session(sid)
                if c4_sess:
                    tws = select_transfer_words(
                        [d for d in c4_sess.get("diagnostics") or [] if d.get("confirmed")],
                        c4_sess.get("reference_text", ""),
                        primary_skill=c4_sess.get("primary_skill", "phonetic_emphatics"),
                        count=3,
                    )
                    c4_sess["transfer"] = {
                        "items": [{**w, "correct": idx < 2} for idx, w in enumerate(tws)],
                        "correct_count": min(2, len(tws)),
                        "total": len(tws),
                        "score_pct": round(100 * min(2, len(tws)) / max(len(tws), 1)),
                        "ts": int(time.time()),
                    }
                    c4_sess["transfer_bkt_applied"] = True
                    _resave(st, sid, c4_sess)
        except Exception as exc:  # the demo still works without the seed
            print(f"[demo seed] {exc}")
        st.set_meta("inbox_seed", 1)
    _seed_demo_history(st)


def _seed_demo_history(st: Store) -> None:
    """Once per demo workspace: older sessions over the last weeks so every profile chart and the progress section have data.

    Everything is synthetic, adult / demo-labelled, and built from the three sample readings (no analysis, no recordings of children).
    """
    if st.ws != "demo" or st.get_meta("history_seed"):
        return
    with _SEED_LOCK:
        if st.get_meta("history_seed"):
            return
        try:
            import copy

            for code, grade in (("c1", "الثالث"), ("c2", "الثالث"), ("c3", "الرابع"), ("c4", "الثاني")):  # demo grade labels only
                st.db.execute("UPDATE students SET grade=? WHERE code=? AND (grade IS NULL OR grade='')", (grade, code))
            st._commit()
            now, day = int(time.time()), 86400
            cases = {c["id"]: c for c in DEMO_DATA["cases"]}
            tpl: Dict[str, dict] = {}

            def template(case_id: str) -> dict:
                if case_id not in tpl:
                    c = cases[case_id]
                    tpl[case_id] = _evaluate_pipeline(st, student_id="c1", session_id="tpl", events=c["events"], wcpm=c["wcpm"],
                                                      reference_text=c["reference_text"], next_passage=c["next_passage"], persist=False)
                return tpl[case_id]

            def reading(code: str, sid: str, days: float, case_id: str, confirmed: int, wcpm: float, decision: Optional[str] = None,
                        reread: Optional[tuple] = None, draft: bool = False) -> None:
                res = copy.deepcopy(template(case_id))
                res.update(student_id=code, session_id=sid, audio_url="", wcpm=round(wcpm, 1), review_complete=True,
                           stage="done" if reread else "reviewed")
                tr = st.tracker(code)
                for i, d in enumerate(res["diagnostics"]):
                    d["confirmed"] = i < confirmed
                    d["bkt_applied"] = True
                    if d["confirmed"]:
                        tr.update(d["skill_id"], correct=False, session_id=sid)
                st.save_tracker(code)
                if decision:
                    res["reread_decision"] = {"decision": decision, "ts": now - int((days - 1) * day)}
                ts = now - int(days * day)
                payload = None
                confirmed_list = [d for d in res["diagnostics"] if d["confirmed"]]
                if draft:  # the profile's «إسناد تدريب» opens a real draft
                    payload = _build_practice_payload(sid, code, res["primary_skill"], confirmed_list, res["reference_text"])
                    payload["status"] = "draft"
                    res["drill"] = payload
                st.put_session(sid, code, res, kind="sample", speaker_group="adult", data_origin="demo", created_at=ts)
                if payload:
                    st.put_practice(sid, payload)
                if reread:
                    improved, total = reread
                    comps = []
                    for i, d in enumerate(confirmed_list[:total]):
                        is_ok = i < improved
                        comps.append({
                            "word": d["clean_word"],
                            "skill_id": d["skill_id"],
                            "skill_title": d["skill_title"],
                            "before_error_type": d["error_type"],
                            "after_status": "ok" if is_ok else "mismatch_or_disfluent",
                            "improved": is_ok,
                        })
                    wcpm_after = round(wcpm + (4.5 if improved > 0 else 1.8), 1)
                    rr = {"session_id": sid, "student_id": code, "wcpm_before": round(wcpm, 1), "wcpm_after": wcpm_after,
                          "wcpm_delta": round(wcpm_after - wcpm, 1), "improved_count": improved, "unmeasured_count": 0,
                          "total_confirmed": len(comps), "comparisons": comps, "seen": True, "reread_session_id": f"{sid}_rr1"}
                    st.put_session(f"{sid}_rr1", code, rr, kind="reread", speaker_group="adult", data_origin="demo", created_at=ts + 3600)
                    tws = select_transfer_words(confirmed_list, res["reference_text"], primary_skill=res["primary_skill"], count=3)
                    t_ok = min(len(tws), 2 if improved > 0 else 1)
                    res["transfer"] = {
                        "items": [{**w, "correct": idx < t_ok} for idx, w in enumerate(tws)],
                        "correct_count": t_ok,
                        "total": len(tws),
                        "score_pct": round(100 * t_ok / max(len(tws), 1)),
                        "ts": ts + 3600,
                    }
                    res["transfer_bkt_applied"] = True
                    st.put_session(sid, code, res, kind="sample", speaker_group="adult", data_origin="demo", created_at=ts)

            def probe(code: str, sid: str, days: float, wrong: List[str]) -> None:
                st.put_session(sid, code, letters.demo_history_result(code, sid, wrong), kind=letters.PROBE_KIND, speaker_group="adult",
                               data_origin="demo", created_at=now - int(days * day))

            reading("c1", "c1_h1", 24, "reading_01_errors", 3, 46.5)
            reading("c1", "c1_h2", 12, "reading_01_errors", 2, 51.2, decision="continue", reread=(1, 2), draft=True)
            probe("c1", "c1_hl1", 21, ["ب", "ث", "ص", "ض", "ج", "خ", "ق"])
            probe("c1", "c1_hl2", 9, ["ث", "ص", "ض", "خ", "ق"])
            reading("c2", "c2_h1", 18, "reading_03_hesitation_repeat", 2, 58.0)
            reading("c2", "c2_h2", 6, "reading_01_errors", 2, 64.5, decision="change", reread=(1, 2), draft=True)
            probe("c2", "c2_hl1", 20, ["ب", "ت", "ث", "ص", "ض", "ج", "خ", "ق"])
            probe("c2", "c2_hl2", 8, ["ب", "ث", "ص", "ض", "ق", "ع"])
            reading("c3", "c3_h1", 15, "reading_03_hesitation_repeat", 2, 53.0, decision="change", reread=(0, 2))
            probe("c3", "c3_hl1", 14, ["ب", "ث", "ص", "ض", "ج", "ق"])
            probe("c3", "c3_hl2", 5, ["ث", "ص", "ض", "ق"])
            reading("c4", "c4_h1", 20, "reading_01_errors", 2, 63.0)
            reading("c4", "c4_h2", 10, "reading_03_hesitation_repeat", 1, 68.4, decision="continue", reread=(1, 1))
            probe("c4", "c4_hl1", 16, ["ث", "ص", "ض", "خ", "ق"])
            probe("c4", "c4_hl2", 4, ["ص", "ض", "ق"])
            # no seeded self-tests: an accuracy number must come from a real recording, never from demo data
        except Exception as exc:  # the demo still works without the history
            print(f"[demo history] {exc}")
        st.set_meta("history_seed", 1)


def _summary_for(st: Store, student: dict) -> dict:
    """The profile numbers of one student, derived from the stored sessions (letters seen through the coverage rules)."""
    sessions = [{**x, "result": _up(st, x["id"], x["result"])} if x["kind"] == letters.PROBE_KIND else x
                for x in st.list_sessions(student["code"])]
    return summary_mod.build(student, sessions, _tracker_snapshot(st.tracker(student["code"])), time.time(), intake=st.get_intake(student["code"]))


@app.get("/api/students")
def list_students(claims: dict = Depends(need("teacher"))) -> dict:
    st = _store(claims)
    rows = st.students()
    for r in rows:
        every = st.list_sessions(r["code"])
        mine = [x for x in every if x["kind"] not in ("reread", letters.PROBE_KIND, letters.SELFTEST_KIND)]
        probes = [x for x in every if x["kind"] == letters.PROBE_KIND]
        r["latest"] = None
        r["letters"] = None
        if mine:
            sm = _summarize(mine[0])
            r["latest"] = {"id": sm["id"], "stage": sm["stage"], "pending": sm["pending"], "created_at": sm["created_at"]}
        if probes:
            pr = _up(st, probes[0]["id"], probes[0]["result"])
            r["letters"] = {"id": probes[0]["id"], "stage": pr.get("stage", "assigned"), "incomplete": bool(pr.get("incomplete")),
                            "pending": (pr.get("summary") or {}).get("pending", 0), "created_at": probes[0]["created_at"]}
        r.update(summary_mod.compact(_summary_for(st, r)))
    return {"students": rows}


@app.get("/api/students/{code}/summary")
def student_summary(code: str, claims: dict = Depends(need("teacher"))) -> dict:
    """Level, error patterns, plan, progress and sessions of one student: computed on read from the stored sessions."""
    st = _store(claims)
    return _summary_for(st, _require_student(st, code))


@app.get("/api/classrooms")
def list_classrooms(claims: dict = Depends(need("teacher"))) -> dict:
    st = _store(claims)
    return {"classrooms": st.classrooms()}


@app.post("/api/classrooms")
def create_classroom(body: ClassroomCreateRequest, claims: dict = Depends(need("teacher"))) -> dict:
    st = _store(claims)
    try:
        cr = st.create_classroom(name=body.name, grade=body.grade)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {"classroom": cr, "classrooms": st.classrooms()}


@app.delete("/api/classrooms/{cid}")
def delete_classroom(cid: int, claims: dict = Depends(need("teacher"))) -> dict:
    st = _store(claims)
    if st.get_classroom(cid) is None:
        raise HTTPException(status_code=404, detail="الصف غير موجود")
    st.delete_classroom(cid)
    return {"classrooms": st.classrooms()}


@app.post("/api/students")
def create_student(body: StudentRegisterRequest, claims: dict = Depends(need("teacher"))) -> dict:
    st = _store(claims)
    try:
        row = st.register_student(age=body.age, grade=body.grade, consent=body.consent, scopes=body.scopes, by=claims["role"], name=body.name, classroom_id=body.classroom_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if body.intake is not None:
        st.set_intake(row["code"], body.intake)
    return {"student": row, "students": st.students()}


@app.post("/api/students/{code}/intake")
def save_student_intake(code: str, body: StudentIntakeRequest, claims: dict = Depends(need("teacher"))) -> dict:
    """Save or update first-time baseline screening context for a student."""
    st = _store(claims)
    student = _require_student(st, code)
    st.set_intake(code, body.model_dump())
    summary = _summary_for(st, student)
    return {"intake": summary["intake"], "screening": summary["screening"]}


@app.post("/api/students/{code}/name")
def rename_student(code: str, body: StudentNameRequest, claims: dict = Depends(need("teacher"))) -> dict:
    """Display name of a child (optional, trimmed, 30 chars). Kept out of the anonymised export."""
    st = _store(claims)
    _require_student(st, code)
    return {"student": st.set_name(code, body.name)}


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


@app.post("/api/students/{code}/cancel-pending")
def cancel_pending_tasks(code: str, claims: dict = Depends(need("teacher"))) -> dict:
    """Release any open child assignment (assigned drill/reread or unrecorded letter grid) so a new reading is never blocked."""
    st = _store(claims)
    _require_student(st, code)
    cancelled = 0
    for item in st.list_sessions(code):
        res = item["result"]
        stage = res.get("stage")
        if item["kind"] == letters.PROBE_KIND:
            if stage == "assigned":
                with st.lock:
                    st.db.execute("DELETE FROM sessions WHERE id=?", (item["id"],))
                    st._commit()
                cancelled += 1
            elif res.get("drill_stage") == "assigned":
                res["drill_stage"] = "cancelled"
                st.put_session(item["id"], code, res, kind=item["kind"], speaker_group=item["speaker_group"],
                               data_origin=item["data_origin"])
                cancelled += 1
            elif stage == "recorded" and res.get("incomplete") and int(res.get("attempt") or 1) <= letters.MAX_RETRIES:
                res["attempt"] = letters.MAX_RETRIES + 1
                st.put_session(item["id"], code, res, kind=item["kind"], speaker_group=item["speaker_group"],
                               data_origin=item["data_origin"])
                cancelled += 1
        elif item["kind"] not in ("reread", letters.SELFTEST_KIND) and stage in ("assigned", "practiced"):
            res["stage"] = "reviewed"
            draft = st.get_practice(item["id"])
            if draft is not None:
                draft = {**draft, "status": "draft"}
                st.put_practice(item["id"], draft)
                res["drill"] = draft
            _resave(st, item["id"], res)
            cancelled += 1
    if cancelled:
        st.append_history({"kind": "cancel_pending", "student_id": code, "cancelled": cancelled})
    return {"student_id": code, "cancelled": cancelled}


@app.delete("/api/students/{code}")
def delete_student(code: str, claims: dict = Depends(need("admin"))) -> dict:
    """Erase all data of one child (recordings, sessions, labels, history, consent). Admin only."""
    _not_demo(claims)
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
    _not_demo(claims)
    st = _store(claims)
    _require_student(st, student_id)
    st.reset_tracker(student_id)
    return {"student_id": student_id, "skills": _tracker_snapshot(st.tracker(student_id))}


@app.get("/api/labels")
def get_teacher_labels(claims: dict = Depends(need("admin"))) -> dict:
    rows = _store(claims).labels()
    return {"count": len(rows), "labels": rows}


def _summarize(item: dict) -> dict:
    """One row for the student profile: accuracy only once every suggestion has a teacher decision."""
    res = item["result"]
    events = res.get("events") or []
    diags = res.get("diagnostics") or []
    total = len(events)
    confirmed = sum(1 for d in diags if d.get("confirmed") is True)
    pending = sum(1 for d in diags if d.get("confirmed") is None)
    return {
        "id": item["id"],
        "kind": item["kind"],
        "speaker_group": item["speaker_group"],
        "data_origin": item["data_origin"],
        "created_at": item["created_at"],
        "stage": res.get("stage", "analyzed"),
        "total_words": total,
        "confirmed_errors": confirmed,
        "pending": pending,
        "accuracy": round(100 * (total - confirmed) / total) if total and pending == 0 and res.get("stage") != "analyzed" else None,
        "speed_wpm": summary_mod.session_wcpm(res),
        "reference_text": res.get("reference_text", ""),
    }


@app.get("/api/sessions")
def list_sessions(student_id: str = "", claims: dict = Depends(need("teacher"))) -> dict:
    """Sessions of one student, or of everyone (newest first, up to 100) when no student is given."""
    st = _store(claims)
    codes = [student_id] if student_id else [r["code"] for r in st.students()]
    if student_id:
        _require_student(st, student_id)
    rows = []
    for code in codes:
        rows += [{**_summarize(x), "student_id": code} for x in st.list_sessions(code) if x["kind"] not in ("reread", letters.PROBE_KIND)]
    rows.sort(key=lambda r: r["created_at"], reverse=True)
    return {"sessions": rows[:100]}


@app.get("/api/sessions/{session_id}")
def get_session(session_id: str, claims: dict = Depends(need("teacher"))) -> dict:
    st = _store(claims)
    res = st.get_session(session_id)
    if res is None:
        raise HTTPException(status_code=404, detail="الجلسة غير موجودة")
    meta = st.session_meta(session_id) or {}
    rereads = [r for r in st.list_sessions(res["student_id"]) if r["id"].startswith(f"{session_id}_rr")]
    meta_out = {k: meta.get(k) for k in ("kind", "speaker_group", "data_origin", "created_at")}
    summary = _summarize({"id": session_id, "result": res, **meta_out})
    return {"session": res, "meta": meta_out, "summary": summary, "rereads": [r["result"] for r in rereads]}


class AssignRequest(BaseModel):
    item_ids: Optional[List[str]] = None


@app.post("/api/sessions/{session_id}/assign")
def assign_practice(session_id: str, body: AssignRequest, claims: dict = Depends(need("teacher"))) -> dict:
    """The teacher releases the practice to the child (all items, or only the chosen ones)."""
    st = _store(claims)
    session = st.get_session(session_id)
    draft = st.get_practice(session_id)
    if session is None or draft is None:
        raise HTTPException(status_code=404, detail="لا يوجد تدريب لهذه الجلسة؛ أكّد الأخطاء أولاً")
    items = [it for it in draft["items"] if body.item_ids is None or it["item_id"] in body.item_ids]
    ready = {**draft, "items": items, "status": "ready"}
    st.put_practice(session_id, ready)
    session["stage"] = "assigned" if items else "reviewed"
    session["drill"] = ready
    _resave(st, session_id, session)
    st.append_history({"kind": "assign", "session_id": session_id, "student_id": session["student_id"], "items": len(items)})
    return {"practice": ready}


def _recent_confirmed_errors(st: Store, student_id: str, limit: int = 3) -> List[dict]:
    """Confirmed reading errors from recent sessions, used to keep struggling words fully diacritized."""
    errs: List[dict] = []
    seen_reads = 0
    for item in st.list_sessions(student_id):
        if item["kind"] in ("reread", letters.PROBE_KIND, letters.SELFTEST_KIND):
            continue
        for d in item["result"].get("diagnostics") or []:
            if d.get("confirmed") is True:
                errs.append(d)
        seen_reads += 1
        if seen_reads >= limit:
            break
    return errs


@app.get("/api/child/state")
def child_state(claims: dict = Depends(need("child"))) -> dict:
    """What the child screen shows next: read, practice (assigned by the teacher), letter_drill, or reread."""
    st = _store(claims)
    student = claims.get("student")
    out = _child_state_core(claims)
    stu = st.get_student(student)
    out["name"] = (stu or {}).get("name", "")

    if out.get("mode") in ("read", "reread"):
        raw_text = (out.get("text") or {}).get("body", "") if out["mode"] == "read" else out.get("reference_text", "")
        pre_diac = (out.get("text") or {}).get("tashkeel") if out["mode"] == "read" else None
        if out["mode"] == "read":
            out["comprehension"] = comprehension_for_body(raw_text)
        is_nonword = out["mode"] == "read" and (out.get("text") or {}).get("level") == "مخترعة"
        out["is_nonword"] = is_nonword
        if raw_text:
            if not pre_diac:
                voc, _ = _vocalize(st, raw_text)
                pre_diac = voc
            adapted = compute_adaptive_tokens(
                raw_text,
                tracker_states=st.tracker(student),
                confirmed_errors=_recent_confirmed_errors(st, student),
                pre_diacritized=pre_diac,
                force_full=is_nonword,
            )
            out["reading_tokens"] = adapted["tokens"]
            out["fading_pct"] = adapted["fading_pct"]
    return out


def _child_state_core(claims: dict) -> dict:
    st = _store(claims)
    student = claims.get("student")
    seen_probe = False
    for item in st.list_sessions(student):
        res = item["result"]
        stage = res.get("stage")
        if item["kind"] == letters.PROBE_KIND:
            if stage == "assigned":  # an assigned letter grid comes first; a finished one never blocks other work
                return {"mode": "letters", "session_id": item["id"], "cols": letters.COLS, "items": letters.public_items()}
            if res.get("drill_stage") == "assigned":
                return {
                    "mode": "letter_drill",
                    "session_id": item["id"],
                    "letters": (res.get("letter_drill") or {}).get("letters", []),
                }
            if (stage == "recorded" and res.get("incomplete") and int(res.get("attempt") or 1) <= letters.MAX_RETRIES
                    and not seen_probe and not any((it.get("teacher") or {}).get("error") is not None for it in res.get("items") or [])):
                # the newest grid was not read to the end: the child continues with a retry (nothing about results is sent)
                return {"mode": "letters", "session_id": item["id"], "cols": letters.COLS, "items": letters.public_items(), "retry": True}
            seen_probe = True
            continue
        if item["kind"] == "reread":
            continue
        if stage == "assigned":
            return {"mode": "practice", "session_id": item["id"], "reference_text": res.get("reference_text", "")}
        if stage == "practiced":
            return {"mode": "reread", "session_id": item["id"], "reference_text": res.get("reference_text", "")}
        break  # the newest session decides; an older finished one never blocks a new reading
    text = st.get_text(claims["text_id"]) if claims.get("text_id") else None
    return {"mode": "read", "text": text}


class TextRequest(BaseModel):
    title: str
    body: str
    tashkeel: Optional[str] = None
    level: str = "custom"


class TashkeelRequest(BaseModel):
    text: str


@app.get("/api/texts")
def list_texts(claims: dict = Depends(need("teacher"))) -> dict:
    return {
        "texts": [
            {**t, "comprehension": comprehension_for_body(t.get("body", ""))}
            for t in _store(claims).texts()
        ]
    }


@app.post("/api/texts")
def add_text(body: TextRequest, claims: dict = Depends(need("teacher"))) -> dict:
    if not body.body.strip() or not body.title.strip():
        raise HTTPException(status_code=400, detail="العنوان والنص مطلوبان")
    return {"text": _store(claims).add_text(body.title, body.body, body.tashkeel, body.level)}


@app.delete("/api/texts/{text_id}")
def delete_text(text_id: int, claims: dict = Depends(need("teacher"))) -> dict:
    _store(claims).delete_text(text_id)
    return {"deleted": text_id}


@app.post("/api/texts/tashkeel")
def suggest_tashkeel(body: TashkeelRequest, claims: dict = Depends(need("teacher"))) -> dict:
    """Automatic diacritics per word, for the teacher to review and correct before saving."""
    words = [w for w in body.text.split() if w.strip()]
    out = []
    for w in words[:200]:
        try:
            out.append({"raw": w, "tashkeel": ADAPTER.diacritize_word(w, sentence_context=body.text, strip_final_case=False)})
        except Exception:
            out.append({"raw": w, "tashkeel": w})
    return {"words": out}


def _eval_group(group: str) -> str:
    if group not in ("child", "adult"):
        raise HTTPException(status_code=400, detail="مجموعة غير صحيحة")
    return group


def _thresholds(st: Store) -> dict:
    """Saved analyzer thresholds; `gop` (word-quality cut-off) defaults to the model's calibrated value."""
    thr = dict(st.get_meta("thresholds", {}) or {})
    out = {"score": -0.45, "omit": -1.5, "gap": 0.3, **thr}
    if out.get("gop") is None:
        out["gop"] = evaluation.default_threshold()
    return out


@app.get("/api/eval")
def eval_report(group: str = "child", claims: dict = Depends(need("admin"))) -> dict:
    """Detector quality against teacher decisions. Child and adult/demo numbers are never mixed."""
    group = _eval_group(group)
    st = _store(claims)
    return {"group": group, "thresholds": _thresholds(st),
            **evaluation.evaluate(st.eval_sessions(group))}


class WhatIfRequest(BaseModel):
    threshold: float
    group: str = "child"


@app.post("/api/eval/whatif")
def eval_whatif(body: WhatIfRequest, claims: dict = Depends(need("admin"))) -> dict:
    """Recompute the word-accuracy metrics at another word-quality threshold on the saved labels (no new analysis)."""
    return evaluation.what_if(_store(claims).eval_sessions(_eval_group(body.group)), body.threshold)


@app.post("/api/eval/recalibrate")
def eval_recalibrate(body: WhatIfRequest, claims: dict = Depends(need("admin"))) -> dict:
    """Propose the best threshold on the reviewed child sessions. Nothing changes until the admin applies it."""
    st = _store(claims)
    sessions = st.eval_sessions(_eval_group(body.group))
    best = evaluation.best_threshold(sessions)
    cur = _thresholds(st)["gop"]
    if best is None:
        return {"proposal": None, "message": "لا توجد جلسات مراجَعة بالكامل"}
    return {"proposal": best, "current": evaluation.what_if(sessions, cur), "proposed": evaluation.what_if(sessions, best)}


class ThresholdsRequest(BaseModel):
    score: float = -0.45
    omit: float = -1.5
    gap: float = 0.3
    gop: Optional[float] = None  # word-quality cut-off (gop_mean); None keeps the current one


@app.get("/api/settings/thresholds")
def get_thresholds(claims: dict = Depends(need("admin"))) -> dict:
    return _thresholds(_store(claims))


@app.post("/api/settings/thresholds")
def set_thresholds(body: ThresholdsRequest, claims: dict = Depends(need("admin"))) -> dict:
    gop = body.gop
    if not (-3.0 <= body.score <= 0.0 and -6.0 <= body.omit <= 0.0 and 0.1 <= body.gap <= 2.0 and (gop is None or -6.0 <= gop <= 2.0)):
        raise HTTPException(status_code=400, detail="قيمة خارج المدى")
    st = _store(claims)
    gop = _thresholds(st)["gop"] if gop is None else gop
    st.set_meta("thresholds", {"score": body.score, "omit": body.omit, "gap": body.gap, "gop": gop})
    st.append_history({"kind": "thresholds", "score": body.score, "omit": body.omit, "gap": body.gap, "gop": gop})
    return {"applied": True}


@app.get("/api/queue")
def label_queue(claims: dict = Depends(need("teacher"))) -> dict:
    """Undecided suggestions across sessions, closest to the threshold first (the most informative to label)."""
    st = _store(claims)
    thr = _thresholds(st)["gop"]
    items = []
    for stu in st.students():
        for sess in st.list_sessions(stu["code"]):
            res = sess["result"]
            if sess["kind"] == "reread":
                continue
            for d in res.get("diagnostics", []):
                if d.get("confirmed") is not None:
                    continue
                ev = res["events"][d["event_index"]] if d["event_index"] < len(res["events"]) else {}
                items.append({
                    "session_id": sess["id"], "student_id": stu["code"], "diag_index": d["diag_index"],
                    "word": d.get("clean_word") or d.get("word"), "error_type": d.get("error_type"),
                    "observed_approx": d.get("observed_approx", ""), "score": ev.get("score"),
                    "play_start": d.get("play_start"), "play_end": d.get("play_end"), "audio_url": res.get("audio_url", ""),
                    "speaker_group": sess["speaker_group"],
                    "distance": abs(((ev.get("ph") or {}).get("gop_mean") if (ev.get("ph") or {}).get("gop_mean") is not None else thr + 5.0) - thr),
                })
    items.sort(key=lambda x: x["distance"])
    return {"items": items[:50], "total": len(items)}


@app.get("/api/export")
def export_data(claims: dict = Depends(need("admin"))):
    """Anonymised export (child codes only, no names, no audio): labels with their features and group tags."""
    from fastapi.responses import JSONResponse

    st = _store(claims)
    groups = {}
    for g in ("child", "adult"):
        for sess in st.eval_sessions(g):
            groups[sess["id"]] = {"speaker_group": g, "review_complete": sess["review_complete"]}
    def tag(l: dict) -> dict:
        if l["session_id"] in groups:
            return groups[l["session_id"]]
        m = st.session_meta(l["session_id"]) if l.get("kind") == letters.PROBE_KIND else None
        return {"speaker_group": m["speaker_group"]} if m else {}

    from core.intake import anonymised_intake

    labels = [{**l, **tag(l)} for l in st.labels()]
    intakes = st.all_intakes()
    students_intake = [anonymised_intake(s["code"], s, intakes.get(s["code"])) for s in st.students()]
    return JSONResponse(
        {"workspace": st.ws, "stats": st.dataset_stats(), "students_intake": students_intake, "labels": labels},
        headers={"Content-Disposition": "attachment; filename=nabrah_labels.json"},
    )


@app.get("/api/sessions/{session_id}/audio")
def get_session_audio(session_id: str, claims: dict = Depends(need("teacher"))) -> FileResponse:
    path = _store(claims).audio_file(session_id)
    if path is None:
        raise HTTPException(status_code=404, detail="لا يوجد تسجيل")
    return FileResponse(path, media_type="audio/wav")


@app.get("/api/admin/stats")
def admin_stats(claims: dict = Depends(need("admin"))) -> dict:
    """Training/calibration dataset readiness counters for the active workspace."""
    return _store(claims).dataset_stats()


@app.post("/api/reset")
def reset_demo_workspace(claims: dict = Depends(need("teacher"))) -> dict:
    """One-click clean reset for the demo workspace (re-seeds fresh presentation state)."""
    if claims.get("ws") != "demo":
        raise HTTPException(status_code=403, detail="متاح في العرض التجريبي فقط")
    st = _store(claims)
    counts = st.reset_workspace(claims["role"])
    _ensure_demo_seed(st)
    return {"workspace": st.ws, "cleared": counts, "stats": st.dataset_stats()}


@app.post("/api/admin/reset-workspace")
def admin_reset_workspace(body: ResetWorkspaceRequest, claims: dict = Depends(need("admin"))) -> dict:
    """Clean start for the active workspace (requires explicit Arabic confirmation word)."""
    if body.confirm.strip() != "تصفير":
        raise HTTPException(status_code=400, detail="اكتب «تصفير» للتأكيد")
    st = _store(claims)
    counts = st.reset_workspace(claims["role"])
    if st.ws == "demo":
        _ensure_demo_seed(st)
    return {"workspace": st.ws, "cleared": counts, "stats": st.dataset_stats()}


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


def _vocalize(st: Optional[Store], reference_text: str) -> tuple:
    """Vocalized version of the passage for phoneme analysis: teacher-reviewed tashkeel when the text
    is in the library, the text itself if it already carries diacritics, else the automatic diacritizer."""
    plain = strip_diacritics(reference_text).split()
    if strip_diacritics(reference_text) != reference_text:
        return reference_text, "teacher"
    if st is not None:
        try:
            for t in st.texts():
                if t.get("tashkeel") and strip_diacritics(t["body"]).split() == plain:
                    return t["tashkeel"], "teacher"
        except Exception:
            pass
    try:
        from core.adapter import WORD_DIACRITIC_OVERRIDES, _apply_word_override

        diac = ADAPTER._get_diacritizer().diacritize(" ".join(plain)).split()
        if len(diac) == len(plain):
            out = [WORD_DIACRITIC_OVERRIDES.get(w) or _apply_word_override(d) for w, d in zip(plain, diac)]
            return " ".join(out), "auto"
    except Exception as exc:
        print(f"[vocalize] automatic diacritics unavailable: {exc}")
    return None, "none"


def _run_aligner_on_wav(wav_bytes: bytes, reference_text: str, vocalized_text: Optional[str] = None,
                        tashkeel_source: str = "none", task: str = "reading") -> dict:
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
                thr = get_store("real").get_meta("thresholds")
                if thr:  # thresholds chosen by the admin from the evaluation screen
                    LOCAL_ALIGNER.score_threshold, LOCAL_ALIGNER.omit_threshold, LOCAL_ALIGNER.gap_threshold = thr["score"], thr["omit"], thr["gap"]
                    if thr.get("gop") is not None:  # teacher-recalibrated word-quality cut-off
                        import core.refine as _refine

                        _refine.GOP_MEAN_BAD = float(thr["gop"])
                return LOCAL_ALIGNER.analyze(str(wav_path), reference_text, vocalized_text=vocalized_text,
                                             tashkeel_source=tashkeel_source, task=task)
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
            "vocalized_text": vocalized_text,
            "tashkeel_source": tashkeel_source,
            "task": task,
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
    return _run_aligner_on_wav(wav_bytes, body["reference_text"], body.get("vocalized_text"),
                               body.get("tashkeel_source", "none"), body.get("task", "reading"))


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
    vocalized, tashkeel_source = _vocalize(st, reference_text)
    result = _run_aligner_on_wav(wav_bytes, reference_text, vocalized, tashkeel_source)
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


# ---------------------------------------------------------------- letter-sound probe («الحروف»)
class LettersAssignRequest(BaseModel):
    student_id: str


class LetterDecision(BaseModel):
    index: int
    error: Optional[bool] = None  # teacher's verdict: True = wrong, False = fine
    code: Optional[str] = None  # corrected error code


class LettersReviewRequest(BaseModel):
    decisions: List[LetterDecision]


SELFTEST_OWNER = "_selftest"
_VAD_CACHE: dict = {}


def _stored_vad(st: Store, session_id: str):
    """Energy-based speech segments of a stored recording (no model), cached: only used to re-judge pre-coverage results."""
    key = (st.ws, session_id)
    if key not in _VAD_CACHE:
        path = st.audio_file(session_id)
        _VAD_CACHE[key] = letters.vad_from_wav(path) if path else None
    return _VAD_CACHE[key]


def _up(st: Store, session_id: str, res: dict) -> dict:
    """A stored letters result seen through the current coverage rules (recompute-on-read; nothing is written or deleted)."""
    return letters.upgrade(res, lambda: _stored_vad(st, session_id))


def _probe(st: Store, session_id: str) -> tuple:
    res, meta = st.get_session(session_id), st.session_meta(session_id)
    if res is None or meta is None or meta["kind"] != letters.PROBE_KIND:
        raise HTTPException(status_code=404, detail="الجلسة غير موجودة")
    return _up(st, session_id, res), meta


@app.get("/api/probes/letters/items")
def letters_items(claims: dict = Depends(need("teacher", "child"))) -> dict:
    return letters.public_config()


@app.post("/api/probes/letters/assign")
def assign_letters(body: LettersAssignRequest, claims: dict = Depends(need("teacher"))) -> dict:
    """The teacher releases the letter grid to one child (one open assignment per child)."""
    st = _store(claims)
    student = _require_student(st, body.student_id)
    if not student["consent"]:
        raise HTTPException(status_code=403, detail="لا توجد موافقة ولي الأمر")
    for item in st.list_sessions(body.student_id):
        if item["kind"] == letters.PROBE_KIND and item["result"].get("stage") == "assigned":
            return {"session_id": item["id"], "reused": True}
    sid = f"pl_{body.student_id}_{int(time.time() * 1000)}"
    demo = st.ws == "demo"
    st.put_session(sid, body.student_id, letters.new_probe(body.student_id, sid), kind=letters.PROBE_KIND,
                   speaker_group="adult" if demo else "child", data_origin="demo" if demo else "live")
    st.append_history({"kind": "assign_letters", "session_id": sid, "student_id": body.student_id})
    return {"session_id": sid, "reused": False}


@app.get("/api/probes/letters")
def list_letters(student_id: str, claims: dict = Depends(need("teacher"))) -> dict:
    st = _store(claims)
    _require_student(st, student_id)
    rows = []
    for x in st.list_sessions(student_id):
        if x["kind"] != letters.PROBE_KIND:
            continue
        r = _up(st, x["id"], x["result"])
        rows.append({"id": x["id"], "created_at": x["created_at"], "data_origin": x["data_origin"],
                     "stage": r.get("stage", "assigned"), "summary": r.get("summary") or letters.summarize([])})
    return {"probes": rows}


@app.post("/api/probes/letters/{session_id}/audio")
async def submit_letters(session_id: str, audio: UploadFile = File(...), selftest: str = Form(""), planned: str = Form(""),
                         claims: dict = Depends(need("teacher", "child"))) -> dict:
    """The child's recording of the grid: analysed in letter mode. The child gets no results back.

    `selftest=1` (teacher only): the teacher's own recording for the accuracy screen; `planned` lists the letter indexes
    misread on purpose. It becomes a `selftest_letters` session: never child data, never in the evaluation.
    """
    st = _store(claims)
    if selftest == "1":
        if claims["role"] == "child":
            raise HTTPException(status_code=403, detail="غير مسموح")
        return await _record_selftest(st, audio, planned)
    res, meta = _probe(st, session_id)
    _own_student(claims, res["student_id"])
    student = _require_student(st, res["student_id"])
    if not student["consent"]:
        raise HTTPException(status_code=403, detail="لا توجد موافقة ولي الأمر")
    attempt = int(res.get("attempt") or 1)
    again = (res.get("stage") == "recorded" and bool(res.get("incomplete")) and not res.get("recomputed") and attempt <= letters.MAX_RETRIES
             and not any((it.get("teacher") or {}).get("error") is not None for it in res.get("items") or []))
    if res.get("stage") != "assigned" and not again:
        raise HTTPException(status_code=409, detail="سُجّلت الحروف مسبقاً")
    wav_bytes = _normalize_to_16k_wav(await audio.read(), Path(audio.filename or "rec.webm").suffix or ".webm")
    result = _run_aligner_on_wav(wav_bytes, letters.plain_text(), letters.vocalized_text(), "teacher", task="letters")
    vad = result.get("speech_segments")
    vad = [(float(a), float(b)) for a, b in vad] if isinstance(vad, list) else None
    items, cov = letters.score_attempt(result.get("events", []), vad)
    attempts = list(res.get("attempts") or [])
    audio_name = None
    if again:  # the incomplete attempt stays on record, superseded by this one
        attempts.append({"attempt": attempt, "summary": res.get("summary"), "coverage": res.get("coverage"),
                         "audio_path": meta.get("audio_path"), "ts": int(time.time())})
        attempt += 1
        audio_name = st.save_audio(f"{session_id}~{attempt}", wav_bytes)
    res.update(stage="recorded", items=items, summary=letters.summarize(items, cov["incomplete"]), coverage=cov,
               incomplete=cov["incomplete"], attempt=attempt, attempts=attempts, audio_url=f"/api/sessions/{session_id}/audio",
               phoneme_analysis=bool(result.get("phoneme_analysis")))
    st.put_session(session_id, res["student_id"], res, kind=letters.PROBE_KIND, speaker_group=meta["speaker_group"],
                   data_origin=meta["data_origin"], audio_path=audio_name or st.save_audio(session_id, wav_bytes))
    st.append_history({"kind": "letters_recorded", "session_id": session_id, "student_id": res["student_id"],
                       "attempt": attempt, "incomplete": cov["incomplete"]})
    return {"session_id": session_id, "stage": "recorded", "retry": bool(cov["incomplete"] and attempt <= letters.MAX_RETRIES)}


async def _record_selftest(st: Store, audio: UploadFile, planned: str) -> dict:
    try:
        idx = sorted({int(i) for i in json.loads(planned or "[]")})
    except (ValueError, TypeError):
        raise HTTPException(status_code=400, detail="حروف غير صحيحة")
    if any(i < 0 or i >= len(letters.LETTERS) for i in idx):
        raise HTTPException(status_code=400, detail="حروف غير صحيحة")
    wav_bytes = _normalize_to_16k_wav(await audio.read(), Path(audio.filename or "rec.webm").suffix or ".webm")
    result = _run_aligner_on_wav(wav_bytes, letters.plain_text(), letters.vocalized_text(), "teacher", task="letters")
    vad = result.get("speech_segments")
    vad = [(float(a), float(b)) for a, b in vad] if isinstance(vad, list) else None
    items, cov = letters.score_attempt(result.get("events", []), vad)
    sid = f"st_{int(time.time() * 1000)}"
    res = {"selftest": True, "stage": "recorded", "student_id": SELFTEST_OWNER, "session_id": sid, "planned": idx, "items": items,
           "incomplete": cov["incomplete"], "coverage": cov, "audio_url": f"/api/sessions/{sid}/audio",
           "comparison": letters.selftest_compare(items, idx)}
    st.put_session(sid, SELFTEST_OWNER, res, kind=letters.SELFTEST_KIND, speaker_group="adult",
                   data_origin="demo" if st.ws == "demo" else "selftest", audio_path=st.save_audio(sid, wav_bytes))
    return {"session_id": sid, "stage": "recorded", "selftest": True, "retry": False}


def _selftest_view(st: Store) -> dict:
    tests = [{"id": x["id"], "ts": x["created_at"], "data_origin": x["data_origin"], "planned": x["result"].get("planned", []),
              "incomplete": bool(x["result"].get("incomplete")), "comparison": x["result"]["comparison"]}
             for x in st.sessions_of_kind(letters.SELFTEST_KIND)]
    return {"tests": tests[:30], "totals": letters.selftest_totals(tests)}


@app.get("/api/selftests")
def list_selftests(claims: dict = Depends(need("teacher"))) -> dict:
    """The teacher's accuracy self-tests (newest first) and their totals. Kept apart from child data and from the evaluation."""
    st = _store(claims)
    _ensure_demo_seed(st)
    return _selftest_view(st)


def _letters_view(st: Store, session_id: str) -> dict:
    res, meta = _probe(st, session_id)
    meta_out = {k: meta.get(k) for k in ("kind", "speaker_group", "data_origin", "created_at")}
    return {"session": res, "meta": meta_out, "cols": letters.COLS, "sets": letters.CONFUSABLE_SETS}


@app.get("/api/probes/letters/{session_id}")
def get_letters(session_id: str, claims: dict = Depends(need("teacher"))) -> dict:
    return _letters_view(_store(claims), session_id)


@app.post("/api/probes/letters/{session_id}/review")
def review_letters(session_id: str, body: LettersReviewRequest, claims: dict = Depends(need("teacher"))) -> dict:
    """Teacher verdict (wrong / fine) and/or corrected code per letter; every verdict is stored as a label."""
    st = _store(claims)
    res, meta = _probe(st, session_id)
    if res.get("stage") != "recorded":
        raise HTTPException(status_code=409, detail="لا تسجيل للمراجعة بعد")
    if any(d.code is not None and d.code not in ERROR_CODES for d in body.decisions):
        raise HTTPException(status_code=400, detail="رمز غير صحيح")
    labelled = letters.apply_review(res, [d.model_dump() for d in body.decisions])
    # Close the Letter-Probe -> Drill loop once all flagged letters are reviewed
    if (res.get("summary") or {}).get("pending", 0) == 0 and not res.get("incomplete"):
        missed_letters = [
            it["letter"]
            for it in (res.get("items") or [])
            if (it.get("teacher") or {}).get("error") is True
        ]
        if missed_letters:
            ld = generate_letter_drills(missed_letters)
            ld["session_id"] = session_id
            ld["student_id"] = res["student_id"]
            res["letter_drill"] = ld
            st.put_practice(session_id, ld)
        else:
            res.pop("letter_drill", None)
            st.put_practice(session_id, None)
    st.put_session(session_id, res["student_id"], res, kind=letters.PROBE_KIND, speaker_group=meta["speaker_group"],
                   data_origin=meta["data_origin"])
    if labelled:
        st.upsert_labels([{
            "session_id": session_id, "student_id": res["student_id"], "word": it["letter"], "event": it,
            "teacher_confirmed": letters.final_error(it), "skill_id": "letter_sound", "error_type": None,
            "kind": letters.PROBE_KIND, "code": letters.final_code(it),
        } for it in labelled])
    st.append_history({"kind": "letters_review", "session_id": session_id, "student_id": res["student_id"], "decided": len(labelled)})
    return _letters_view(st, session_id)


@app.post("/api/probes/letters/{session_id}/assign-drill")
def assign_letter_drill(session_id: str, claims: dict = Depends(need("teacher"))) -> dict:
    """Release the generated letter-contrast/vowel drill to Child mode for this letter probe."""
    st = _store(claims)
    res, meta = _probe(st, session_id)
    ld = res.get("letter_drill")
    if not ld or not ld.get("items"):
        missed_letters = [
            it["letter"]
            for it in (res.get("items") or [])
            if (it.get("teacher") or {}).get("error") is True
        ]
        if not missed_letters:
            raise HTTPException(status_code=400, detail="لا حروف مؤكَّدة للتدريب")
        ld = generate_letter_drills(missed_letters)
        ld["session_id"] = session_id
        ld["student_id"] = res["student_id"]
    ready = {**ld, "status": "ready"}
    res["letter_drill"] = ready
    res["drill_stage"] = "assigned"
    st.put_practice(session_id, ready)
    st.put_session(session_id, res["student_id"], res, kind=letters.PROBE_KIND, speaker_group=meta["speaker_group"],
                   data_origin=meta["data_origin"])
    st.append_history({"kind": "assign_letter_drill", "session_id": session_id, "student_id": res["student_id"], "items": len(ready["items"])})
    return {"practice": ready}


@app.get("/api/disclosure")
def get_disclosure() -> dict:
    return {
        "schema_version": 2,
        "models_and_libraries": [
            {"category": "runtime", "name": "ctc-forced-aligner (MMS-300M)", "role": "محاذاة زمنية للكلمات على النص"},
            {"category": "runtime", "name": "Silero VAD", "role": "عزل الصمت وكشف التردد"},
            {"category": "runtime", "name": "anasashqar/nabrah-ph-kids (مكيَّف من MostafaMaroof/wav2vec2-arabic-phoneme-asr)", "role": "تحليل أصوات الحروف المكيَّف للأطفال"},
            {"category": "runtime", "name": "arabic-diacritizer", "role": "التشكيل الآلي للنصوص"},
            {"category": "runtime", "name": "ffmpeg", "role": "تجهيز الصوت وتوحيده (16kHz أحادي)"},
            {"category": "runtime", "name": "PyTorch / Transformers", "role": "تشغيل النماذج الصوتية"},
            {"category": "runtime", "name": "FastAPI / Uvicorn", "role": "خادم الواجهة البرمجية (SQLite)"},
            {"category": "runtime", "name": "Preact", "role": "واجهة الويب التفاعلية"},
            {"category": "runtime", "name": "edge-tts (ar-KW-NouraNeural)", "role": "نطق مرجعي للعرض التجريبي (يُستبدل بـ Azure AI Speech أو تسجيل بشري لنقل الملكية)"},
            {"category": "runtime", "name": "IBM Plex Sans Arabic · Baloo Bhaijaan 2 · Noto Sans Arabic", "role": "الخطوط العربية"},
            {"category": "runtime", "name": "Cloudflare Pages · Hugging Face Spaces", "role": "استضافة الواجهة وخادم التحليل"},
            {"category": "inhouse", "name": "BKT (core/tracker.py)", "role": "نموذج تتبع إتقان المهارات — مكتوب داخل المشروع وفق Corbett & Anderson (1994)"},
            {"category": "eval", "name": "ASMDD (CC0) · Abjad-Kids (MIT)", "role": "بيانات معايرة وتكييف نموذج أصوات الأطفال"},
            {"category": "eval", "name": "Whisper · wav2vec2 الحر", "role": "اختبارات مقارنة أولية فقط (غير مستخدمة في التشغيل الحي)"},
        ],
    }


if STATIC_DIR.exists():
    app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")
