"""Login codes, sessions, Google verification and rate limiting."""
import hashlib
import hmac
import logging
import re
import secrets
import time
from collections import defaultdict, deque

import httpx

from . import config

log = logging.getLogger("yott4.security")

EMAIL_RE = re.compile(r"^[^\s@\"<>]{1,64}@[a-z0-9.-]{1,253}\.[a-z]{2,24}$", re.I)


def norm_email(value: str) -> str:
    return (value or "").strip().lower()


def is_staff_email(email: str) -> bool:
    return email.endswith("@" + config.STAFF_DOMAIN)


def _hmac(data: str) -> str:
    return hmac.new(config.SESSION_SECRET.encode(), data.encode(), hashlib.sha256).hexdigest()


# Letters and numbers, without look-alikes (0/O, 1/I/L). 31^6 is about 890 million combinations.
CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"


def new_code() -> str:
    """Six characters, always at least one letter and one number."""
    while True:
        code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(6))
        if any(c.isalpha() for c in code) and any(c.isdigit() for c in code):
            return code


def clean_code(value: str) -> str:
    return "".join(c for c in (value or "").upper() if c.isalnum())


def hash_code(email: str, code: str) -> str:
    return _hmac(f"code:{email}:{code}")


def codes_match(stored_hash: str, email: str, code: str) -> bool:
    return hmac.compare_digest(stored_hash, hash_code(email, code))


def new_session_token() -> tuple[str, str]:
    """Returns (token for the cookie, hash to store). The raw token never touches the DB."""
    token = secrets.token_urlsafe(32)
    return token, hash_token(token)


def new_token() -> str:
    """Random URL-safe secret, e.g. for a one-time link."""
    return secrets.token_urlsafe(32)


def hash_secret(value: str) -> str:
    return _hmac(value)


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
    the caller decides the role. Staff = verified address on our domain."""
    try:
        # POST, so the token never ends up in a URL (or in a request log line).
        r = httpx.post(
            "https://oauth2.googleapis.com/tokeninfo",
            data={"id_token": credential},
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
    # Our mail is not on Google Workspace, so team addresses arrive as personal Google accounts (no hd claim).
    # Owner's decision (Dec 2026): accept them, like an email code to the same mailbox. Note the trade-off:
    # such a Google account keeps working after the mailbox is taken away, so a leaver needs their Google account removed or the staff domain check tightened.
    picture = str(t.get("picture", ""))
    if not re.match(r"^https://lh[0-9]\.googleusercontent\.com/[A-Za-z0-9/_\-=.]{1,400}$", picture):
        picture = ""
    return {"email": email, "name": t.get("name", ""), "staff": is_staff_email(email), "nonce": t.get("nonce", ""),
            "picture": picture,
            "workspace": str(t.get("hd", "")).lower() == config.STAFF_DOMAIN}


def verify_turnstile(token: str, ip: str, action: str) -> bool:
    """Cloudflare Turnstile siteverify. Skipped (True) only when no secret is configured."""
    if not config.TURNSTILE_SECRET:
        return True
    if not token or len(token) > 2048:
        return False
    try:
        r = httpx.post(
            "https://challenges.cloudflare.com/turnstile/v0/siteverify",
            data={"secret": config.TURNSTILE_SECRET, "response": token, "remoteip": ip},
            timeout=8,
        )
        d = r.json()
    except (httpx.HTTPError, ValueError):
        return False
    if d.get("success") is not True:
        codes = d.get("error-codes") or []
        # A bad secret breaks every login, so shout about it; anything else is a normal rejection.
        level = logging.ERROR if any("secret" in c for c in codes) else logging.INFO
        log.log(level, "turnstile rejected: %s", ",".join(codes) or "no reason")
        return False
    if config.DEV_AUTH and (d.get("metadata") or {}).get("result_with_testing_key"):
        return True  # Cloudflare test keys carry no action/hostname; local dev only
    return d.get("action") == action and d.get("hostname") in config.ALLOWED_HOSTS


def new_nonce() -> tuple[str, str]:
    """(nonce for Google, signed cookie value). Binds a Google ID token to this browser, once."""
    nonce = secrets.token_urlsafe(24)
    exp = int(time.time()) + 600
    return nonce, f"{nonce}.{exp}.{_hmac(f'nonce:{nonce}:{exp}')}"


def check_nonce(cookie: str, token_nonce: str) -> bool:
    try:
        nonce, exp, sig = (cookie or "").split(".")
    except ValueError:
        return False
    return (
        hmac.compare_digest(sig, _hmac(f"nonce:{nonce}:{exp}"))
        and int(exp) > time.time()
        and hmac.compare_digest(nonce, token_nonce or "")
    )
