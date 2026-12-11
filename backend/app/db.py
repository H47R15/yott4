"""SQLite storage: one file, no extra service to run.

Schema changes are numbered migrations tracked with PRAGMA user_version,
so the server upgrades its own database on start.
"""
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path

from . import config

MIGRATIONS = [
    # 1: users, one-time login codes, server-side sessions
    """
    CREATE TABLE users (
        id            INTEGER PRIMARY KEY,
        email         TEXT NOT NULL UNIQUE,
        role          TEXT NOT NULL CHECK (role IN ('admin', 'customer')),
        name          TEXT NOT NULL DEFAULT '',
        company       TEXT NOT NULL DEFAULT '',
        created_at    INTEGER NOT NULL,
        last_login_at INTEGER
    );
    CREATE TABLE login_codes (
        email      TEXT PRIMARY KEY,
        code_hash  TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        sent_at    INTEGER NOT NULL,
        attempts   INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY,
        user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        ip         TEXT NOT NULL DEFAULT '',
        user_agent TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX sessions_user ON sessions(user_id);
    CREATE INDEX sessions_expiry ON sessions(expires_at);
    """,
    # 2: customer approval. status: new (no application yet), pending, approved, rejected
    """
    ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'new'
        CHECK (status IN ('new', 'pending', 'approved', 'rejected'));
    ALTER TABLE users ADD COLUMN auth_provider TEXT NOT NULL DEFAULT '';
    UPDATE users SET status = 'approved' WHERE role = 'admin';
    CREATE TABLE applications (
        user_id         INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        company_name    TEXT NOT NULL,
        contact_name    TEXT NOT NULL,
        phone           TEXT NOT NULL,
        business_type   TEXT NOT NULL,
        company_number  TEXT NOT NULL DEFAULT '',
        vat_number      TEXT NOT NULL DEFAULT '',
        website         TEXT NOT NULL DEFAULT '',
        address         TEXT NOT NULL,
        city            TEXT NOT NULL,
        postcode        TEXT NOT NULL,
        monthly_volume  TEXT NOT NULL DEFAULT '',
        interests       TEXT NOT NULL DEFAULT '',
        message         TEXT NOT NULL DEFAULT '',
        submitted_at    INTEGER NOT NULL,
        reviewed_at     INTEGER,
        reviewed_by     TEXT NOT NULL DEFAULT '',
        review_note     TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE products (
        id          INTEGER PRIMARY KEY,
        sku         TEXT NOT NULL UNIQUE,
        name        TEXT NOT NULL,
        category    TEXT NOT NULL DEFAULT '',
        platform    TEXT NOT NULL DEFAULT '',
        price_pence INTEGER NOT NULL CHECK (price_pence >= 0),
        rrp_pence   INTEGER,
        stock       INTEGER NOT NULL DEFAULT 0,
        active      INTEGER NOT NULL DEFAULT 1,
        updated_at  INTEGER NOT NULL
    );
    """,
    # 3: idle timeout tracking
    """
    ALTER TABLE sessions ADD COLUMN last_seen_at INTEGER NOT NULL DEFAULT 0;
    UPDATE sessions SET last_seen_at = created_at;
    """,
]


def connect() -> sqlite3.Connection:
    conn = sqlite3.connect(config.DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 5000")
    return conn


@contextmanager
def session():
    conn = connect()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def migrate() -> None:
    Path(config.DB_PATH).parent.mkdir(parents=True, exist_ok=True)
    conn = connect()
    try:
        conn.execute("PRAGMA journal_mode = WAL")
        version = conn.execute("PRAGMA user_version").fetchone()[0]
        for number, sql in enumerate(MIGRATIONS[version:], start=version + 1):
            conn.executescript(f"BEGIN; {sql} PRAGMA user_version = {number}; COMMIT;")
    finally:
        conn.close()


def cleanup() -> None:
    now = int(time.time())
    with session() as db:
        db.execute("DELETE FROM sessions WHERE expires_at < ?", (now,))
        db.execute("DELETE FROM login_codes WHERE expires_at < ?", (now,))
