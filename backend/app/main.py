"""Yott4 API (FastAPI + SQLite).

Who gets in where is decided here, never in the browser:
  staff    = Google account verified by Google as @STAFF_DOMAIN       -> role "admin"
  customer = any other email that proves ownership with an emailed code -> role "customer"
"""
import hashlib
import json
import logging
import re
import time
from datetime import date
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from . import billing, companies, config, db, kyc, mail, security, terms
from .security import is_staff_email, norm_email, rate_limited

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
log = logging.getLogger("yott4")


@asynccontextmanager
async def lifespan(_: FastAPI):
    db.migrate()
    db.cleanup()
    log.info(
        "yott4-api ready (staff domain %s, google %s, mail %s, turnstile %s%s)",
        config.STAFF_DOMAIN,
        "on" if config.GOOGLE_CLIENT_ID else "off",
        "resend" if config.RESEND_API_KEY else "log",
        "on" if config.TURNSTILE_SECRET else "off",
        ", DEV_AUTH" if config.DEV_AUTH else "",
    )
    yield


app = FastAPI(
    title="Yott4 API",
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

def landing(role: str, status: str, terms_version: str = "") -> str:
    """Where a user goes after signing in. Customers reach the portal once approved and the current terms are signed."""
    if role == "admin":
        return "/admin"
    if status != "approved":
        return "/welcome"
    return "/account" if terms_version == terms.VERSION else "/terms"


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
        user = conn.execute("SELECT id, status, terms_version FROM users WHERE email = ?", (email,)).fetchone()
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
    return {"role": role, "status": user["status"], "redirect": landing(role, user["status"], user["terms_version"])}


def current_user(request: Request) -> dict:
    token = request.cookies.get(config.COOKIE_NAME)
    if not token:
        raise HTTPException(401, "Not signed in")
    now = int(time.time())
    token_hash = security.hash_token(token)
    with db.session() as conn:
        row = conn.execute(
            """SELECT u.id, u.email, u.role, u.name, u.status, u.terms_version, s.last_seen_at FROM sessions s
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
    if user["role"] != "admin" and user["terms_version"] != terms.VERSION:
        raise HTTPException(403, "Please sign our wholesale terms to continue")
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
        "companyLookup": companies.enabled(),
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
            "home": landing(user["role"], user["status"], user["terms_version"])}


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
    code = security.clean_code(body.code)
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
            "newMessages": q("SELECT COUNT(*) FROM messages WHERE status = 'new'"),
            "pendingOrders": q("SELECT COUNT(*) FROM orders WHERE status = 'pending'"),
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
    business_form: str = Field(max_length=20)
    country: str = Field(default="Italy", min_length=2, max_length=60)
    company_name: str = Field(min_length=2, max_length=120)
    contact_name: str = Field(min_length=2, max_length=80)
    job_title: str = Field(min_length=2, max_length=60)
    phone: str = Field(min_length=6, max_length=30)
    business_type: str = Field(max_length=40)
    company_number: str = Field(default="", max_length=20)
    vat_number: str = Field(default="", max_length=20)
    sdi_code: str = Field(default="", max_length=120)  # Italian e-invoicing: codice destinatario SDI or PEC address
    website: str = Field(default="", max_length=200)
    address: str = Field(min_length=3, max_length=200)
    city: str = Field(min_length=2, max_length=80)
    postcode: str = Field(min_length=2, max_length=12)
    monthly_volume: str = Field(default="", max_length=40)
    interests: str = Field(default="", max_length=200)
    message: str = Field(default="", max_length=1000)
    declared: bool = Field(default=False, exclude=True)
    turnstile: str = Field(default="", exclude=True)


APP_FIELDS = [f for f in ApplicationIn.model_fields if f not in ("turnstile", "declared")]
SDI_CODE = re.compile(r"^[A-Z0-9]{7}$")
DOC_COLS = "id, kind, filename, mime, size, uploaded_at"


def _docs(conn, user_id: int) -> list[dict]:
    return [dict(r) for r in conn.execute(
        f"SELECT {DOC_COLS} FROM kyc_documents WHERE user_id = ? AND replaced_at IS NULL ORDER BY uploaded_at", (user_id,))]


@app.exception_handler(RequestValidationError)
async def validation_error(_: Request, exc: RequestValidationError):
    errors = exc.errors()
    field = str(errors[0]["loc"][-1]).replace("_", " ") if errors else "form"
    return JSONResponse({"error": f"Check the {field} field"}, status_code=422)


@app.get("/api/application")
def get_application(user: dict = Depends(require_customer)):
    with db.session() as conn:
        row = conn.execute("SELECT * FROM applications WHERE user_id = ?", (user["id"],)).fetchone()
        docs = _docs(conn, user["id"])
    return {"status": user["status"], "application": dict(row) if row else None, "documents": docs,
            "rules": kyc.public_rules(), "home": landing(user["role"], user["status"], user["terms_version"])}


@app.post("/api/application")
def submit_application(body: ApplicationIn, request: Request, user: dict = Depends(require_customer)):
    require_human(body.turnstile, request, "application")
    too_many(rate_limited(f"app:{user['id']}", 10, 3600))
    if user["status"] == "approved":
        raise HTTPException(400, "Your account is already approved")
    if body.business_type not in BUSINESS_TYPES:
        raise HTTPException(400, "Choose a business type")
    if body.business_form not in kyc.FORMS:
        raise HTTPException(400, "Choose how your business is registered")
    if not body.declared:
        raise HTTPException(400, "Please confirm the declaration at the end of the form")
    data = {k: v.strip() for k, v in body.model_dump().items()}
    data["postcode"] = data["postcode"].upper()
    form = data["business_form"]
    rule = kyc.FORMS[form]
    cc = companies.country_code(data["country"])
    if rule["country"] == "IT":
        data["country"], cc = "Italy", "IT"
    elif rule["country"] == "EU":
        if not cc or cc == "IT":
            raise HTTPException(400, "Choose the EU country your business is registered in. For an Italian business, "
                                     "choose an Italian business type above")
        data["country"] = companies.EU[cc]
    elif cc:
        raise HTTPException(400, "For a business registered in the EU, choose an Italian or EU business type above")
    register = None
    if rule["vat_required"]:
        data["vat_number"] = companies.clean_number(data["vat_number"], cc)
        vcc, vnum = companies.split(data["vat_number"], cc)
        if not vnum:
            raise HTTPException(400, "Enter your Partita IVA" if cc == "IT" else "Enter your VAT number")
        if vcc != cc:
            raise HTTPException(400, f"Your VAT number should start with {cc}, the country your business is registered in")
        problem = companies.check_format(vcc, vnum)
        if problem:
            raise HTTPException(400, problem)
        if companies.enabled():
            # Checked again here, never trusted from the browser. If VIES is down, we still accept the
            # application and staff check the number by hand (the admin panel links to VIES).
            try:
                register = companies.lookup(data["vat_number"], cc)
            except companies.LookupError as exc:
                if exc.status in (400, 404) or (exc.status == 409 and rule["country"] != "IT"):
                    raise HTTPException(400, exc.message)
                if exc.status == 409:
                    # A real-looking Partita IVA that isn't on VIES: accept it, keep the name from the form,
                    # and flag it so staff check it on the Agenzia delle Entrate service.
                    register = {"number": data["vat_number"], "vies": False, "source": "manual check needed",
                                "checked_at": int(time.time())}
                    log.info("Partita IVA %s not on VIES, manual check needed", data["vat_number"])
                else:
                    log.warning("VIES check skipped for %s: %s", data["vat_number"], exc.message)
            if register and register.get("name"):
                data["company_name"] = register["name"]
    elif data["vat_number"]:
        data["vat_number"] = " ".join(data["vat_number"].split()).upper()
    if cc == "IT":
        code = data["sdi_code"].replace(" ", "")
        if SDI_CODE.match(code.upper()):
            data["sdi_code"] = code.upper()
        elif security.EMAIL_RE.match(code.lower()):
            data["sdi_code"] = code.lower()
        else:
            raise HTTPException(400, "Enter your 7-character SDI code (codice destinatario) or your PEC address, "
                                     "so we can send you electronic invoices")
    else:
        data["sdi_code"] = ""
    if rule["number_required"] and not data["company_number"]:
        raise HTTPException(400, f"Enter your {rule['number_label'].lower()}")
    if rule["country"] == "IT":
        data["company_number"] = ""
    with db.session() as conn:
        kinds = {d["kind"] for d in _docs(conn, user["id"])}
    data["register_json"] = json.dumps(register) if register else ""
    gaps = kyc.missing(form, bool(data["vat_number"]), kinds)
    if gaps:
        raise HTTPException(400, "Please upload: " + ", ".join(gaps))
    now = int(time.time())
    cols = ", ".join(APP_FIELDS)
    marks = ", ".join("?" for _ in APP_FIELDS)
    updates = ", ".join(f"{c} = excluded.{c}" for c in APP_FIELDS)
    with db.session() as conn:
        conn.execute(
            f"""INSERT INTO applications (user_id, {cols}, submitted_at, declared_at) VALUES (?, {marks}, ?, ?)
                ON CONFLICT(user_id) DO UPDATE SET {updates}, submitted_at = excluded.submitted_at,
                  declared_at = excluded.declared_at, reviewed_at = NULL, reviewed_by = '', review_note = ''""",
            (user["id"], *[data[c] for c in APP_FIELDS], now, now),
        )
        conn.execute(
            "UPDATE applications SET register_json = ? WHERE user_id = ?", (data["register_json"], user["id"]),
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
            f"""SELECT a.*, u.email, u.status, u.auth_provider, u.terms_version FROM applications a JOIN users u ON u.id = a.user_id
                {where} ORDER BY a.submitted_at DESC LIMIT 500""",
            () if status == "all" else (status,),
        ).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            d["documents"] = _docs(conn, d["user_id"])
            d["missing"] = kyc.missing(d["business_form"], bool(d["vat_number"]), {x["kind"] for x in d["documents"]}) \
                if d["business_form"] in kyc.FORMS else []
            sig = conn.execute("SELECT id, terms_version, signer_name, signer_title, signed_at FROM agreements WHERE user_id = ? "
                               "ORDER BY signed_at DESC LIMIT 1", (d["user_id"],)).fetchone()
            d["agreement"] = dict(sig) if sig else None
            d["form_label"] = kyc.FORMS.get(d["business_form"], {}).get("label", "Not given (older application)")
            d["register"] = json.loads(d.pop("register_json") or "null")
            out.append(d)
    return out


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


@app.get("/api/company-lookup/{number}")
def company_lookup(number: str, request: Request, country: str = "IT", user: dict = Depends(require_customer)):
    """Checks an EU VAT number (Partita IVA for Italy) on VIES and fills in the registered name and address."""
    too_many(rate_limited(f"vies:{user['id']}", 30, 3600), rate_limited(f"viesip:{client_ip(request)}", 60, 3600))
    try:
        r = companies.lookup(number, companies.country_code(country) or "IT")
    except companies.LookupError as exc:
        raise HTTPException(exc.status, exc.message)
    return {k: r[k] for k in ("number", "country_code", "name", "status", "address", "checked_at", "source")}


# ───────────── due diligence documents ─────────────
# Sent as the raw file body (no multipart parsing). nginx allows 11 MB on this one path only.

@app.post("/api/application/documents")
async def upload_document(kind: str, request: Request, user: dict = Depends(require_customer)):
    if kind not in kyc.DOCS:
        raise HTTPException(400, "Unknown document type")
    if user["status"] == "approved":
        raise HTTPException(400, "Your account is already approved. Email us to update your documents.")
    too_many(rate_limited(f"up:{user['id']}", 30, 3600), rate_limited(f"upip:{client_ip(request)}", 60, 3600))
    if int(request.headers.get("content-length") or 0) > kyc.MAX_BYTES:
        raise HTTPException(413, "That file is over 10 MB. Try a smaller scan or photo.")
    data = await request.body()
    if not data:
        raise HTTPException(400, "That file is empty")
    if len(data) > kyc.MAX_BYTES:
        raise HTTPException(413, "That file is over 10 MB. Try a smaller scan or photo.")
    mime = kyc.sniff(data)
    if not mime:
        raise HTTPException(415, "Upload a PDF, JPG or PNG file")
    from urllib.parse import unquote
    name = re.sub(r"[^\w.\- ()]+", "_", unquote(request.headers.get("x-filename", "document")))[:120] or "document"
    now = int(time.time())
    with db.session() as conn:
        active = conn.execute("SELECT id FROM kyc_documents WHERE user_id = ? AND kind = ? AND replaced_at IS NULL ORDER BY uploaded_at",
                              (user["id"], kind)).fetchall()
        if len(active) >= kyc.MAX_FILES_PER_KIND:
            raise HTTPException(400, f"You can upload up to {kyc.MAX_FILES_PER_KIND} files for each document. Remove one first.")
        cur = conn.execute(
            "INSERT INTO kyc_documents (user_id, kind, filename, mime, size, sha256, data, uploaded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (user["id"], kind, name, mime, len(data), hashlib.sha256(data).hexdigest(), data, now))
        doc = conn.execute(f"SELECT {DOC_COLS} FROM kyc_documents WHERE id = ?", (cur.lastrowid,)).fetchone()
    log.info("document %s uploaded by user %s (%s, %d bytes)", kind, user["id"], mime, len(data))
    return dict(doc)


@app.post("/api/application/documents/{doc_id}/remove")
def remove_document(doc_id: int, user: dict = Depends(require_customer)):
    if user["status"] == "approved":
        raise HTTPException(400, "Your account is already approved. Email us to update your documents.")
    with db.session() as conn:
        # Kept on file (marked replaced), so what we checked at approval time can always be shown.
        n = conn.execute("UPDATE kyc_documents SET replaced_at = ? WHERE id = ? AND user_id = ? AND replaced_at IS NULL",
                         (int(time.time()), doc_id, user["id"])).rowcount
    if not n:
        raise HTTPException(404, "Document not found")
    return {"ok": True}


@app.get("/api/documents/kyc/{doc_id}")
def view_document(doc_id: int, request: Request):
    user = _doc_user(request)
    if not user:
        return _html(SIGN_IN_PAGE, 401)
    with db.session() as conn:
        row = conn.execute("SELECT user_id, filename, mime, data FROM kyc_documents WHERE id = ?", (doc_id,)).fetchone()
    if not row or (user["role"] != "admin" and row["user_id"] != user["id"]):
        raise HTTPException(404, "Document not found")
    if user["role"] == "admin":
        log.info("document %s viewed by %s", doc_id, user["email"])
    # ASCII fallback for old clients plus an RFC 5987 UTF-8 name, so non Latin-1 names never break the header.
    import unicodedata
    from urllib.parse import quote
    name = row["filename"] or "document"
    plain = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    fallback = re.sub(r"[^A-Za-z0-9._ ()-]", "_", plain).strip() or "document"
    return Response(row["data"], media_type=row["mime"], headers={
        "Content-Disposition": f"inline; filename=\"{fallback}\"; filename*=UTF-8''{quote(name, safe='')}",
        "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
        "Cache-Control": "private, no-store",
    })


# ───────────── wholesale terms (approved customers sign before using the portal) ─────────────

class SignIn(BaseModel):
    version: str = Field(max_length=20)
    name: str = Field(min_length=2, max_length=80)
    title: str = Field(min_length=2, max_length=60)
    agree: bool = False
    specific_approval: bool = False  # separate art. 1341/1342 c.c. approval of the onerous clauses


def _approved_customer(user: dict = Depends(require_customer)) -> dict:
    if user["status"] != "approved":
        raise HTTPException(403, "Your trade account is waiting for approval")
    return user


@app.get("/api/terms")
def get_terms(user: dict = Depends(_approved_customer)):
    with db.session() as conn:
        s = billing.load_settings(conn)
        app_row = conn.execute("SELECT company_name, contact_name, job_title FROM applications WHERE user_id = ?",
                               (user["id"],)).fetchone()
        signed = [dict(r) for r in conn.execute(
            "SELECT id, terms_version, signer_name, signed_at FROM agreements WHERE user_id = ? ORDER BY signed_at DESC", (user["id"],))]
    return {**terms.as_json(s), "company": app_row["company_name"] if app_row else "",
            "name": app_row["contact_name"] if app_row else user["name"], "title": app_row["job_title"] if app_row else "",
            "signed": user["terms_version"] == terms.VERSION, "agreements": signed}


@app.post("/api/terms/sign")
def sign_terms(body: SignIn, request: Request, user: dict = Depends(_approved_customer)):
    too_many(rate_limited(f"sign:{user['id']}", 10, 3600))
    if body.version != terms.VERSION:
        raise HTTPException(409, "Our terms were just updated. Please read the new version and sign again.")
    if not body.agree:
        raise HTTPException(400, "Tick the box to confirm you agree and are authorised to sign")
    if not body.specific_approval:
        raise HTTPException(400, "Tick the second box to specifically approve the clauses listed under articles 1341 and 1342 of the Civil Code")
    now = int(time.time())
    with db.session() as conn:
        s = billing.load_settings(conn)
        app_row = conn.execute("SELECT company_name FROM applications WHERE user_id = ?", (user["id"],)).fetchone()
        company = app_row["company_name"] if app_row else user["email"]
        sig = {"company": company, "name": body.name.strip(), "title": body.title.strip(), "email": user["email"],
               "signed_at": now, "ip": client_ip(request), "user_agent": request.headers.get("user-agent", "")[:300],
               "sha256": terms.fingerprint(s), "specific_approval_at": int(time.time())}
        doc = terms.render_signed(s, sig)
        cur = conn.execute(
            """INSERT INTO agreements (user_id, terms_version, terms_sha256, document_html, company_name, signer_name, signer_title,
               signer_email, signed_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (user["id"], terms.VERSION, sig["sha256"], doc, company, sig["name"], sig["title"], user["email"], now,
             sig["ip"], sig["user_agent"]))
        conn.execute("UPDATE users SET terms_version = ? WHERE id = ?", (terms.VERSION, user["id"]))
    log.info("terms %s signed by user %s", terms.VERSION, user["id"])
    mail.terms_signed(user["email"], company, sig["name"], cur.lastrowid)
    return {"ok": True, "redirect": "/account", "agreement": cur.lastrowid}


@app.get("/api/documents/agreement/{agreement_id}")
def agreement_document(agreement_id: int, request: Request):
    user = _doc_user(request)
    if not user:
        return _html(SIGN_IN_PAGE, 401)
    with db.session() as conn:
        row = conn.execute("SELECT user_id, document_html FROM agreements WHERE id = ?", (agreement_id,)).fetchone()
    if not row or (user["role"] != "admin" and row["user_id"] != user["id"]):
        raise HTTPException(404, "Agreement not found")
    return _html(row["document_html"])


# ───────────── catalogue (approved customers and staff only) ─────────────
# Customers see SRP (our selling price). WSP (cost_pence, our buying price) never leaves the admin API.

@app.get("/api/catalog")
def catalog(_: dict = Depends(require_approved)):
    with db.session() as conn:
        rows = conn.execute(
            """SELECT id, sku, name, platform, region, lead_time, price_pence, stock FROM products
               WHERE active = 1 ORDER BY platform, name"""
        ).fetchall()
    return [dict(r) for r in rows]


# ───────────── wholesale table (staff only) ─────────────

class ProductIn(BaseModel):
    sku: str = Field(default="", max_length=40, pattern=r"^$|^[A-Za-z0-9][A-Za-z0-9._/-]*$")
    name: str = Field(min_length=2, max_length=160)
    platform: str = Field(default="", max_length=40)
    region: str = Field(default="", max_length=40)
    cost_pence: int | None = Field(default=None, ge=0, le=10_000_000)  # WSP
    price_pence: int = Field(ge=0, le=10_000_000)                      # SRP
    stock: int = Field(default=0, ge=0, le=1_000_000)
    lead_time: str = Field(default="", max_length=60)
    active: bool = True


PRODUCT_FIELDS = ("sku", "name", "platform", "region", "cost_pence", "price_pence", "stock", "lead_time", "active")


def _clean(p: ProductIn) -> dict:
    d = p.model_dump()
    for k in ("sku", "name", "platform", "region", "lead_time"):
        d[k] = " ".join(d[k].split())
    d["sku"] = d["sku"].upper()
    d["active"] = int(d["active"])
    return d


def _new_sku(conn) -> str:
    n = conn.execute("SELECT COALESCE(MAX(id), 0) + 1 FROM products").fetchone()[0]
    while conn.execute("SELECT 1 FROM products WHERE sku = ?", (f"Y4-{n:05d}",)).fetchone():
        n += 1
    return f"Y4-{n:05d}"


def _insert(conn, d: dict, now: int) -> int:
    d = d | {"sku": d["sku"] or _new_sku(conn)}
    cur = conn.execute(
        f"INSERT INTO products ({', '.join(PRODUCT_FIELDS)}, updated_at) VALUES ({', '.join('?' * len(PRODUCT_FIELDS))}, ?)",
        (*[d[k] for k in PRODUCT_FIELDS], now),
    )
    return cur.lastrowid


@app.get("/api/admin/products")
def admin_products(_: dict = Depends(require_admin)):
    with db.session() as conn:
        rows = conn.execute(f"SELECT id, {', '.join(PRODUCT_FIELDS)}, updated_at FROM products ORDER BY platform, name").fetchall()
    return [dict(r) | {"active": bool(r["active"])} for r in rows]


@app.post("/api/admin/products")
def create_product(body: ProductIn, admin: dict = Depends(require_admin)):
    d = _clean(body)
    with db.session() as conn:
        if d["sku"] and conn.execute("SELECT 1 FROM products WHERE sku = ?", (d["sku"],)).fetchone():
            raise HTTPException(409, f"SKU {d['sku']} is already in the table")
        new_id = _insert(conn, d, int(time.time()))
    log.info("product %s created by %s", d["name"], admin["email"])
    return {"ok": True, "id": new_id}


@app.post("/api/admin/products/import")
def import_products(body: list[ProductIn], admin: dict = Depends(require_admin)):
    """Bulk add or update (matched by SKU; rows without a SKU are added as new products)."""
    if not body or len(body) > 5000:
        raise HTTPException(400, "Send between 1 and 5000 products")
    now, added, updated = int(time.time()), 0, 0
    sets = ", ".join(f"{k} = ?" for k in PRODUCT_FIELDS[1:])
    with db.session() as conn:
        for p in body:
            d = _clean(p)
            if d["sku"] and conn.execute("SELECT 1 FROM products WHERE sku = ?", (d["sku"],)).fetchone():
                conn.execute(f"UPDATE products SET {sets}, updated_at = ? WHERE sku = ?",
                             (*[d[k] for k in PRODUCT_FIELDS[1:]], now, d["sku"]))
                updated += 1
            else:
                _insert(conn, d, now)
                added += 1
    log.info("product import by %s: %s added, %s updated", admin["email"], added, updated)
    return {"ok": True, "added": added, "updated": updated}


@app.post("/api/admin/products/{product_id}")
def update_product(product_id: int, body: ProductIn, admin: dict = Depends(require_admin)):
    d = _clean(body)
    with db.session() as conn:
        row = conn.execute("SELECT sku FROM products WHERE id = ?", (product_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Product not found")
        d["sku"] = d["sku"] or row["sku"]
        if conn.execute("SELECT 1 FROM products WHERE sku = ? AND id != ?", (d["sku"], product_id)).fetchone():
            raise HTTPException(409, f"SKU {d['sku']} is already used by another product")
        conn.execute(f"UPDATE products SET {', '.join(f'{k} = ?' for k in PRODUCT_FIELDS)}, updated_at = ? WHERE id = ?",
                     (*[d[k] for k in PRODUCT_FIELDS], int(time.time()), product_id))
    log.info("product %s updated by %s", d["sku"], admin["email"])
    return {"ok": True}


@app.post("/api/admin/products/{product_id}/delete")
def delete_product(product_id: int, admin: dict = Depends(require_admin)):
    with db.session() as conn:
        row = conn.execute("SELECT sku FROM products WHERE id = ?", (product_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Product not found")
        conn.execute("DELETE FROM products WHERE id = ?", (product_id,))
    log.info("product %s deleted by %s", row["sku"], admin["email"])
    return {"ok": True}


# ───────────── pre-orders ─────────────
# Prices are always taken from the database, never from the browser.

ORDER_STATUSES = ("pending", "confirmed", "shipped", "delivered", "cancelled")


class OrderLineIn(BaseModel):
    product_id: int
    qty: int = Field(ge=1, le=100_000)


class OrderIn(BaseModel):
    items: list[OrderLineIn] = Field(min_length=1, max_length=200)
    note: str = Field(default="", max_length=1000)


def order_ref(order_id: int) -> str:
    return f"PO-{order_id:05d}"


def _load_orders(conn, where: str, args: tuple, staff: bool) -> list[dict]:
    orders = [dict(r) for r in conn.execute(
        f"""SELECT o.*, u.email, COALESCE(a.company_name, '') AS company, COALESCE(a.contact_name, u.name) AS contact,
                   COALESCE(a.phone, '') AS phone
            FROM orders o JOIN users u ON u.id = o.user_id LEFT JOIN applications a ON a.user_id = o.user_id
            {where} ORDER BY o.created_at DESC LIMIT 500""", args)]
    if not orders:
        return []
    ids = [o["id"] for o in orders]
    items: dict[int, list] = {}
    cols = "order_id, product_id, sku, name, platform, region, lead_time, unit_pence, qty" + (", cost_pence" if staff else "")
    for r in conn.execute(f"SELECT {cols} FROM order_items WHERE order_id IN ({','.join('?' * len(ids))}) ORDER BY id", ids):
        items.setdefault(r["order_id"], []).append(dict(r))
    invs = {r["order_id"]: dict(r) for r in conn.execute(
        f"""SELECT order_id, number, status, gross_pence FROM invoices WHERE kind = 'invoice' AND status != 'credited'
            AND order_id IN ({','.join('?' * len(ids))})""", ids)}
    for o in orders:
        o["ref"] = order_ref(o["id"])
        o["invoice"] = invs.get(o["id"])
        o["items"] = items.get(o["id"], [])
        if not staff:
            for k in ("staff_note", "updated_by", "email", "phone"):
                o.pop(k, None)
    return orders


@app.post("/api/orders")
def place_order(body: OrderIn, user: dict = Depends(require_approved)):
    if user["role"] != "customer":
        raise HTTPException(403, "Only trade customers can place orders")
    too_many(rate_limited(f"order:{user['id']}", 20, 3600))
    qty: dict[int, int] = {}
    for line in body.items:
        qty[line.product_id] = qty.get(line.product_id, 0) + line.qty
    now = int(time.time())
    with db.session() as conn:
        ids = list(qty)
        rows = {r["id"]: r for r in conn.execute(
            f"SELECT * FROM products WHERE active = 1 AND id IN ({','.join('?' * len(ids))})", ids)}
        missing = [i for i in ids if i not in rows]
        if missing:
            raise HTTPException(409, "Some products in your cart are no longer available. Refresh the page and check your cart.")
        total = sum(rows[i]["price_pence"] * q for i, q in qty.items())
        cur = conn.execute(
            "INSERT INTO orders (user_id, note, total_pence, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
            (user["id"], body.note.strip(), total, now, now),
        )
        order_id = cur.lastrowid
        for i, q in qty.items():
            p = rows[i]
            conn.execute(
                """INSERT INTO order_items (order_id, product_id, sku, name, platform, region, lead_time, unit_pence, cost_pence, qty)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (order_id, i, p["sku"], p["name"], p["platform"], p["region"], p["lead_time"], p["price_pence"], p["cost_pence"], q),
            )
        order = _load_orders(conn, "WHERE o.id = ?", (order_id,), staff=False)[0]
    log.info("order %s placed by %s (%s lines, %s pence)", order_ref(order_id), user["email"], len(qty), total)
    mail.notify_new_order(order, user["email"])
    mail.order_received(order, user["email"])
    return order


@app.get("/api/orders")
def my_orders(user: dict = Depends(require_approved)):
    with db.session() as conn:
        return _load_orders(conn, "WHERE o.user_id = ?", (user["id"],), staff=False)


@app.get("/api/admin/orders")
def admin_orders(status: str = "pending", _: dict = Depends(require_admin)):
    if status not in (*ORDER_STATUSES, "open", "all"):
        raise HTTPException(400, "Unknown status")
    where, args = {
        "all": ("", ()),
        "open": ("WHERE o.status IN ('pending', 'confirmed', 'shipped')", ()),
    }.get(status, ("WHERE o.status = ?", (status,)))
    with db.session() as conn:
        return _with_default_treatment(conn, _load_orders(conn, where, args, staff=True))


class OrderUpdateIn(BaseModel):
    status: str
    staff_note: str = Field(default="", max_length=1000)


@app.post("/api/admin/orders/{order_id}")
def update_order(order_id: int, body: OrderUpdateIn, admin: dict = Depends(require_admin)):
    if body.status not in ORDER_STATUSES:
        raise HTTPException(400, "Unknown status")
    with db.session() as conn:
        row = conn.execute("SELECT status FROM orders WHERE id = ?", (order_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Order not found")
        conn.execute("UPDATE orders SET status = ?, staff_note = ?, updated_at = ?, updated_by = ? WHERE id = ?",
                     (body.status, body.staff_note.strip(), int(time.time()), admin["email"], order_id))
        order = _load_orders(conn, "WHERE o.id = ?", (order_id,), staff=True)[0]
    if body.status != row["status"] and body.status in ("confirmed", "shipped", "delivered", "cancelled"):
        mail.order_status(order)
    log.info("order %s set to %s by %s", order_ref(order_id), body.status, admin["email"])
    return {"ok": True}


# ───────────── website quote requests ─────────────

NEEDS = ("Wholesale purchasing", "Storage", "Fast shipping / dropshipping", "All of it")


class ContactIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    email: str = Field(min_length=5, max_length=254)
    company: str = Field(default="", max_length=120)
    need: str = Field(max_length=40)
    body: str = Field(default="", max_length=4000)
    website: str = Field(default="", max_length=200)  # honeypot: people never see it, bots fill it in
    turnstile: str = Field(default="", max_length=2048)


@app.post("/api/contact")
def contact(body: ContactIn, request: Request):
    ip = client_ip(request)
    too_many(rate_limited(f"contact-ip:{ip}", 5, 3600))
    require_human(body.turnstile, request, "contact")
    email = norm_email(body.email)
    if not security.EMAIL_RE.match(email):
        raise HTTPException(400, "Enter a valid email address")
    if body.need not in NEEDS:
        raise HTTPException(400, "Choose what you need")
    if body.website:
        log.info("contact honeypot hit from %s", ip)
        return {"ok": True}
    too_many(rate_limited(f"contact-email:{email}", 3, 3600))
    msg = {"name": " ".join(body.name.split()), "email": email, "company": " ".join(body.company.split()),
           "need": body.need, "body": body.body.strip()}
    with db.session() as conn:
        conn.execute(
            "INSERT INTO messages (name, email, company, need, body, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            (msg["name"], email, msg["company"], msg["need"], msg["body"], int(time.time())),
        )
    mail.notify_contact(msg)
    return {"ok": True}


@app.get("/api/admin/messages")
def admin_messages(status: str = "inbox", _: dict = Depends(require_admin)):
    where = {"inbox": "status != 'archived'", "new": "status = 'new'", "archived": "status = 'archived'", "all": "1"}.get(status)
    if not where:
        raise HTTPException(400, "Unknown status")
    with db.session() as conn:
        rows = conn.execute(f"SELECT * FROM messages WHERE {where} ORDER BY created_at DESC LIMIT 500").fetchall()
    return [dict(r) for r in rows]


class MessageStatusIn(BaseModel):
    status: str


@app.post("/api/admin/messages/{message_id}")
def set_message_status(message_id: int, body: MessageStatusIn, admin: dict = Depends(require_admin)):
    if body.status not in ("new", "read", "archived"):
        raise HTTPException(400, "Unknown status")
    with db.session() as conn:
        cur = conn.execute("UPDATE messages SET status = ?, handled_by = ?, handled_at = ? WHERE id = ?",
                           (body.status, admin["email"], int(time.time()), message_id))
        if not cur.rowcount:
            raise HTTPException(404, "Message not found")
    return {"ok": True}


# ───────────── business settings (staff only, audited) ─────────────

@app.get("/api/admin/settings")
def get_settings(_: dict = Depends(require_admin)):
    with db.session() as conn:
        s = billing.load_settings(conn)
        audit = [dict(r) | {"old_value": billing.mask(r["key"], r["old_value"]), "new_value": billing.mask(r["key"], r["new_value"])}
                 for r in conn.execute("SELECT key, old_value, new_value, changed_at, changed_by FROM settings_audit ORDER BY id DESC LIMIT 30")]
    return {"values": s, "vatRegistered": billing.vat_registered(s), "bankReady": billing.bank_ready(s), "audit": audit}


class SettingsIn(BaseModel):
    values: dict[str, str] = Field(max_length=40)


@app.post("/api/admin/settings")
def save_settings(body: SettingsIn, admin: dict = Depends(require_admin)):
    cleaned = {}
    for k, v in body.values.items():
        try:
            cleaned[k] = billing.clean_setting(k, v)
        except ValueError as e:
            raise HTTPException(400, str(e))
    if not cleaned.get("legal_name", "x") or not cleaned.get("address", "x"):
        raise HTTPException(400, "Legal name and registered office are required on invoices")
    now, changed = int(time.time()), []
    with db.session() as conn:
        old = billing.load_settings(conn)
        for k, v in cleaned.items():
            if v == old[k]:
                continue
            conn.execute("""INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
                            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at,
                            updated_by = excluded.updated_by""", (k, v, now, admin["email"]))
            conn.execute("INSERT INTO settings_audit (key, old_value, new_value, changed_at, changed_by) VALUES (?, ?, ?, ?, ?)",
                         (k, old[k], v, now, admin["email"]))
            changed.append(k)
    if changed:
        log.info("settings changed by %s: %s", admin["email"], ", ".join(changed))
    bank_changed = [k for k in changed if k in billing.BANK_KEYS]
    if bank_changed:
        # Payment-diversion fraud usually starts with changed bank details: always tell the team.
        mail.bank_details_changed(admin["email"], [(k, billing.mask(k, cleaned[k])) for k in bank_changed])
    return get_settings(admin)


# ───────────── invoices, credit notes and pro formas ─────────────

def _buyer(conn, user_id: int) -> dict:
    r = conn.execute(
        """SELECT u.email, u.name, a.company_name, a.contact_name, a.address, a.city, a.postcode, a.vat_number, a.company_number, a.country, a.sdi_code
           FROM users u LEFT JOIN applications a ON a.user_id = u.id WHERE u.id = ?""", (user_id,)).fetchone()
    pc = (r["postcode"] or "").strip()
    return {
        "company": r["company_name"] or "", "contact": r["contact_name"] or r["name"] or "", "email": r["email"],
        "address": "\n".join(x for x in (r["address"], r["city"], pc) if x),
        "country": r["country"] or "",
        "vat_number": r["vat_number"] or "", "company_number": r["company_number"] or "", "sdi_code": r["sdi_code"] or "",
    }


def _order_lines(conn, order_id: int) -> list[dict]:
    return [dict(r) for r in conn.execute(
        "SELECT sku, name, platform, region, unit_pence, qty FROM order_items WHERE order_id = ? ORDER BY id", (order_id,))]


INVOICE_SELECT = """SELECT i.*, c.number AS credits_number, u.email AS customer_email
                    FROM invoices i LEFT JOIN invoices c ON c.id = i.credits_invoice_id LEFT JOIN users u ON u.id = i.user_id"""


def _invoice_row(r) -> dict:
    b = json.loads(r["buyer_json"])
    return {k: r[k] for k in ("id", "kind", "number", "order_id", "issue_date", "supply_date", "due_date", "vat_treatment",
                              "vat_rate_bp", "net_pence", "vat_pence", "gross_pence", "status", "paid_date", "reason",
                              "credits_number", "created_by")} | {
        "customer": b.get("company") or b.get("contact") or b.get("email"), "email": b.get("email"),
        "order_ref": order_ref(r["order_id"]) if r["order_id"] else ""}


def _check_period(frm: str, to: str) -> tuple[str, str]:
    try:
        a, b = date.fromisoformat(frm), date.fromisoformat(to)
    except ValueError:
        raise HTTPException(400, "Dates must look like 2026-01-31")
    if a > b or (b - a).days > 3700:
        raise HTTPException(400, "Choose a period of up to 10 years, start before end")
    return a.isoformat(), b.isoformat()


@app.get("/api/admin/invoices")
def admin_invoices(frm: str = "", to: str = "", _: dict = Depends(require_admin)):
    where, args = "", ()
    if frm or to:
        where, args = "WHERE i.supply_date BETWEEN ? AND ?", _check_period(frm, to)
    with db.session() as conn:
        rows = conn.execute(f"{INVOICE_SELECT} {where} ORDER BY i.issue_date DESC, i.id DESC LIMIT 2000", args).fetchall()
        s = billing.load_settings(conn)
    return {"items": [_invoice_row(r) for r in rows], "summary": billing.vat_summary(rows),
            "vatRegistered": billing.vat_registered(s), "bankReady": billing.bank_ready(s)}


class IssueIn(BaseModel):
    treatment: str = "standard"
    supply_date: str = ""


@app.post("/api/admin/orders/{order_id}/invoice")
def issue_invoice(order_id: int, body: IssueIn, admin: dict = Depends(require_admin)):
    with db.session() as conn:
        s = billing.load_settings(conn)
        o = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
        if not o:
            raise HTTPException(404, "Order not found")
        if o["status"] in ("pending", "cancelled"):
            raise HTTPException(400, "Confirm the order before invoicing it")
        if conn.execute("SELECT 1 FROM invoices WHERE order_id = ? AND kind = 'invoice' AND status != 'credited'", (order_id,)).fetchone():
            raise HTTPException(409, "This order already has an invoice. Issue a credit note first to re-invoice it")
        treatment = body.treatment if billing.vat_registered(s) else "none"
        if treatment not in billing.TREATMENTS or (treatment == "none" and billing.vat_registered(s)):
            raise HTTPException(400, "Choose IVA at 22%, reverse charge (Italian reseller) or not taxable (EU or export sale)")
        buyer = _buyer(conn, o["user_id"])
        cc = companies.country_code(buyer["country"])
        italian = cc == "IT" or not buyer["country"].strip()
        if treatment == "zero" and italian:
            raise HTTPException(400, "Sales to Italian customers carry IVA at 22% or reverse charge. Not taxable is only for EU and export sales")
        if treatment == "zero" and cc and not buyer["vat_number"]:
            raise HTTPException(400, "An EU sale without IVA needs the customer's VIES-valid VAT number on their account")
        if treatment == "reverse" and not (cc == "IT" and buyer["vat_number"]):
            raise HTTPException(400, "Reverse charge (art. 17 c.6) is only for Italian resellers with a Partita IVA on their account")
        if treatment == "zero" and cc and cc != "IT":
            # The number was checked when the customer applied: check it again now, and keep the answer as evidence.
            try:
                vies = companies.lookup(buyer["vat_number"], cc)
            except companies.LookupError as exc:
                if exc.status in (400, 404):
                    raise HTTPException(400, f"The customer's VAT number {buyer['vat_number']} is no longer valid on VIES, "
                                             "invoice with IVA at 22% instead")
                raise HTTPException(503, "The EU VAT register (VIES) isn't answering, so we can't confirm the customer's "
                                         "VAT number. Try again in a few minutes")
            if vies["country_code"] != cc:
                raise HTTPException(400, f"The customer's VAT number is registered in {companies.EU.get(vies['country_code'], vies['country_code'])}, "
                                         f"not {buyer['country']}. Check their account before invoicing without IVA")
            buyer["vies"] = {"number": vies["number"], "name": vies["name"], "checked_at": vies["checked_at"], "source": vies["source"]}
        issue = billing.today()
        supply = body.supply_date or issue
        try:
            if date.fromisoformat(supply) > date.fromisoformat(issue):
                raise HTTPException(400, "The date of supply can't be in the future")
        except ValueError:
            raise HTTPException(400, "Date of supply must look like 2026-01-31")
        lines = _order_lines(conn, order_id)
        net = sum(l["unit_pence"] * l["qty"] for l in lines)
        rate = billing.STANDARD_RATE_BP if treatment == "standard" else 0
        vat = billing.vat_for(net, rate)
        seq = conn.execute("SELECT COALESCE(MAX(seq), 0) + 1 FROM invoices WHERE kind = 'invoice'").fetchone()[0]
        number = billing.number_for("invoice", seq)
        cur = conn.execute(
            """INSERT INTO invoices (kind, seq, number, order_id, user_id, issue_date, supply_date, due_date, vat_treatment, vat_rate_bp,
                 net_pence, vat_pence, gross_pence, seller_json, buyer_json, lines_json, bank_json, created_at, created_by)
               VALUES ('invoice', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (seq, number, order_id, o["user_id"], issue, supply, billing.add_days(issue, int(s["payment_terms_days"])), treatment, rate,
             net, vat, net + vat, json.dumps(billing.seller_snapshot(s)), json.dumps(buyer), json.dumps(lines),
             json.dumps(billing.bank_snapshot(s)), int(time.time()), admin["email"]),
        )
        row = conn.execute(f"{INVOICE_SELECT} WHERE i.id = ?", (cur.lastrowid,)).fetchone()
    log.info("invoice %s issued for %s by %s", number, order_ref(order_id), admin["email"])
    mail.invoice_issued(_invoice_row(row), json.loads(row["bank_json"]))
    return _invoice_row(row)


class CreditIn(BaseModel):
    reason: str = Field(min_length=3, max_length=300)


@app.post("/api/admin/invoices/{invoice_id}/credit")
def credit_invoice(invoice_id: int, body: CreditIn, admin: dict = Depends(require_admin)):
    with db.session() as conn:
        inv = conn.execute("SELECT * FROM invoices WHERE id = ?", (invoice_id,)).fetchone()
        if not inv or inv["kind"] != "invoice":
            raise HTTPException(404, "Invoice not found")
        if inv["status"] == "credited":
            raise HTTPException(409, "This invoice has already been credited")
        s = billing.load_settings(conn)
        seq = conn.execute("SELECT COALESCE(MAX(seq), 0) + 1 FROM invoices WHERE kind = 'credit'").fetchone()[0]
        number = billing.number_for("credit", seq)
        issue = billing.today()
        conn.execute(
            """INSERT INTO invoices (kind, seq, number, order_id, user_id, credits_invoice_id, issue_date, supply_date, vat_treatment,
                 vat_rate_bp, net_pence, vat_pence, gross_pence, seller_json, buyer_json, lines_json, bank_json, reason, created_at, created_by)
               VALUES ('credit', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (seq, number, inv["order_id"], inv["user_id"], inv["id"], issue, issue, inv["vat_treatment"], inv["vat_rate_bp"],
             -inv["net_pence"], -inv["vat_pence"], -inv["gross_pence"], json.dumps(billing.seller_snapshot(s)), inv["buyer_json"],
             inv["lines_json"], json.dumps(billing.bank_snapshot(s)), body.reason.strip(), int(time.time()), admin["email"]),
        )
        conn.execute("UPDATE invoices SET status = 'credited' WHERE id = ?", (invoice_id,))
    log.info("credit note %s issued against %s by %s", number, inv["number"], admin["email"])
    return {"ok": True, "number": number}


class PaidIn(BaseModel):
    paid_date: str = ""


@app.post("/api/admin/invoices/{invoice_id}/paid")
def mark_paid(invoice_id: int, body: PaidIn, admin: dict = Depends(require_admin)):
    if body.paid_date:
        try:
            date.fromisoformat(body.paid_date)
        except ValueError:
            raise HTTPException(400, "Paid date must look like 2026-01-31")
    with db.session() as conn:
        inv = conn.execute("SELECT kind, status, number FROM invoices WHERE id = ?", (invoice_id,)).fetchone()
        if not inv or inv["kind"] != "invoice" or inv["status"] == "credited":
            raise HTTPException(400, "Only open invoices can be marked as paid")
        conn.execute("UPDATE invoices SET status = ?, paid_date = ? WHERE id = ?",
                     ("paid" if body.paid_date else "issued", body.paid_date, invoice_id))
    log.info("invoice %s marked %s by %s", inv["number"], "paid " + body.paid_date if body.paid_date else "unpaid", admin["email"])
    return {"ok": True}


@app.get("/api/invoices")
def my_invoices(user: dict = Depends(require_approved)):
    with db.session() as conn:
        rows = conn.execute(f"{INVOICE_SELECT} WHERE i.user_id = ? ORDER BY i.issue_date DESC, i.id DESC", (user["id"],)).fetchall()
    return [{k: v for k, v in _invoice_row(r).items() if k != "created_by"} for r in rows]


def _doc_user(request: Request) -> dict | None:
    try:
        return current_user(request)
    except HTTPException:
        return None


SIGN_IN_PAGE = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Sign in to view this document</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;
background:#eef2f7;font:16px/1.5 Helvetica,Arial,sans-serif;color:#0a0e16}main{max-width:420px;margin:24px;padding:36px;background:#fff;border-radius:12px;
text-align:center}a{display:inline-block;margin-top:12px;padding:12px 22px;border-radius:999px;background:#018dff;color:#0a0e16;text-decoration:none;font-weight:600}
</style></head><body><main><h1 style="font-size:22px;margin:0 0 8px">Sign in to view this document</h1><p style="margin:0;color:#5b6676">
Invoices and pro formas are only shown to the account they belong to. Sign in, then open the link again.</p><a href="/login">Sign in</a></main></body></html>"""


def _html(body: str, status: int = 200) -> Response:
    return Response(body, status_code=status, media_type="text/html; charset=utf-8",
                    headers={"Cache-Control": "no-store", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer"})


@app.get("/api/documents/invoice/{number}")
def invoice_document(number: str, request: Request):
    user = _doc_user(request)
    if not user:
        return _html(SIGN_IN_PAGE, 401)
    with db.session() as conn:
        r = conn.execute(f"{INVOICE_SELECT} WHERE i.number = ?", (number.upper(),)).fetchone()
    if not r or (user["role"] != "admin" and r["user_id"] != user["id"]):
        raise HTTPException(404, "Document not found")
    return _html(billing.render(billing.doc_from_invoice(r)))


def _with_default_treatment(conn, orders: list[dict]) -> list[dict]:
    """Staff order list: the IVA treatment the invoice would normally get, so the invoice form starts on it."""
    s = billing.load_settings(conn)
    buyers: dict[int, dict] = {}
    for o in orders:
        if o["user_id"] not in buyers:
            buyers[o["user_id"]] = _buyer(conn, o["user_id"])
        o["default_treatment"] = billing.default_treatment(buyers[o["user_id"]], s)
    return orders


@app.get("/api/documents/proforma/{order_id}")
def proforma_document(order_id: int, request: Request):
    user = _doc_user(request)
    if not user:
        return _html(SIGN_IN_PAGE, 401)
    with db.session() as conn:
        o = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
        if not o or (user["role"] != "admin" and o["user_id"] != user["id"]):
            raise HTTPException(404, "Document not found")
        s = billing.load_settings(conn)
        lines = _order_lines(conn, order_id)
        buyer = _buyer(conn, o["user_id"])
    net = sum(l["unit_pence"] * l["qty"] for l in lines)
    treatment = billing.default_treatment(buyer, s)  # same IVA treatment the invoice would normally get
    rate = billing.STANDARD_RATE_BP if treatment == "standard" else 0
    vat = billing.vat_for(net, rate)
    issue = date.fromtimestamp(o["created_at"]).isoformat()
    return _html(billing.render({
        "kind": "proforma", "number": f"PF-{order_ref(order_id)}", "issue_date": issue, "supply_date": issue,
        "due_date": "", "order_ref": order_ref(order_id), "seller": billing.seller_snapshot(s), "buyer": buyer,
        "bank": billing.bank_snapshot(s), "lines": lines, "net": net, "vat": vat, "gross": net + vat, "rate_bp": rate,
        "treatment": treatment, "status": o["status"],
    }))


EXPORTS = {"sales-ledger.csv": "text/csv", "iva-summary.csv": "text/csv", "intra-eu-sales.csv": "text/csv",
           "records.zip": "application/zip"}


@app.get("/api/admin/exports/{name}")
def export(name: str, frm: str, to: str, admin: dict = Depends(require_admin)):
    if name not in EXPORTS:
        raise HTTPException(404, "Unknown export")
    frm, to = _check_period(frm, to)
    with db.session() as conn:
        rows = conn.execute(f"{INVOICE_SELECT} WHERE i.supply_date BETWEEN ? AND ? ORDER BY i.kind DESC, i.seq", (frm, to)).fetchall()
        legal_name = billing.load_settings(conn)["legal_name"]
    files = {"sales-ledger.csv": billing.ledger_csv(rows),
             "iva-summary.csv": billing.summary_csv(frm, to, billing.vat_summary(rows), legal_name),
             "intra-eu-sales.csv": billing.intra_eu_csv(rows)}
    body = files.get(name) or billing.documents_zip(rows, files, legal_name)
    log.info("export %s %s..%s by %s", name, frm, to, admin["email"])
    return Response(body, media_type=EXPORTS[name], headers={
        "Content-Disposition": f'attachment; filename="yott4-{name.replace(".", f"-{frm}-to-{to}.", 1)}"',
        "Cache-Control": "no-store"})
