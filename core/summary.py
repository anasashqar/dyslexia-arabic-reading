"""Student summary: everything the profile and the class list show, derived from the stored sessions (nothing is stored twice).

Pure functions: `build(student, sessions, skills, now)` gets the sessions of one student as `Store.list_sessions` returns them
(newest first, letters results already seen through `letters.upgrade`) and the BKT snapshot.

Honesty rules: a number computed from the system's flags alone (no teacher decision yet) carries `auto: True`.
Descriptive only: no age norms, no diagnosis.
"""

from __future__ import annotations

from typing import Dict, List, Optional

from core import intake as intake_mod
from core import letters as L
from core.skills import SKILL_CURRICULUM, code_for_error_type

WEEK = 7 * 86400
SKIP_KINDS = ("reread", L.SELFTEST_KIND)


def session_wcpm(res: dict) -> Optional[float]:
    """Single canonical WCPM formula across Students, Profile, Review, and Report.

    Prefers stored `res["wcpm"]` when positive; otherwise computes from aligned event timestamps.
    """
    raw = res.get("wcpm")
    if isinstance(raw, (int, float)) and raw > 0:
        return round(float(raw), 1)
    events = res.get("events") or []
    total = len(events)
    starts = [e["start"] for e in events if "start" in e]
    ends = [e["end"] for e in events if "end" in e]
    span = (max(ends) - min(starts)) if starts and ends else 0
    return round(total / span * 60, 1) if total and span > 0 else None


def _reading(item: dict) -> dict:
    """One reading session as the profile counts it: words judged correct, automatic until the teacher has reviewed it."""
    res = item["result"]
    events = res.get("events") or []
    diags = res.get("diagnostics") or []
    total = len(events)
    stage = res.get("stage", "analyzed")
    confirmed = sum(1 for d in diags if d.get("confirmed") is True)
    pending = sum(1 for d in diags if d.get("confirmed") is None)
    auto = stage == "analyzed" or pending > 0
    errors = confirmed + (pending if auto else 0)
    correct = max(total - errors, 0)
    return {
        "id": item["id"], "ts": item["created_at"], "stage": stage, "total": total, "correct": correct, "errors": errors,
        "confirmed": confirmed, "pending": pending, "auto": auto,
        "accuracy": round(100 * correct / total) if total else None,
        "wpm": session_wcpm(res),
        "data_origin": item["data_origin"],
    }


def _letters(item: dict) -> dict:
    res = item["result"]
    sm = res.get("summary") or {}
    stage = res.get("stage", "assigned")
    read = sm.get("read") if sm.get("read") is not None else sm.get("total")
    correct = sm.get("correct")
    return {
        "id": item["id"], "ts": item["created_at"], "stage": stage, "correct": correct, "read": read, "total": sm.get("total", 20),
        "pending": sm.get("pending", 0), "auto": bool(sm.get("pending")), "incomplete": bool(sm.get("incomplete") or res.get("incomplete")),
        "pct": round(100 * correct / read) if correct is not None and read else None,
        "weak_sets": [s["label"] for s in (sm.get("error_sets") or [])],
        "data_origin": item["data_origin"],
    }


def _skill_title(skill_id: Optional[str]) -> str:
    inter = SKILL_CURRICULUM.get(skill_id or "")
    return inter.title_ar if inter else ""


def build(student: dict, sessions: List[dict], skills: List[dict], now: float, intake: Optional[dict] = None) -> dict:
    code = student["code"]
    mine = [x for x in sessions if x["kind"] not in SKIP_KINDS and x["kind"] != L.PROBE_KIND]
    probes = [x for x in sessions if x["kind"] == L.PROBE_KIND]
    rereads = [x for x in sessions if x["kind"] == "reread"]
    by_id = {x["id"]: x for x in mine}

    reads = [_reading(x) for x in mine]  # newest first
    lets = [_letters(x) for x in probes]
    recorded = [x for x in lets if x["stage"] == "recorded"]

    # ---- level: the latest of each measure
    lvl_letters = None
    if recorded:
        lvl_letters = dict(recorded[0])
    elif lets:
        lvl_letters = {"stage": "assigned", "id": lets[0]["id"], "ts": lets[0]["ts"]}
    measured = [x for x in reads if x["total"]]
    lvl_reading = None
    if measured:
        m = measured[0]
        lvl_reading = {"id": m["id"], "ts": m["ts"], "value": m["accuracy"], "correct": m["correct"], "total": m["total"], "auto": m["auto"]}
    speeds = [x for x in reads if x["wpm"] is not None]
    lvl_speed = {"id": speeds[0]["id"], "ts": speeds[0]["ts"], "value": speeds[0]["wpm"]} if speeds else None

    # ---- target skill: the weakest skill the confirmed errors touched
    touched = [s for s in skills if s.get("attempts", 0) > 0]
    target = min(touched, key=lambda s: s["p_known"]) if touched else None
    target_skill = {"skill_id": target["skill_id"], "title_ar": target["title_ar"], "p_known": target["p_known"]} if target else None

    # ---- error patterns: confirmed errors count, plus up to 4 unique confirmed words per code
    agg: Dict[str, dict] = {}

    def add(c: str, auto: bool, word: str = "", ts: float = 0.0) -> None:
        a = agg.setdefault(c, {"count": 0, "auto_count": 0, "last_word": "", "_ts": -1.0, "_confirmed_words": []})
        a["count"] += 1
        a["auto_count"] += 1 if auto else 0
        if word and ts > a["_ts"]:  # the word of the newest session
            a["last_word"], a["_ts"] = word, ts
        if word and not auto:
            a["_confirmed_words"].append((ts, word))

    for x in mine:
        for d in (x["result"].get("diagnostics") or []):
            conf = d.get("confirmed")
            if conf is False:
                continue
            add(d.get("code") or code_for_error_type(d.get("error_type", "")), conf is None, d.get("clean_word") or d.get("word") or "", x["created_at"])
    for x in probes:
        for it in (x["result"].get("items") or []):
            if L.is_unread(it) and not (it.get("teacher") and it["teacher"].get("error") is not None):
                continue
            if L.final_error(it):
                add(L.final_code(it) or "unclear", not (it.get("teacher") and it["teacher"].get("error") is not None), it.get("vocalized") or "", x["created_at"])

    def _top_words(pairs: list) -> List[str]:
        seen_w: List[str] = []
        for _, w in sorted(pairs, key=lambda p: -p[0]):
            if w and w not in seen_w:
                seen_w.append(w)
                if len(seen_w) >= 4:
                    break
        return seen_w

    errors = sorted(
        (
            {
                "code": c,
                "count": v["count"],
                "auto_count": v["auto_count"],
                "confirmed_count": v["count"] - v["auto_count"],
                "last_word": v["last_word"],
                "words": _top_words(v["_confirmed_words"]),
            }
            for c, v in agg.items()
        ),
        key=lambda e: (-e["confirmed_count"], -e["count"], e["code"]),
    )

    # ---- plan: what the child is doing now (the newest reading decides, as in the child's own screen)
    active = None
    if mine and reads[0]["stage"] in ("assigned", "practiced"):
        res = mine[0]["result"]
        drill = res.get("drill") or {}
        sid = drill.get("skill_id") or res.get("primary_skill")
        words = [it.get("target_display") or it.get("target") for it in (drill.get("items") or [])]
        active = {"session_id": mine[0]["id"], "status": reads[0]["stage"], "skill_id": sid, "skill_title": _skill_title(sid),
                  "items": len(words), "words": words[:6]}
    assign = next((r for r in reads if r["stage"] != "analyzed" and r["confirmed"] > 0), None)
    plan = {"active": active, "assign_sid": assign["id"] if assign else None, "target_skill": target_skill}

    # ---- progress over the sessions (oldest first)
    prog_letters = [{"id": x["id"], "ts": x["ts"], "value": x["pct"], "auto": x["auto"], "correct": x["correct"], "read": x["read"]} for x in reversed(recorded)
                    if x["pct"] is not None and not x["incomplete"]]
    prog_reading = [{"id": x["id"], "ts": x["ts"], "value": x["accuracy"], "auto": x["auto"]} for x in reversed(reads) if x["total"]]
    prog_speed = [{"id": x["id"], "ts": x["ts"], "value": x["wpm"], "auto": False} for x in reversed(reads) if x["wpm"] is not None]
    prog_re = []
    for x in sorted(rereads, key=lambda y: y["created_at"]):
        res = x["result"]
        base = res.get("session_id")
        total = int(res.get("total_confirmed") or 0)
        improved = int(res.get("improved_count") or 0)
        dec = ((by_id.get(base) or {}).get("result") or {}).get("reread_decision") or None
        prog_re.append({"id": x["id"], "session_id": base, "ts": x["created_at"], "before": total, "after": max(total - improved, 0),
                        "wpm_before": res.get("wcpm_before"), "wpm_after": res.get("wcpm_after"),
                        "decision": dec["decision"] if dec else None})

    # ---- sessions list (reading + letters, newest first)
    rows = [{"id": x["id"], "type": "reading", "ts": x["ts"], "stage": x["stage"], "pending": x["pending"], "incomplete": False,
             "score": f"{x['correct']}/{x['total']}" if x["total"] else None, "auto": x["auto"], "data_origin": x["data_origin"],
             "target": f"#/review/{x['id']}"} for x in reads]
    rows += [{"id": x["id"], "type": "letters", "ts": x["ts"], "stage": x["stage"], "pending": x["pending"], "incomplete": x["incomplete"],
              "score": f"{x['correct']}/{x['read']}" if x["correct"] is not None else None, "auto": x["auto"],
              "data_origin": x["data_origin"], "target": f"#/letters/{x['id']}"} for x in lets]
    rows.sort(key=lambda r: r["ts"], reverse=True)

    assessed = [x["ts"] for x in reads if x["total"]] + [x["ts"] for x in recorded]
    last_ts = max(assessed) if assessed else None
    waiting = bool((probes and probes[0]["result"].get("stage") == "assigned")
                   or (mine and mine[0]["result"].get("stage") in ("assigned", "practiced")))
    flags = {"week": bool(last_ts and last_ts >= now - WEEK), "training": active is not None, "waiting": waiting}
    reports_sid = next((r["id"] for r in reads if r["stage"] != "analyzed"), None)

    out = {
        "student": student,
        "level": {"letters": lvl_letters, "reading": lvl_reading, "speed": lvl_speed},
        "errors": errors,
        "plan": plan,
        "progress": {"letters": prog_letters, "reading": prog_reading, "speed": prog_speed, "rereads": prog_re},
        "sessions": rows,
        "flags": flags,
        "last_ts": last_ts,
        "reports_sid": reports_sid,
        "demo": any(x["data_origin"] == "demo" for x in sessions),
    }
    norm_intake = {**intake_mod.normalize(intake), "updated_at": intake.get("updated_at") if intake else None}
    scr = intake_mod.screening_priority(intake, out)
    flags["attention"] = scr["tier"] in ("watch", "priority")
    out["intake"] = norm_intake
    out["screening"] = scr
    return out


def compact(s: dict) -> dict:
    """The few fields of a summary the class list needs."""
    lv = s["level"]
    tgt = s["plan"]["target_skill"]
    scr = s.get("screening") or {}
    return {
        "level": {"letters": lv["letters"], "accuracy": lv["reading"], "wpm": lv["speed"]["value"] if lv["speed"] else None,
                  "skill_id": tgt["skill_id"] if tgt else None, "last_ts": s["last_ts"]},
        "flags": s["flags"],
        "screening": {
            "tier": scr.get("tier", "normal"),
            "label": scr.get("label", "متابعة عادية"),
            "sensory_alert": bool(scr.get("sensory_alert")),
            "completed": bool(scr.get("completed")),
        },
    }
