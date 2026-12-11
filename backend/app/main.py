"""Green Links API (FastAPI + SQLite).

Who gets in where is decided here, never in the browser:
  staff    = Google account verified by Google as @STAFF_DOMAIN       -> role "admin"
  customer = any other email that proves ownership with an emailed code -> role "customer"
"""
import logging
import time
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from . import config, db, mail, security
from .security import is_staff_email, norm_email, rate_limited

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
log = logging.getLogger("greenlinks")


@asynccontextmanager
async def lifespan(_: FastAPI):
    db.migrate()
    db.cleanup()
    log.info(
        "greenlinks-api ready (staff domain %s, google %s, mail %s, turnstile %s%s)",
        config.STAFF_DOMAIN,
        "on" if config.GOOGLE_CLIENT_ID else "off",
        "resend" if config.RESEND_API_KEY else "log",
        "on" if config.TURNSTILE_SECRET else "off",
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
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Cross-Origin-Resource-Policy"] = "same-origin"
    return response


def client_ip(request: Request) -> str:
    # nginx sets X-Real-IP to the visitor's real address (restored from Cloudflare's header).
    return request.headers.get("x-real-ip") or (request.client.host if request.client else "?")


def too_many(*checks: bool) -> None:
    if any(checks):
        raise HTTPException(429, "Too many attempts. Try again later.")


# ───────────── sessions ─────────────

def landing(role: str, status: str) -> str:
    """Where a user goes after signing in. Customers see the catalogue only once approved."""
    if role == "admin":
        return "/admin"
    return "/account" if status == "approved" else "/welcome"


def start_session(response: Response, request: Request, email: str, role: str,
                  name: str = "", provider: str = "") -> dict:
    now = int(time.time())
    token, token_hash = security.new_session_token()
    with db.session() as conn:
        conn.execute(
            """INSERT INTO users (email, role, name, created_at, last_login_at, status, auth_provider)
               VALUES (?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(email) DO UPDATE SET role = excluded.role,
                 name = CASE WHEN excluded.name != '' THEN excluded.name ELSE users.name END,
                 status = CASE WHEN excluded.role = 'admin' THEN 'approved' ELSE users.status END,
                 auth_provider = excluded.auth_provider,
                 last_login_at = excluded.last_login_at""",
            (email, role, name, now, now, "approved" if role == "admin" else "new", provider),
        )
        user = conn.execute("SELECT id, status FROM users WHERE email = ?", (email,)).fetchone()
        user_id = user["id"]
        conn.execute(
            "INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (token_hash, user_id, now, now + config.SESSION_TTL[role], now, client_ip(request),
             request.headers.get("user-agent", "")[:300]),
        )
    response.set_cookie(
        config.COOKIE_NAME, token, max_age=config.SESSION_TTL[role], path="/",
        httponly=True, secure=config.COOKIE_SECURE, samesite="lax",
    )
    return {"role": role, "status": user["status"], "redirect": landing(role, user["status"])}


def current_user(request: Request) -> dict:
    token = request.cookies.get(config.COOKIE_NAME)
    if not token:
        raise HTTPException(401, "Not signed in")
    now = int(time.time())
    token_hash = security.hash_token(token)
    with db.session() as conn:
        row = conn.execute(
            """SELECT u.id, u.email, u.role, u.name, u.status, s.last_seen_at FROM sessions s
               JOIN users u ON u.id = s.user_id
               WHERE s.token_hash = ? AND s.expires_at > ?""",
            (token_hash, now),
        ).fetchone()
        if row and now - row["last_seen_at"] > config.SESSION_IDLE[row["role"]]:
            conn.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))
            row = None
        elif row and now - row["last_seen_at"] > 60:
            conn.execute("UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?", (now, token_hash))
    if not row:
        raise HTTPException(401, "Not signed in")
    return dict(row)


def require_human(token: str, request: Request, action: str) -> None:
    if not security.verify_turnstile(token, client_ip(request), action):
        raise HTTPException(403, "Please complete the security check and try again")


def require_admin(user: dict = Depends(current_user)) -> dict:
    if user["role"] != "admin":
        raise HTTPException(403, "Admins only")
    return user


def require_customer(user: dict = Depends(current_user)) -> dict:
    if user["role"] != "customer":
        raise HTTPException(403, "Customers only")
    return user


def require_approved(user: dict = Depends(current_user)) -> dict:
    if user["role"] != "admin" and user["status"] != "approved":
        raise HTTPException(403, "Your trade account is waiting for approval")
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
        "turnstileSiteKey": config.TURNSTILE_SITE_KEY or None,
    }


@app.get("/api/auth/nonce")
def auth_nonce(response: Response):
    """One-time nonce for Google sign-in, tied to this browser by a signed cookie."""
    nonce, cookie = security.new_nonce()
    response.set_cookie(config.NONCE_COOKIE, cookie, max_age=600, path="/", httponly=True,
                        secure=config.COOKIE_SECURE, samesite="strict")
    return {"nonce": nonce}


@app.get("/api/me")
def me(user: dict = Depends(current_user)):
    return {"email": user["email"], "role": user["role"], "name": user["name"], "status": user["status"],
            "home": landing(user["role"], user["status"])}


# ───────────── auth ─────────────

class EmailIn(BaseModel):
    email: str = Field(max_length=320)
    turnstile: str = ""


class CodeIn(BaseModel):
    email: str = Field(max_length=320)
    code: str = Field(max_length=12)


class GoogleIn(BaseModel):
    credential: str = Field(max_length=4096)
    turnstile: str = ""


@app.post("/api/auth/start")
def auth_start(body: EmailIn, request: Request):
    """Step 1: tell the browser which method this email must use. Staff never get codes."""
    email = norm_email(body.email)
    if not security.EMAIL_RE.match(email):
        raise HTTPException(400, "Enter a valid email address")
    if is_staff_email(email):
        return {"method": "google"}

    require_human(body.turnstile, request, "login")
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
    return start_session(response, request, email, "customer", provider="email")


@app.post("/api/auth/google")
def auth_google(body: GoogleIn, request: Request, response: Response):
    """Google for everyone. Our Workspace domain -> admin. Anyone else -> customer (needs approval)."""
    if not config.GOOGLE_CLIENT_ID:
        raise HTTPException(503, "Google sign-in is not set up yet")
    too_many(rate_limited(f"gip:{client_ip(request)}", 30, 3600))
    require_human(body.turnstile, request, "login")
    try:
        user = security.verify_google(body.credential)
    except RuntimeError:
        raise HTTPException(502, "Couldn't reach Google. Try again.")
    if not user:
        raise HTTPException(403, "Google couldn't verify that account. Try again.")
    # Replay protection: the token must carry the nonce we issued to this browser, used once.
    if not security.check_nonce(request.cookies.get(config.NONCE_COOKIE, ""), user["nonce"]):
        raise HTTPException(403, "Sign-in expired. Please try again.")
    response.delete_cookie(config.NONCE_COOKIE, path="/", secure=config.COOKIE_SECURE, httponly=True, samesite="strict")
    role = "admin" if user["staff"] else "customer"
    return start_session(response, request, user["email"], role, user["name"], provider="google")


@app.post("/api/auth/logout")
def logout(request: Request, response: Response):
    token = request.cookies.get(config.COOKIE_NAME)
    if token:
        with db.session() as conn:
            conn.execute("DELETE FROM sessions WHERE token_hash = ?", (security.hash_token(token),))
    response.delete_cookie(config.COOKIE_NAME, path="/", secure=config.COOKIE_SECURE, httponly=True, samesite="lax")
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
    return start_session(response, request, email, role, "", provider="dev")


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
            "pending": q("SELECT COUNT(*) FROM users WHERE role = 'customer' AND status = 'pending'"),
            "approved": q("SELECT COUNT(*) FROM users WHERE role = 'customer' AND status = 'approved'"),
        }


@app.get("/api/admin/users")
def admin_users(_: dict = Depends(require_admin)):
    with db.session() as conn:
        rows = conn.execute(
            "SELECT id, email, role, name, status, auth_provider, created_at, last_login_at FROM users ORDER BY COALESCE(last_login_at, created_at) DESC LIMIT 200"
        ).fetchall()
    return [dict(r) for r in rows]


# ───────────── trade applications ─────────────

BUSINESS_TYPES = ("Independent retailer", "Online retailer", "Retail chain", "Distributor or wholesaler",
                  "Marketplace seller", "Other")


class ApplicationIn(BaseModel):
    company_name: str = Field(min_length=2, max_length=120)
    contact_name: str = Field(min_length=2, max_length=80)
    phone: str = Field(min_length=6, max_length=30)
    business_type: str = Field(max_length=40)
    company_number: str = Field(default="", max_length=20)
    vat_number: str = Field(default="", max_length=20)
    website: str = Field(default="", max_length=200)
    address: str = Field(min_length=3, max_length=200)
    city: str = Field(min_length=2, max_length=80)
    postcode: str = Field(min_length=4, max_length=10)
    monthly_volume: str = Field(default="", max_length=40)
    interests: str = Field(default="", max_length=200)
    message: str = Field(default="", max_length=1000)
    turnstile: str = Field(default="", exclude=True)


APP_FIELDS = [f for f in ApplicationIn.model_fields if f != "turnstile"]


@app.exception_handler(RequestValidationError)
async def validation_error(_: Request, exc: RequestValidationError):
    errors = exc.errors()
    field = str(errors[0]["loc"][-1]).replace("_", " ") if errors else "form"
    return JSONResponse({"error": f"Check the {field} field"}, status_code=422)


@app.get("/api/application")
def get_application(user: dict = Depends(require_customer)):
    with db.session() as conn:
        row = conn.execute("SELECT * FROM applications WHERE user_id = ?", (user["id"],)).fetchone()
    return {"status": user["status"], "application": dict(row) if row else None}


@app.post("/api/application")
def submit_application(body: ApplicationIn, request: Request, user: dict = Depends(require_customer)):
    require_human(body.turnstile, request, "application")
    too_many(rate_limited(f"app:{user['id']}", 10, 3600))
    if user["status"] == "approved":
        raise HTTPException(400, "Your account is already approved")
    if body.business_type not in BUSINESS_TYPES:
        raise HTTPException(400, "Choose a business type")
    data = {k: v.strip() for k, v in body.model_dump().items()}
    data["postcode"] = data["postcode"].upper()
    now = int(time.time())
    cols = ", ".join(APP_FIELDS)
    marks = ", ".join("?" for _ in APP_FIELDS)
    updates = ", ".join(f"{c} = excluded.{c}" for c in APP_FIELDS)
    with db.session() as conn:
        conn.execute(
            f"""INSERT INTO applications (user_id, {cols}, submitted_at) VALUES (?, {marks}, ?)
                ON CONFLICT(user_id) DO UPDATE SET {updates}, submitted_at = excluded.submitted_at,
                  reviewed_at = NULL, reviewed_by = '', review_note = ''""",
            (user["id"], *[data[c] for c in APP_FIELDS], now),
        )
        conn.execute("UPDATE users SET status = 'pending', name = CASE WHEN name = '' THEN ? ELSE name END WHERE id = ?",
                     (data["contact_name"], user["id"]))
    mail.notify_new_application(data, user["email"])
    return {"status": "pending"}


@app.get("/api/admin/applications")
def list_applications(status: str = "pending", _: dict = Depends(require_admin)):
    if status not in ("pending", "approved", "rejected", "all"):
        raise HTTPException(400, "Unknown status")
    where = "" if status == "all" else "WHERE u.status = ?"
    with db.session() as conn:
        rows = conn.execute(
            f"""SELECT a.*, u.email, u.status, u.auth_provider FROM applications a JOIN users u ON u.id = a.user_id
                {where} ORDER BY a.submitted_at DESC LIMIT 500""",
            () if status == "all" else (status,),
        ).fetchall()
    return [dict(r) for r in rows]


class ReviewIn(BaseModel):
    decision: str
    note: str = Field(default="", max_length=500)


@app.post("/api/admin/applications/{user_id}/review")
def review_application(user_id: int, body: ReviewIn, admin: dict = Depends(require_admin)):
    if body.decision not in ("approved", "rejected", "pending"):
        raise HTTPException(400, "Unknown decision")
    with db.session() as conn:
        row = conn.execute(
            "SELECT u.email, u.status, a.company_name FROM users u JOIN applications a ON a.user_id = u.id WHERE u.id = ? AND u.role = 'customer'",
            (user_id,),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Application not found")
        conn.execute("UPDATE users SET status = ? WHERE id = ?", (body.decision, user_id))
        conn.execute(
            "UPDATE applications SET reviewed_at = ?, reviewed_by = ?, review_note = ? WHERE user_id = ?",
            (int(time.time()), admin["email"], body.note.strip(), user_id),
        )
    if body.decision == "approved" and row["status"] != "approved":
        mail.notify_approved(row["email"], row["company_name"])
    log.info("application %s %s by %s", user_id, body.decision, admin["email"])
    return {"ok": True, "status": body.decision}


# ───────────── catalogue (approved customers and staff only) ─────────────

@app.get("/api/catalog")
def catalog(_: dict = Depends(require_approved)):
    with db.session() as conn:
        rows = conn.execute(
            """SELECT id, sku, name, category, platform, price_pence, rrp_pence, stock FROM products
               WHERE active = 1 ORDER BY category, name"""
        ).fetchall()
    return [dict(r) for r in rows]
