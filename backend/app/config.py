"""Settings, read from the environment.

Production: systemd loads /etc/greenlinks/api.env.
Local dev:  ENV_FILE=backend/.env.development (see backend/README.md).
"""
import os
from pathlib import Path


def _load_env_file() -> None:
    path = os.environ.get("ENV_FILE")
    if not path or not Path(path).is_file():
        return
    for line in Path(path).read_text().splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, _, value = line.partition("=")
            os.environ.setdefault(key.strip(), value.strip())


_load_env_file()
env = os.environ

STAFF_DOMAIN = env.get("STAFF_DOMAIN", "greenlinksltd.co.uk").lower()
GOOGLE_CLIENT_ID = env.get("GOOGLE_CLIENT_ID", "")
SESSION_SECRET = env.get("SESSION_SECRET", "")
DB_PATH = env.get("DB_PATH", "/var/lib/greenlinks/greenlinks.db")
DEV_AUTH = env.get("DEV_AUTH") == "1"
COOKIE_SECURE = env.get("COOKIE_SECURE", "1") != "0"
ALLOWED_ORIGINS = [
    o.strip()
    for o in env.get(
        "ALLOWED_ORIGINS", "https://greenlinksltd.co.uk,https://www.greenlinksltd.co.uk"
    ).split(",")
    if o.strip()
]
MAIL_FROM = env.get("MAIL_FROM", "Green Links <no-reply@greenlinksltd.co.uk>")
RESEND_API_KEY = env.get("RESEND_API_KEY", "")
# Who hears about new trade applications
ADMIN_NOTIFY = env.get("ADMIN_NOTIFY", "wholesale@greenlinksltd.co.uk")
SITE_URL = env.get("SITE_URL", "https://greenlinksltd.co.uk")

CODE_TTL = 10 * 60
CODE_ATTEMPTS = 5
CODE_RESEND_AFTER = 30
TURNSTILE_SITE_KEY = env.get("TURNSTILE_SITE_KEY", "")
TURNSTILE_SECRET = env.get("TURNSTILE_SECRET", "")

# Absolute lifetime and idle timeout per role (seconds)
SESSION_TTL = {"admin": 12 * 3600, "customer": 7 * 24 * 3600}
SESSION_IDLE = {"admin": 60 * 60, "customer": 3 * 24 * 3600}
# __Host- prefix: browser enforces Secure, Path=/ and no Domain (no subdomain can set or read it)
COOKIE_NAME = "__Host-gl_session" if COOKIE_SECURE else "gl_session"
NONCE_COOKIE = "__Host-gl_nonce" if COOKIE_SECURE else "gl_nonce"
ALLOWED_HOSTS = [o.split("://", 1)[-1] for o in ALLOWED_ORIGINS]

if len(SESSION_SECRET) < 32:
    raise SystemExit("SESSION_SECRET must be set (32+ characters). Refusing to start.")
