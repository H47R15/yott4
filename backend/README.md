# Green Links API

FastAPI + SQLite. Handles sign-in for the portal at `/login`.

- **Staff** (`@greenlinksltd.co.uk`): Google sign-in, verified by Google, must be a Workspace account on our domain. Role `admin`, opens `/admin`.
- **Customers** (any other email): 6-digit code sent by email, 10 minute expiry, 5 tries. Role `customer`, opens `/account`.
- Sessions: random token in an HttpOnly cookie; only its HMAC hash is stored in the `sessions` table. Admin 12 h, customer 7 days.
- Database: one SQLite file (`DB_PATH`), WAL mode. Migrations run on start (`app/db.py`).

## Run locally

```bash
/opt/homebrew/bin/python3.14 -m venv backend/.venv
backend/.venv/bin/pip install -r backend/requirements.txt
```

Then start `greenlinks-api` and `greenlinks` from `.claude/launch.json`. Vite proxies `/api` to port 8787.
With `DEV_AUTH=1` (dev only) codes are printed in the API log and a "Dev sign-in" button appears.

## Production settings (`/etc/greenlinks/api.env`)

| Variable | Notes |
| --- | --- |
| `SESSION_SECRET` | Required, 32+ random chars (`openssl rand -hex 32`). Server refuses to start without it. |
| `DB_PATH` | Default `/var/lib/greenlinks/greenlinks.db` |
| `GOOGLE_CLIENT_ID` | OAuth Web client ID from Google Cloud, with `https://greenlinksltd.co.uk` as an authorised JavaScript origin. Staff login is off until set. |
| `RESEND_API_KEY` | Sends the customer codes. Without it codes only go to the log. |
| `MAIL_FROM` | Default `Green Links <no-reply@greenlinksltd.co.uk>` (domain must be verified with the mail provider) |
| `ALLOWED_ORIGINS` | Default `https://greenlinksltd.co.uk,https://www.greenlinksltd.co.uk` |

Never set `DEV_AUTH` or `COOKIE_SECURE=0` in production.

Run with one worker (the rate limiter is in memory), behind nginx:

```
uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8787 --workers 1 --proxy-headers
```

nginx: `location /api/ { proxy_pass http://127.0.0.1:8787; proxy_set_header X-Real-IP $remote_addr; proxy_set_header Host $host; }`
