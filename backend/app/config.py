"""Settings, read from the environment.

Production: systemd loads /etc/yott4/api.env.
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

STAFF_DOMAIN = env.get("STAFF_DOMAIN", "yott4.com").lower()
# Who may be an admin: a comma separated list of addresses on the staff domain. When it is set, any other
# address on the domain (a shared inbox, a new alias, a leaver's Google account) gets no access at all, and
# removing someone here and restarting the API ends their access at once. Empty = every address on the domain.
STAFF_EMAILS = frozenset(e.strip().lower() for e in env.get("STAFF_EMAILS", "").split(",") if e.strip())
GOOGLE_CLIENT_ID = env.get("GOOGLE_CLIENT_ID", "")
SESSION_SECRET = env.get("SESSION_SECRET", "")
DB_PATH = env.get("DB_PATH", "/var/lib/yott4/yott4.db")
DEV_AUTH = env.get("DEV_AUTH") == "1"
COOKIE_SECURE = env.get("COOKIE_SECURE", "1") != "0"
ALLOWED_ORIGINS = [
    o.strip()
    for o in env.get(
        "ALLOWED_ORIGINS", "https://yott4.com,https://www.yott4.com"
    ).split(",")
    if o.strip()
]
# The address emails come from. The display name is the company name from the billing settings (mail.sender).
MAIL_FROM = env.get("MAIL_FROM", "Yotta <no-reply@yott4.com>")
RESEND_API_KEY = env.get("RESEND_API_KEY", "")
# Who hears about new trade applications
# Staff notices (new application, order, contact message, bank details alert): comma-separated, every address gets them.
ADMIN_NOTIFY = [e.strip() for e in env.get("ADMIN_NOTIFY", "b2b@yott4.com,info@yott4.com").split(",") if e.strip()]
SITE_URL = env.get("SITE_URL", "https://yott4.com")
# EU VIES VAT lookup (free, no key). COMPANY_LOOKUP=0 turns it off and customers type their details in.
COMPANY_LOOKUP = env.get("COMPANY_LOOKUP", "1") != "0"
# Local development only: answer lookups from a fictional company instead of calling VIES.
DEV_LOOKUP_STUB = env.get("DEV_LOOKUP_STUB", "0") == "1"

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

if DEV_AUTH and COOKIE_SECURE and not env.get("ALLOW_DEV_AUTH_SECURE"):
    raise SystemExit("DEV_AUTH=1 is for local development only and must not run with secure cookies. Refusing to start.")
if len(SESSION_SECRET) < 32:
    raise SystemExit("SESSION_SECRET must be set (32+ characters). Refusing to start.")
