"""Green Links API (FastAPI + SQLite).

Who gets in where is decided here, never in the browser:
  staff    = Google account verified by Google as @STAFF_DOMAIN       -> role "admin"
  customer = any other email that proves ownership with an emailed code -> role "customer"
"""
import logging
import time
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from . import config, db, mail, security
from .security import is_staff_email, norm_email, rate_limited

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
log = logging.getLogger("greenlinks")


@asynccontextmanager
async def lifespan(_: FastAPI):
    db.migrate()
    db.cleanup()
    log.info(
        "greenlinks-api ready (staff domain %s, google %s, mail %s%s)",
        config.STAFF_DOMAIN,
        "on" if config.GOOGLE_CLIENT_ID else "off",
        "resend" if config.RESEND_API_KEY else "log",
        ", DEV_AUTH" if config.DEV_AUTH else "",
    )
    yield


app = FastAPI(
    title="Green Links API",
    lifespan=lifespan,
    docs_url="/api/docs" if config.DEV_AUTH else None,
    redoc_url=None,
    openapi_url="/api/openapi.json" if config.DEV_AUTH else None,
)


@app.exception_handler(HTTPException)
async def http_error(_: Request, exc: HTTPException):
    return JSONResponse({"error": exc.detail}, status_code=exc.status_code, headers={"Cache-Control": "no-store"})


@app.middleware("http")
async def guard(request: Request, call_next):
    # CSRF: session cookies are SameSite=Lax, and every write must come from our own site.
    if request.method == "POST" and not config.DEV_AUTH:
        if request.headers.get("origin") not in config.ALLOWED_ORIGINS:
            return JSONResponse({"error": "Bad origin"}, status_code=403)
    response = await call_next(request)
    response.headers.setdefault("Cache-Control", "no-store")
    return response


def client_ip(request: Request) -> str:
    # nginx sets X-Real-IP to the visitor's real address (restored from Cloudflare's header).
    return request.headers.get("x-real-ip") or (request.client.host if request.client else "?")


def too_many(*checks: bool) -> None:
    if any(checks):
        raise HTTPException(429, "Too many attempts. Try again later.")


# ───────────── sessions ─────────────

def start_session(response: Response, request: Request, email: str, role: str, name: str = "") -> None:
    now = int(time.time())
    token, token_hash = security.new_session_token()
    with db.session() as conn:
        conn.execute(
            """INSERT INTO users (email, role, name, created_at, last_login_at) VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(email) DO UPDATE SET role = excluded.role,
                 name = CASE WHEN excluded.name != '' THEN excluded.name ELSE users.name END,
                 last_login_at = excluded.last_login_at""",
            (email, role, name, now, now),
        )
        user_id = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()["id"]
        conn.execute(
            "INSERT INTO sessions (token_hash, user_id, created_at, expires_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?)",
            (token_hash, user_id, now, now + config.SESSION_TTL[role], client_ip(request),
             request.headers.get("user-agent", "")[:300]),
        )
    response.set_cookie(
        config.COOKIE_NAME, token, max_age=config.SESSION_TTL[role], path="/",
        httponly=True, secure=config.COOKIE_SECURE, samesite="lax",
    )


def current_user(request: Request) -> dict:
    token = request.cookies.get(config.COOKIE_NAME)
    if not token:
        raise HTTPException(401, "Not signed in")
    with db.session() as conn:
        row = conn.execute(
            """SELECT u.id, u.email, u.role, u.name, u.company FROM sessions s
               JOIN users u ON u.id = s.user_id
               WHERE s.token_hash = ? AND s.expires_at > ?""",
            (security.hash_token(token), int(time.time())),
        ).fetchone()
    if not row:
        raise HTTPException(401, "Not signed in")
    return dict(row)


def require_admin(user: dict = Depends(current_user)) -> dict:
    if user["role"] != "admin":
        raise HTTPException(403, "Admins only")
    return user


# ───────────── public ─────────────

@app.get("/api/health")
def health():
    return {"ok": True}


@app.get("/api/config")
def get_config():
    return {
        "googleClientId": config.GOOGLE_CLIENT_ID or None,
        "staffDomain": config.STAFF_DOMAIN,
        "devAuth": config.DEV_AUTH,
    }


@app.get("/api/me")
def me(user: dict = Depends(current_user)):
    return {"email": user["email"], "role": user["role"], "name": user["name"], "company": user["company"]}


# ───────────── auth ─────────────

class EmailIn(BaseModel):
    email: str


class CodeIn(BaseModel):
    email: str
    code: str


class GoogleIn(BaseModel):
    credential: str


@app.post("/api/auth/start")
def auth_start(body: EmailIn, request: Request):
    """Step 1: tell the browser which method this email must use. Staff never get codes."""
    email = norm_email(body.email)
    if not security.EMAIL_RE.match(email):
        raise HTTPException(400, "Enter a valid email address")
    if is_staff_email(email):
        return {"method": "google"}

    too_many(rate_limited(f"ip:{client_ip(request)}", 20, 3600), rate_limited(f"em:{email}", 5, 3600))
    now = int(time.time())
    with db.session() as conn:
        prev = conn.execute("SELECT sent_at FROM login_codes WHERE email = ?", (email,)).fetchone()
        if prev and now - prev["sent_at"] < config.CODE_RESEND_AFTER:
            raise HTTPException(429, "Wait 30 seconds before asking for another code")
        code = security.new_code()
        conn.execute(
            """INSERT INTO login_codes (email, code_hash, expires_at, sent_at, attempts) VALUES (?, ?, ?, ?, 0)
               ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash,
                 expires_at = excluded.expires_at, sent_at = excluded.sent_at, attempts = 0""",
            (email, security.hash_code(email, code), now + config.CODE_TTL, now),
        )
    try:
        mail.send_code(email, code)
    except Exception:
        log.exception("sending code failed")
        with db.session() as conn:
            conn.execute("DELETE FROM login_codes WHERE email = ?", (email,))
        raise HTTPException(502, "Couldn't send the code. Try again.")
    return {"method": "code"}


@app.post("/api/auth/code")
def auth_code(body: CodeIn, request: Request, response: Response):
    """Step 2 for customers: check the emailed code."""
    email = norm_email(body.email)
    code = "".join(c for c in body.code if c.isdigit())
    if is_staff_email(email):
        raise HTTPException(400, "Staff accounts sign in with Google")
    too_many(rate_limited(f"vip:{client_ip(request)}", 30, 3600))
    # Count the attempt in its own committed transaction, so a wrong guess can't be rolled back.
    with db.session() as conn:
        row = conn.execute("SELECT * FROM login_codes WHERE email = ?", (email,)).fetchone()
        if row:
            conn.execute("UPDATE login_codes SET attempts = attempts + 1 WHERE email = ?", (email,))
    if not row or row["expires_at"] < time.time():
        raise HTTPException(400, "That code has expired. Ask for a new one.")
    if row["attempts"] >= config.CODE_ATTEMPTS:
        with db.session() as conn:
            conn.execute("DELETE FROM login_codes WHERE email = ?", (email,))
        raise HTTPException(429, "Too many wrong codes. Ask for a new one.")
    if len(code) != 6 or not security.codes_match(row["code_hash"], email, code):
        raise HTTPException(400, "That code isn't right")
    with db.session() as conn:
        conn.execute("DELETE FROM login_codes WHERE email = ?", (email,))
    start_session(response, request, email, "customer")
    return {"role": "customer", "redirect": "/account"}


@app.post("/api/auth/google")
def auth_google(body: GoogleIn, request: Request, response: Response):
    """Step 2 for staff: Google ID token, verified by Google, must be our Workspace domain."""
    if not config.GOOGLE_CLIENT_ID:
        raise HTTPException(503, "Staff sign-in is not set up yet")
    too_many(rate_limited(f"gip:{client_ip(request)}", 30, 3600))
    try:
        user = security.verify_google(body.credential)
    except RuntimeError:
        raise HTTPException(502, "Couldn't reach Google. Try again.")
    if not user:
        raise HTTPException(403, f"Use your @{config.STAFF_DOMAIN} Google account")
    start_session(response, request, user["email"], "admin", user["name"])
    return {"role": "admin", "redirect": "/admin"}


@app.post("/api/auth/logout")
def logout(request: Request, response: Response):
    token = request.cookies.get(config.COOKIE_NAME)
    if token:
        with db.session() as conn:
            conn.execute("DELETE FROM sessions WHERE token_hash = ?", (security.hash_token(token),))
    response.delete_cookie(config.COOKIE_NAME, path="/")
    return {"ok": True}


@app.post("/api/auth/dev")
def auth_dev(body: EmailIn, request: Request, response: Response):
    """Local development only. DEV_AUTH=1 is never set in production."""
    if not config.DEV_AUTH:
        raise HTTPException(404, "Not found")
    email = norm_email(body.email)
    if not security.EMAIL_RE.match(email):
        raise HTTPException(400, "Enter a valid email address")
    role = "admin" if is_staff_email(email) else "customer"
    start_session(response, request, email, role, "Dev user")
    return {"role": role, "redirect": "/admin" if role == "admin" else "/account"}


# ───────────── admin ─────────────

@app.get("/api/admin/stats")
def admin_stats(_: dict = Depends(require_admin)):
    week = int(time.time()) - 7 * 86400
    with db.session() as conn:
        q = lambda sql, *a: conn.execute(sql, a).fetchone()[0]
        return {
            "customers": q("SELECT COUNT(*) FROM users WHERE role = 'customer'"),
            "staff": q("SELECT COUNT(*) FROM users WHERE role = 'admin'"),
            "activeThisWeek": q("SELECT COUNT(*) FROM users WHERE last_login_at > ?", week),
            "newThisWeek": q("SELECT COUNT(*) FROM users WHERE role = 'customer' AND created_at > ?", week),
        }


@app.get("/api/admin/users")
def admin_users(_: dict = Depends(require_admin)):
    with db.session() as conn:
        rows = conn.execute(
            "SELECT id, email, role, name, company, created_at, last_login_at FROM users ORDER BY COALESCE(last_login_at, created_at) DESC LIMIT 200"
        ).fetchall()
    return [dict(r) for r in rows]
