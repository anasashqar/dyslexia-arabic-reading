"""Google sign-in (allow-listed emails) and signed, expiring role tokens (no external dependencies).

Roles: `teacher`, `admin` (admin may do everything a teacher can), `child` (scoped to one student).
Settings come from the environment (Hugging Face Space secrets in production):
  NABRAH_GOOGLE_CLIENT_ID, NABRAH_ADMIN_EMAILS (comma separated), NABRAH_SECRET (token signing key).
Teacher emails are added by the admin inside the app. NABRAH_DEV_AUTH=1 is for tests only.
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


def client_id() -> str:
    return os.environ.get("NABRAH_GOOGLE_CLIENT_ID", "").strip()


def _emails(name: str) -> set:
    return {e.strip().lower() for e in os.environ.get(name, "").split(",") if e.strip()}


def admin_emails() -> set:
    return _emails("NABRAH_ADMIN_EMAILS")


def login_enabled() -> bool:
    return bool(client_id()) or os.environ.get("NABRAH_DEV_AUTH", "") == "1"


def verify_google(credential: str) -> Optional[str]:
    """Return the verified email of a Google ID token, else None.

    NABRAH_DEV_AUTH=1 (tests only) accepts `dev:<email>` instead of a real Google token.
    """
    credential = (credential or "").strip()
    if os.environ.get("NABRAH_DEV_AUTH", "") == "1" and credential.startswith("dev:"):
        return credential[4:].strip().lower() or None
    if not client_id() or not credential:
        return None
    try:
        import urllib.parse
        import urllib.request

        url = "https://oauth2.googleapis.com/tokeninfo?id_token=" + urllib.parse.quote(credential, safe="")
        with urllib.request.urlopen(url, timeout=8) as resp:
            info = json.loads(resp.read().decode("utf-8"))
        ok = (
            info.get("aud") == client_id()
            and info.get("iss") in ("accounts.google.com", "https://accounts.google.com")
            and str(info.get("email_verified")).lower() == "true"
            and int(info.get("exp", 0)) > time.time()
        )
        return str(info["email"]).lower() if ok else None
    except Exception:
        return None


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def issue(role: str, ws: str = "real", student: Optional[str] = None, ttl: Optional[int] = None, text_id: Optional[int] = None) -> dict:
    """Create a signed token. Returns {token, role, ws, student, exp}."""
    ttl = ttl or (CHILD_TTL if role == "child" else TEACHER_TTL)
    claims = {"role": role, "ws": ws, "student": student, "text_id": text_id, "exp": int(time.time()) + ttl}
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


def demo_session() -> dict:
    """Open the demo workspace (sample data only) with no account. Admin role so judges can open every screen;
    the server refuses account management and data deletion for any `ws == "demo"` token."""
    return issue("admin", ws="demo")
