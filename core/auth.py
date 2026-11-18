"""Passcode login and signed, expiring role tokens (no external dependencies).

Roles: `teacher`, `admin` (admin may do everything a teacher can), `child` (scoped to one student).
Secrets come from the environment (Modal Secret in production):
  NABRAH_TEACHER_CODE, NABRAH_ADMIN_CODE, NABRAH_DEMO_CODE (optional, opens the separate demo workspace),
  NABRAH_SECRET (token signing key). With NABRAH_DEV_AUTH=1 and no codes set, dev codes are used.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from typing import Dict, Optional

TEACHER_TTL = 12 * 3600
CHILD_TTL = 3 * 3600
_RANDOM_SECRET = secrets.token_bytes(32)
_FAILS: Dict[str, list] = {}
MAX_FAILS = 8
FAIL_WINDOW = 300


def _secret() -> bytes:
    env = os.environ.get("NABRAH_SECRET", "").strip()
    return env.encode("utf-8") if env else _RANDOM_SECRET


def _codes() -> Dict[str, str]:
    codes = {
        "admin": os.environ.get("NABRAH_ADMIN_CODE", "").strip(),
        "teacher": os.environ.get("NABRAH_TEACHER_CODE", "").strip(),
        "demo": os.environ.get("NABRAH_DEMO_CODE", "").strip(),
    }
    if not any(codes.values()) and os.environ.get("NABRAH_DEV_AUTH", "") == "1":
        codes = {"admin": "admin", "teacher": "teacher", "demo": "demo"}
    return {k: v for k, v in codes.items() if v}


def login_enabled() -> bool:
    return bool(_codes())


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def issue(role: str, ws: str = "real", student: Optional[str] = None, ttl: Optional[int] = None) -> dict:
    """Create a signed token. Returns {token, role, ws, student, exp}."""
    ttl = ttl or (CHILD_TTL if role == "child" else TEACHER_TTL)
    claims = {"role": role, "ws": ws, "student": student, "exp": int(time.time()) + ttl}
    body = _b64(json.dumps(claims, separators=(",", ":")).encode("utf-8"))
    sig = _b64(hmac.new(_secret(), body.encode("ascii"), hashlib.sha256).digest())
    return {"token": f"{body}.{sig}", **claims}


def verify(token: str) -> Optional[dict]:
    """Return the claims of a valid, unexpired token, else None."""
    try:
        body, sig = token.split(".", 1)
        good = _b64(hmac.new(_secret(), body.encode("ascii"), hashlib.sha256).digest())
        if not hmac.compare_digest(sig, good):
            return None
        claims = json.loads(_unb64(body))
        if int(claims["exp"]) < time.time() or claims.get("role") not in ("teacher", "admin", "child"):
            return None
        return claims
    except Exception:
        return None


def too_many_failures(client: str) -> bool:
    now = time.time()
    recent = [t for t in _FAILS.get(client, []) if now - t < FAIL_WINDOW]
    _FAILS[client] = recent
    return len(recent) >= MAX_FAILS


def login(code: str, client: str = "?") -> Optional[dict]:
    """Exchange a passcode for a token. The demo code opens the separate `demo` workspace."""
    code = (code or "").strip()
    codes = _codes()
    for name in ("admin", "teacher", "demo"):
        expected = codes.get(name)
        if expected and hmac.compare_digest(code.encode("utf-8"), expected.encode("utf-8")):
            _FAILS.pop(client, None)
            if name == "demo":
                return issue("teacher", ws="demo")
            return issue(name, ws="real")
    _FAILS.setdefault(client, []).append(time.time())
    return None
