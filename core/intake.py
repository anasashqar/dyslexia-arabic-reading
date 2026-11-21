"""Student baseline intake & classroom early-screening priority (RTI-inspired, descriptive only).

Scientific grounding:
- International Dyslexia Association (IDA) universal screening & RTI/MTSS: early classroom
  identification (K–Grade 2) relies on ruling out sensory barriers (vision/hearing), noting
  family history / early speech delay, and observing persistent clusters of phonological and
  fluency indicators — not visual letter-reversal myths.
- Arabic diglossia: home dialect / bilingual exposure must be recorded so dialectal variants
  or MSA unfamiliarity are not misread as reading disorder.

Hard limits:
- Never diagnoses dyslexia or assigns age norms.
- Output is strictly an instructional follow-up priority for the classroom teacher.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

# Early-screening primary grades (IDA / MTSS K-3 + Grade 4 bridge): fixed controlled list.
GRADES = ("روضة", "الأول", "الثاني", "الثالث", "الرابع")

DIALECTS = {
    "gulf": "خليجية",
    "other_arabic": "عربية أخرى",
    "bilingual": "ثنائي اللغة",
}

SENSORY = {
    "ok": "سليم",
    "unknown": "غير مفحوص",
    "concern": "ملاحظة",
}

SCHOOLING = {
    "regular": "منتظم",
    "disrupted": "انقطاع أو انتقال",
}

# Five high-signal classroom teacher indicators (Shaywitz / IDA cluster rule; no letter-reversal myth).
TEACHER_FLAGS = {
    "oral_gap": "يفهم شفهياً أكثر مما يقرأ",
    "letter_sound": "صعوبة في أصوات الحروف أو الحركات",
    "slow_guess": "بطء متقطع أو تخمين للكلمات",
    "avoidance": "تجنّب القراءة أو إرهاق سريع",
    "spelling": "أخطاء متكررة في الإملاء",
}

DISCLAIMER_AR = "مؤشر أولوية للمتابعة الصفّية وفق نموذج الاستجابة للتدخل، وليس تشخيصاً."


def normalize(raw: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Validate and clean an intake payload into a stable storage shape."""
    d = raw or {}
    dialect = d.get("home_dialect") if d.get("home_dialect") in DIALECTS else ""
    sensory = d.get("vision_hearing") if d.get("vision_hearing") in SENSORY else "unknown"
    schooling = d.get("schooling") if d.get("schooling") in SCHOOLING else "regular"
    flags_in = d.get("teacher_flags") or []
    if isinstance(flags_in, str):
        flags_in = [x.strip() for x in flags_in.split(",") if x.strip()]
    flags = []
    for f in flags_in:
        if f in TEACHER_FLAGS and f not in flags:
            flags.append(f)
    notes = " ".join(str(d.get("notes") or "").split())[:240]
    return {
        "home_dialect": dialect,
        "vision_hearing": sensory,
        "schooling": schooling,
        "family_history": bool(d.get("family_history")),
        "speech_delay": bool(d.get("speech_delay")),
        "teacher_flags": flags,
        "notes": notes,
    }


def is_completed(intake: Optional[Dict[str, Any]]) -> bool:
    """True once the teacher has saved baseline context at least once."""
    if not intake:
        return False
    return bool(intake.get("updated_at") or intake.get("home_dialect"))


def screening_priority(intake: Optional[Dict[str, Any]], summary: Dict[str, Any]) -> Dict[str, Any]:
    """Compute a descriptive follow-up tier (normal | watch | priority) for the classroom teacher.

    Combines baseline intake context (family/speech history, classroom cluster of signs) with
    observed reading/letter results and response to targeted practice (re-reading).
    """
    ink = normalize(intake)
    completed = is_completed(intake)
    flags = ink["teacher_flags"]
    reasons: List[str] = []

    lvl = summary.get("level") or {}
    acc = (lvl.get("reading") or {}).get("value")
    let = lvl.get("letters") or {}
    let_pct = let.get("pct") if (let.get("stage") == "recorded" and not let.get("incomplete")) else None
    rereads = (summary.get("progress") or {}).get("rereads") or []
    latest_re = rereads[-1] if rereads else None

    # Signal counts (transparent, interpretable rules — no black-box score).
    bg_risk = 0
    if ink["family_history"]:
        bg_risk += 1
        reasons.append("تاريخ عائلي لصعوبات قراءة")
    if ink["speech_delay"]:
        bg_risk += 1
        reasons.append("تأخر نطق سابق")

    if len(flags) >= 3:
        reasons.append(f"{len(flags)} ملاحظات صفّية متكررة")
    elif len(flags) >= 1:
        reasons.append(f"{len(flags)} ملاحظة صفّية")

    reading_struggle = (acc is not None and acc < 80) or (let_pct is not None and let_pct < 75)
    if acc is not None and acc < 80:
        reasons.append(f"دقة القراءة {acc}٪")
    if let_pct is not None and let_pct < 75:
        reasons.append(f"الحروف {let.get('correct')}/{let.get('read')}")

    # Response to Intervention (RTI): limited gain after targeted practice escalates follow-up.
    weak_rti = False
    if latest_re and latest_re.get("before", 0) >= 2:
        before = latest_re["before"]
        after = latest_re["after"]
        if after >= before or (before >= 3 and after >= before - 1):
            weak_rti = True
            reasons.append("تحسّن محدود بعد التدريب")
        if latest_re.get("decision") == "refer":
            weak_rti = True

    # Tier rules (explicit and auditable):
    # - priority: persistent weak RTI response, OR (cluster >=3 teacher signs + observed reading/letter struggle),
    #             OR (family/speech history + >=2 teacher signs + observed struggle).
    # - watch:    >=2 teacher signs, OR observed struggle, OR (family/speech history + >=1 sign).
    # - normal:   otherwise.
    if (
        weak_rti
        or (len(flags) >= 3 and reading_struggle)
        or (bg_risk >= 1 and len(flags) >= 2 and reading_struggle)
        or (bg_risk >= 1 and len(flags) >= 4)
    ):
        tier, label = "priority", "أولوية مختص"
    elif len(flags) >= 2 or reading_struggle or (bg_risk >= 1 and len(flags) >= 1):
        tier, label = "watch", "دعم صفي"
    elif acc is None and let_pct is None:
        tier, label = "unmeasured", "بانتظار التقييم الأول"
    else:
        tier, label = "normal", "متابعة عادية"

    # Rule out sensory barriers first (IDA): alert if vision/hearing is unchecked or flagged while student needs follow-up.
    sensory_alert = (ink["vision_hearing"] == "concern") or (
        ink["vision_hearing"] == "unknown" and tier in ("watch", "priority")
    )
    if ink["vision_hearing"] == "concern":
        reasons.insert(0, "ملاحظة في السمع أو البصر")
    elif sensory_alert:
        reasons.append("فحص السمع والبصر غير مسجّل")

    diglossia_note = ""
    if ink["home_dialect"] == "bilingual":
        diglossia_note = "بيئة ثنائية اللغة: راعِ حصيلة الفصحى عند التفسير"
    elif ink["home_dialect"] == "other_arabic":
        diglossia_note = "لهجة منزلية مختلفة: راعِ الفروق الصوتية واللهجية"

    return {
        "tier": tier,
        "label": label,
        "completed": completed,
        "reasons": reasons[:4],
        "sensory_alert": sensory_alert,
        "vision_hearing": ink["vision_hearing"],
        "diglossia_note": diglossia_note,
        "disclaimer": DISCLAIMER_AR,
    }


def anonymised_intake(code: str, student: Dict[str, Any], intake: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Research export record: coded id + structured intake only (no student name, no free-text notes)."""
    ink = normalize(intake)
    return {
        "student_id": code,
        "age": student.get("age"),
        "grade": student.get("grade") or "",
        "home_dialect": ink["home_dialect"],
        "vision_hearing": ink["vision_hearing"],
        "schooling": ink["schooling"],
        "family_history": ink["family_history"],
        "speech_delay": ink["speech_delay"],
        "teacher_flags": ink["teacher_flags"],
        "completed": is_completed(intake),
    }


# Realistic baseline profiles for the 4 synthetic demo students (adult/demo workspace only).
DEMO_INTAKES = {
    "c1": {
        "home_dialect": "gulf",
        "vision_hearing": "unknown",
        "schooling": "regular",
        "family_history": True,
        "speech_delay": False,
        "teacher_flags": ["oral_gap", "letter_sound", "slow_guess"],
        "notes": "",
    },
    "c2": {
        "home_dialect": "gulf",
        "vision_hearing": "ok",
        "schooling": "regular",
        "family_history": False,
        "speech_delay": False,
        "teacher_flags": ["letter_sound", "spelling"],
        "notes": "",
    },
    "c3": {
        "home_dialect": "other_arabic",
        "vision_hearing": "ok",
        "schooling": "regular",
        "family_history": False,
        "speech_delay": True,
        "teacher_flags": ["slow_guess", "avoidance"],
        "notes": "",
    },
    "c4": {
        "home_dialect": "gulf",
        "vision_hearing": "ok",
        "schooling": "regular",
        "family_history": False,
        "speech_delay": False,
        "teacher_flags": [],
        "notes": "",
    },
}
