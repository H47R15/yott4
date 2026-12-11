"""Login codes, sessions, Google verification and rate limiting."""
import hashlib
import hmac
import re
import secrets
import time
from collections import defaultdict, deque

import httpx

from . import config

EMAIL_RE = re.compile(r"^[^\s@\"<>]{1,64}@[a-z0-9.-]{1,253}\.[a-z]{2,24}$", re.I)


def norm_email(value: str) -> str:
    return (value or "").strip().lower()


def is_staff_email(email: str) -> bool:
    return email.endswith("@" + config.STAFF_DOMAIN)


def _hmac(data: str) -> str:
    return hmac.new(config.SESSION_SECRET.encode(), data.encode(), hashlib.sha256).hexdigest()


def new_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def hash_code(email: str, code: str) -> str:
    return _hmac(f"code:{email}:{code}")


def codes_match(stored_hash: str, email: str, code: str) -> bool:
    return hmac.compare_digest(stored_hash, hash_code(email, code))


def new_session_token() -> tuple[str, str]:
    """Returns (token for the cookie, hash to store). The raw token never touches the DB."""
    token = secrets.token_urlsafe(32)
    return token, hash_token(token)


def hash_token(token: str) -> str:
    return _hmac(f"session:{token}")


# Single-process sliding-window limiter. uvicorn runs one worker, so memory is fine.
_hits: dict[str, deque] = defaultdict(deque)


def rate_limited(key: str, limit: int, window: int) -> bool:
    now = time.monotonic()
    q = _hits[key]
    while q and now - q[0] > window:
        q.popleft()
    q.append(now)
    return len(q) > limit


def verify_google(credential: str) -> dict | None:
    """Ask Google to validate the ID token. Any verified Google account is accepted;
    the caller decides the role. Staff = Workspace account (hd) on our domain."""
    try:
        r = httpx.get(
            "https://oauth2.googleapis.com/tokeninfo",
            params={"id_token": credential},
            timeout=8,
        )
    except httpx.HTTPError:
        raise RuntimeError("google unreachable")
    if r.status_code != 200:
        return None
    t = r.json()
    email = norm_email(t.get("email", ""))
    valid = (
        t.get("aud") == config.GOOGLE_CLIENT_ID
        and t.get("iss") in ("accounts.google.com", "https://accounts.google.com")
        and str(t.get("email_verified")).lower() == "true"
        and int(t.get("exp", 0)) > time.time()
        and EMAIL_RE.match(email)
    )
    if not valid:
        return None
    hosted = str(t.get("hd", "")).lower()
    if is_staff_email(email) and hosted != config.STAFF_DOMAIN:
        return None  # our domain, but not issued by our Workspace: refuse
    return {"email": email, "name": t.get("name", ""), "staff": is_staff_email(email)}
