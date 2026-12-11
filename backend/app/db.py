"""SQLite storage: one file, no extra service to run.

Schema changes are numbered migrations tracked with PRAGMA user_version,
so the server upgrades its own database on start.
"""
import secrets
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
    # 4: quote requests from the website contact form
    """
    CREATE TABLE messages (
        id          INTEGER PRIMARY KEY,
        name        TEXT NOT NULL,
        email       TEXT NOT NULL,
        company     TEXT NOT NULL DEFAULT '',
        need        TEXT NOT NULL DEFAULT '',
        body        TEXT NOT NULL DEFAULT '',
        status      TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'read', 'archived')),
        created_at  INTEGER NOT NULL,
        handled_by  TEXT NOT NULL DEFAULT '',
        handled_at  INTEGER
    );
    CREATE INDEX messages_status ON messages (status, created_at);
    """,
    # 5: wholesale fields (WSP = our buying price, staff only) and customer pre-orders
    """
    ALTER TABLE products ADD COLUMN region TEXT NOT NULL DEFAULT '';
    ALTER TABLE products ADD COLUMN cost_pence INTEGER;
    ALTER TABLE products ADD COLUMN lead_time TEXT NOT NULL DEFAULT '';
    CREATE TABLE orders (
        id          INTEGER PRIMARY KEY,
        user_id     INTEGER NOT NULL REFERENCES users(id),
        status      TEXT NOT NULL DEFAULT 'pending'
            CHECK (status IN ('pending', 'confirmed', 'shipped', 'delivered', 'cancelled')),
        note        TEXT NOT NULL DEFAULT '',
        staff_note  TEXT NOT NULL DEFAULT '',
        total_pence INTEGER NOT NULL,
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL,
        updated_by  TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX orders_status ON orders (status, created_at);
    CREATE INDEX orders_user ON orders (user_id, created_at);
    CREATE TABLE order_items (
        id         INTEGER PRIMARY KEY,
        order_id   INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        product_id INTEGER,
        sku        TEXT NOT NULL,
        name       TEXT NOT NULL,
        platform   TEXT NOT NULL DEFAULT '',
        region     TEXT NOT NULL DEFAULT '',
        lead_time  TEXT NOT NULL DEFAULT '',
        unit_pence INTEGER NOT NULL,
        cost_pence INTEGER,
        qty        INTEGER NOT NULL CHECK (qty > 0)
    );
    CREATE INDEX order_items_order ON order_items (order_id);
    """,
    # 6: business settings (with an audit trail) and invoices / credit notes.
    # Issued documents are snapshots and are never edited or deleted: corrections go through credit notes.
    """
    CREATE TABLE settings (
        key        TEXT PRIMARY KEY,
        value      TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        updated_by TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE settings_audit (
        id         INTEGER PRIMARY KEY,
        key        TEXT NOT NULL,
        old_value  TEXT NOT NULL,
        new_value  TEXT NOT NULL,
        changed_at INTEGER NOT NULL,
        changed_by TEXT NOT NULL
    );
    CREATE TABLE invoices (
        id                 INTEGER PRIMARY KEY,
        kind               TEXT NOT NULL CHECK (kind IN ('invoice', 'credit')),
        seq                INTEGER NOT NULL,
        number             TEXT NOT NULL UNIQUE,
        order_id           INTEGER REFERENCES orders(id),
        user_id            INTEGER REFERENCES users(id),
        credits_invoice_id INTEGER REFERENCES invoices(id),
        issue_date         TEXT NOT NULL,
        supply_date        TEXT NOT NULL,
        due_date           TEXT NOT NULL DEFAULT '',
        vat_treatment      TEXT NOT NULL CHECK (vat_treatment IN ('standard', 'zero', 'none')),
        vat_rate_bp        INTEGER NOT NULL,
        net_pence          INTEGER NOT NULL,
        vat_pence          INTEGER NOT NULL,
        gross_pence        INTEGER NOT NULL,
        seller_json        TEXT NOT NULL,
        buyer_json         TEXT NOT NULL,
        lines_json         TEXT NOT NULL,
        bank_json          TEXT NOT NULL,
        reason             TEXT NOT NULL DEFAULT '',
        status             TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'paid', 'credited')),
        paid_date          TEXT NOT NULL DEFAULT '',
        created_at         INTEGER NOT NULL,
        created_by         TEXT NOT NULL,
        UNIQUE (kind, seq)
    );
    CREATE INDEX invoices_date ON invoices (issue_date);
    CREATE INDEX invoices_order ON invoices (order_id);
    CREATE INDEX invoices_user ON invoices (user_id, issue_date);
    CREATE TRIGGER invoices_no_delete BEFORE DELETE ON invoices
        BEGIN SELECT RAISE(ABORT, 'Issued invoices are kept as tax records and cannot be deleted'); END;
    CREATE TRIGGER invoices_locked BEFORE UPDATE OF kind, seq, number, issue_date, supply_date, vat_treatment, vat_rate_bp,
        net_pence, vat_pence, gross_pence, seller_json, buyer_json, lines_json, bank_json ON invoices
        BEGIN SELECT RAISE(ABORT, 'Issued invoices cannot be changed. Issue a credit note instead'); END;
    """,
    # 7: customer due diligence (business form, ID and company documents) and signed wholesale terms
    """
    ALTER TABLE applications ADD COLUMN business_form TEXT NOT NULL DEFAULT '';
    ALTER TABLE applications ADD COLUMN country TEXT NOT NULL DEFAULT 'Italy';
    ALTER TABLE applications ADD COLUMN job_title TEXT NOT NULL DEFAULT '';
    ALTER TABLE applications ADD COLUMN declared_at INTEGER;
    ALTER TABLE users ADD COLUMN terms_version TEXT NOT NULL DEFAULT '';
    CREATE TABLE kyc_documents (
        id          INTEGER PRIMARY KEY,
        user_id     INTEGER NOT NULL REFERENCES users(id),
        kind        TEXT NOT NULL,
        filename    TEXT NOT NULL,
        mime        TEXT NOT NULL,
        size        INTEGER NOT NULL,
        sha256      TEXT NOT NULL,
        data        BLOB NOT NULL,
        uploaded_at INTEGER NOT NULL,
        replaced_at INTEGER
    );
    CREATE INDEX kyc_documents_user ON kyc_documents (user_id, kind);
    CREATE TABLE agreements (
        id             INTEGER PRIMARY KEY,
        user_id        INTEGER NOT NULL REFERENCES users(id),
        terms_version  TEXT NOT NULL,
        terms_sha256   TEXT NOT NULL,
        document_html  TEXT NOT NULL,
        company_name   TEXT NOT NULL,
        signer_name    TEXT NOT NULL,
        signer_title   TEXT NOT NULL,
        signer_email   TEXT NOT NULL,
        signed_at      INTEGER NOT NULL,
        ip             TEXT NOT NULL,
        user_agent     TEXT NOT NULL
    );
    CREATE INDEX agreements_user ON agreements (user_id, signed_at);
    CREATE TRIGGER agreements_no_delete BEFORE DELETE ON agreements
        BEGIN SELECT RAISE(ABORT, 'Signed agreements are kept as evidence and cannot be deleted'); END;
    CREATE TRIGGER agreements_locked BEFORE UPDATE ON agreements
        BEGIN SELECT RAISE(ABORT, 'Signed agreements cannot be changed'); END;
    """,
    # 8: what the company register (EU VIES for Yotta) said about the company when it applied
    """
    ALTER TABLE applications ADD COLUMN register_json TEXT NOT NULL DEFAULT '';
    """,
    # 9: Italian e-invoicing: where the SDI delivers our invoices (codice destinatario or PEC address)
    """
    ALTER TABLE applications ADD COLUMN sdi_code TEXT NOT NULL DEFAULT '';
    """,
    # 10: domestic reverse charge (inversione contabile, art. 17 c.6 lett. c) and c-bis) D.P.R. 633/1972) for phones,
    # consoles, tablets and PCs sold to Italian resellers. SQLite can't change a CHECK in place, so the invoices table
    # is rebuilt: every row keeps its id, credit notes keep pointing at the invoice they cancel, and the indexes and
    # the no-delete / no-edit triggers come back exactly as before. Renaming first moves the self-reference and the
    # triggers onto invoices_old, so dropping it doesn't break foreign keys or fire the delete guard.
    """
    ALTER TABLE invoices RENAME TO invoices_old;
    CREATE TABLE invoices (
        id                 INTEGER PRIMARY KEY,
        kind               TEXT NOT NULL CHECK (kind IN ('invoice', 'credit')),
        seq                INTEGER NOT NULL,
        number             TEXT NOT NULL UNIQUE,
        order_id           INTEGER REFERENCES orders(id),
        user_id            INTEGER REFERENCES users(id),
        credits_invoice_id INTEGER REFERENCES invoices(id),
        issue_date         TEXT NOT NULL,
        supply_date        TEXT NOT NULL,
        due_date           TEXT NOT NULL DEFAULT '',
        vat_treatment      TEXT NOT NULL CHECK (vat_treatment IN ('standard', 'zero', 'reverse', 'none')),
        vat_rate_bp        INTEGER NOT NULL,
        net_pence          INTEGER NOT NULL,
        vat_pence          INTEGER NOT NULL,
        gross_pence        INTEGER NOT NULL,
        seller_json        TEXT NOT NULL,
        buyer_json         TEXT NOT NULL,
        lines_json         TEXT NOT NULL,
        bank_json          TEXT NOT NULL,
        reason             TEXT NOT NULL DEFAULT '',
        status             TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'paid', 'credited')),
        paid_date          TEXT NOT NULL DEFAULT '',
        created_at         INTEGER NOT NULL,
        created_by         TEXT NOT NULL,
        UNIQUE (kind, seq),
        CHECK (vat_treatment != 'reverse' OR (vat_rate_bp = 0 AND vat_pence = 0))
    );
    INSERT INTO invoices (id, kind, seq, number, order_id, user_id, credits_invoice_id, issue_date, supply_date, due_date,
        vat_treatment, vat_rate_bp, net_pence, vat_pence, gross_pence, seller_json, buyer_json, lines_json, bank_json,
        reason, status, paid_date, created_at, created_by)
    SELECT id, kind, seq, number, order_id, user_id, credits_invoice_id, issue_date, supply_date, due_date,
        vat_treatment, vat_rate_bp, net_pence, vat_pence, gross_pence, seller_json, buyer_json, lines_json, bank_json,
        reason, status, paid_date, created_at, created_by
    FROM invoices_old ORDER BY id;
    DROP TRIGGER invoices_no_delete;
    DROP TRIGGER invoices_locked;
    DROP TABLE invoices_old;
    CREATE INDEX invoices_date ON invoices (issue_date);
    CREATE INDEX invoices_order ON invoices (order_id);
    CREATE INDEX invoices_user ON invoices (user_id, issue_date);
    CREATE TRIGGER invoices_no_delete BEFORE DELETE ON invoices
        BEGIN SELECT RAISE(ABORT, 'Issued invoices are kept as tax records and cannot be deleted'); END;
    CREATE TRIGGER invoices_locked BEFORE UPDATE OF kind, seq, number, issue_date, supply_date, vat_treatment, vat_rate_bp,
        net_pence, vat_pence, gross_pence, seller_json, buyer_json, lines_json, bank_json ON invoices
        BEGIN SELECT RAISE(ABORT, 'Issued invoices cannot be changed. Issue a credit note instead'); END;
    """,
    # 11: drawn signatures, the time of the separate art. 1341/1342 c.c. approval, and one-time links to sign on a phone
    """
    ALTER TABLE agreements ADD COLUMN signature_svg TEXT NOT NULL DEFAULT '';
    ALTER TABLE agreements ADD COLUMN signature_via TEXT NOT NULL DEFAULT '';
    ALTER TABLE agreements ADD COLUMN specific_approval_at INTEGER;
    CREATE TABLE sign_links (
        id          INTEGER PRIMARY KEY,
        user_id     INTEGER NOT NULL REFERENCES users(id),
        token_hash  TEXT NOT NULL UNIQUE,
        created_at  INTEGER NOT NULL,
        expires_at  INTEGER NOT NULL,
        strokes     TEXT NOT NULL DEFAULT '',
        signed_at   INTEGER,
        ip          TEXT NOT NULL DEFAULT '',
        user_agent  TEXT NOT NULL DEFAULT '',
        used_at     INTEGER
    );
    CREATE INDEX sign_links_user ON sign_links (user_id, created_at);
    """,
    # 12: the phone finishes the signing, so the link carries who signs and where it was started
    """
    ALTER TABLE sign_links ADD COLUMN signer_name TEXT NOT NULL DEFAULT '';
    ALTER TABLE sign_links ADD COLUMN signer_title TEXT NOT NULL DEFAULT '';
    ALTER TABLE sign_links ADD COLUMN desktop_ip TEXT NOT NULL DEFAULT '';
    ALTER TABLE sign_links ADD COLUMN desktop_user_agent TEXT NOT NULL DEFAULT '';
    ALTER TABLE sign_links ADD COLUMN agreement_id INTEGER;
    """,
    # 13: a phone link signs only the exact terms that were on the computer's screen
    """
    ALTER TABLE sign_links ADD COLUMN terms_version TEXT NOT NULL DEFAULT '';
    ALTER TABLE sign_links ADD COLUMN terms_sha256 TEXT NOT NULL DEFAULT '';
    """,
    # 14: random agreement references (Y4-TA-XXXXXXX), so customers can't count our agreements.
    # Kept apart from agreements because signed agreements can't be updated.
    """
    CREATE TABLE agreement_refs (
        agreement_id INTEGER PRIMARY KEY REFERENCES agreements(id),
        ref          TEXT NOT NULL UNIQUE
    );
    CREATE TRIGGER agreement_refs_locked BEFORE UPDATE ON agreement_refs
        BEGIN SELECT RAISE(ABORT, 'Agreement references cannot be changed'); END;
    CREATE TRIGGER agreement_refs_no_delete BEFORE DELETE ON agreement_refs
        BEGIN SELECT RAISE(ABORT, 'Agreement references cannot be deleted'); END;
    """,
    # 15: what the signed PDF was built from, frozen at signing: our company settings and the customer's details
    # (VAT, SDI/PEC, address, the approval time shown as Issued), plus the PDF exactly as emailed. Later edits to
    # the application or to Settings must not change a contract that is already signed. Kept apart from
    # agreements (locked); written once, never changed.
    """
    CREATE TABLE agreement_snapshots (
        agreement_id  INTEGER PRIMARY KEY REFERENCES agreements(id),
        seller_json   TEXT NOT NULL,
        customer_json TEXT NOT NULL,
        via_note      TEXT NOT NULL DEFAULT '',
        created_at    INTEGER NOT NULL
    );
    CREATE TRIGGER agreement_snapshots_locked BEFORE UPDATE ON agreement_snapshots
        BEGIN SELECT RAISE(ABORT, 'Agreement snapshots cannot be changed'); END;
    CREATE TRIGGER agreement_snapshots_no_delete BEFORE DELETE ON agreement_snapshots
        BEGIN SELECT RAISE(ABORT, 'Agreement snapshots cannot be deleted'); END;
    CREATE TABLE agreement_pdfs (
        agreement_id INTEGER PRIMARY KEY REFERENCES agreements(id),
        pdf          BLOB NOT NULL,
        sha256       TEXT NOT NULL,
        created_at   INTEGER NOT NULL
    );
    CREATE TRIGGER agreement_pdfs_locked BEFORE UPDATE ON agreement_pdfs
        BEGIN SELECT RAISE(ABORT, 'Signed PDFs cannot be changed'); END;
    CREATE TRIGGER agreement_pdfs_no_delete BEFORE DELETE ON agreement_pdfs
        BEGIN SELECT RAISE(ABORT, 'Signed PDFs cannot be deleted'); END;
    """,
    # 16: stock moves with orders. products.stock is what's free to sell; on_hold is promised to open orders;
    # sold counts delivered units. order_items.held is how many of a line's units came out of stock.
    # orders.stock_state is where the order's units sit now ('' = not counted yet, filled in by migrate()).
    """
    ALTER TABLE products ADD COLUMN on_hold INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE products ADD COLUMN sold INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE order_items ADD COLUMN held INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE orders ADD COLUMN stock_state TEXT NOT NULL DEFAULT '';
    """,
    # 17: profile photo URL from Google sign-in (only lh*.googleusercontent.com, checked in security.py).
    "ALTER TABLE users ADD COLUMN picture TEXT NOT NULL DEFAULT '';",
    # 18: how an order is delivered (a postal address, or files the customer downloads) and the files for digital delivery.
    """
    ALTER TABLE orders ADD COLUMN delivery_method TEXT NOT NULL DEFAULT '';
    ALTER TABLE orders ADD COLUMN delivery_to TEXT NOT NULL DEFAULT '';
    ALTER TABLE orders ADD COLUMN files_sent_at INTEGER;
    CREATE TABLE order_files (
        id                  INTEGER PRIMARY KEY,
        order_id            INTEGER NOT NULL REFERENCES orders(id),
        filename            TEXT NOT NULL,
        mime                TEXT NOT NULL,
        size                INTEGER NOT NULL,
        sha256              TEXT NOT NULL,
        data                BLOB NOT NULL,
        uploaded_at         INTEGER NOT NULL,
        uploaded_by         TEXT NOT NULL,
        removed_at          INTEGER,
        downloads           INTEGER NOT NULL DEFAULT 0,
        first_downloaded_at INTEGER
    );
    CREATE INDEX order_files_order ON order_files (order_id);
    """,
    # 19: staff to-do list of suppliers to contact (the list itself lives in the admin page; this keeps who ticked what).
    """
    CREATE TABLE outreach (
        key        TEXT PRIMARY KEY,
        done       INTEGER NOT NULL DEFAULT 0,
        note       TEXT NOT NULL DEFAULT '',
        updated_at INTEGER NOT NULL,
        updated_by TEXT NOT NULL
    );
    """,
    # 20: the language customer emails go out in: 'en', 'it' or '' (not known yet, emails default to Italian).
    # Saved from the portal's Accept-Language header (see remember_lang in main.py).
    "ALTER TABLE users ADD COLUMN lang TEXT NOT NULL DEFAULT '';",
    # 21: random order references (Y4-PO-XXXXXXX), so customers can't count our orders. Orders placed before this
    # keep the PO-00001 style number they were given (it's already on their emails and invoices). Set once, never changed.
    """
    ALTER TABLE orders ADD COLUMN ref TEXT NOT NULL DEFAULT '';
    UPDATE orders SET ref = printf('PO-%05d', id);
    CREATE UNIQUE INDEX orders_ref ON orders (ref) WHERE ref != '';
    CREATE TRIGGER orders_ref_locked BEFORE UPDATE OF ref ON orders WHEN OLD.ref != '' AND NEW.ref IS NOT OLD.ref
        BEGIN SELECT RAISE(ABORT, 'Order references cannot be changed'); END;
    """,
]

# No 0/O, 1/I/L: easy to read out over the phone. 31^7 is about 27 billion codes.
REF_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
REF_PREFIX = "Y4-TA-"


def new_agreement_ref(conn: sqlite3.Connection) -> str:
    """A reference no agreement uses yet. Save it with save_agreement_ref; the UNIQUE index is the final guard."""
    for _ in range(25):
        ref = REF_PREFIX + "".join(secrets.choice(REF_ALPHABET) for _ in range(7))
        if not conn.execute("SELECT 1 FROM agreement_refs WHERE ref = ?", (ref,)).fetchone():
            return ref
    raise RuntimeError("Could not create a unique agreement reference")


ORDER_PREFIX = "Y4-PO-"


def new_order_ref(conn: sqlite3.Connection) -> str:
    """A reference no order uses yet, in the same style as agreements. The UNIQUE index is the final guard."""
    for _ in range(25):
        ref = ORDER_PREFIX + "".join(secrets.choice(REF_ALPHABET) for _ in range(7))
        if not conn.execute("SELECT 1 FROM orders WHERE ref = ?", (ref,)).fetchone():
            return ref
    raise RuntimeError("Could not create a unique order reference")


def order_ref(conn: sqlite3.Connection, order_id: int) -> str:
    row = conn.execute("SELECT ref FROM orders WHERE id = ?", (order_id,)).fetchone()
    return row[0] if row else ""


def save_agreement_ref(conn: sqlite3.Connection, agreement_id: int, ref: str) -> None:
    conn.execute("INSERT INTO agreement_refs (agreement_id, ref) VALUES (?, ?)", (agreement_id, ref))


def agreement_ref(conn: sqlite3.Connection, agreement_id: int) -> str:
    """The agreement's public reference, created the first time it's asked for. Unique and never changes."""
    for _ in range(25):
        row = conn.execute("SELECT ref FROM agreement_refs WHERE agreement_id = ?", (agreement_id,)).fetchone()
        if row:
            return row[0]
        ref = new_agreement_ref(conn)
        try:
            conn.execute("INSERT INTO agreement_refs (agreement_id, ref) VALUES (?, ?)", (agreement_id, ref))
            return ref
        except sqlite3.IntegrityError:
            continue  # that code is taken (or another request just made one for this agreement): look again
    raise RuntimeError("Could not create a unique agreement reference")


# Where an order's units sit for each order status.
STOCK_STATE = {"pending": "hold", "confirmed": "hold", "shipped": "hold", "delivered": "sold", "cancelled": "none"}


def move_order_stock(conn: sqlite3.Connection, order_id: int, status: str) -> None:
    """Move the order's units to match its status: open orders hold stock, delivered ones count as sold,
    cancelled ones give their held units back. Lines can be pre-orders for more than we have:
    only what was free at the time is held, and the rest is sold on delivery without touching stock."""
    old = conn.execute("SELECT stock_state FROM orders WHERE id = ?", (order_id,)).fetchone()[0] or "none"
    new = STOCK_STATE[status]
    if old != new:
        for item_id, product_id, qty, held in conn.execute(
                "SELECT id, product_id, qty, held FROM order_items WHERE order_id = ?", (order_id,)).fetchall():
            stock_d = hold_d = sold_d = 0
            if old == "hold":
                hold_d -= held
            elif old == "sold":
                sold_d -= qty
            if old == "none":
                row = conn.execute("SELECT stock FROM products WHERE id = ?", (product_id,)).fetchone()
                held = min(qty, max(row[0], 0)) if row else 0
                stock_d -= held
            elif new == "none":
                stock_d += held
                held = 0
            if new == "hold":
                hold_d += held
            elif new == "sold":
                sold_d += qty
            conn.execute("UPDATE products SET stock = stock + ?, on_hold = MAX(on_hold + ?, 0), sold = MAX(sold + ?, 0) WHERE id = ?",
                         (stock_d, hold_d, sold_d, product_id))
            conn.execute("UPDATE order_items SET held = ? WHERE id = ?", (held, item_id))
    conn.execute("UPDATE orders SET stock_state = ? WHERE id = ?", (new, order_id))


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
        # Orders placed before stock tracking existed are counted now, once each.
        for (order_id, status) in conn.execute("SELECT id, status FROM orders WHERE stock_state = '' ORDER BY id").fetchall():
            move_order_stock(conn, order_id, status)
        # Agreements signed before references existed get one now.
        for (agreement_id,) in conn.execute(
                "SELECT id FROM agreements WHERE id NOT IN (SELECT agreement_id FROM agreement_refs)").fetchall():
            agreement_ref(conn, agreement_id)
        conn.commit()
    finally:
        conn.close()


def cleanup() -> None:
    now = int(time.time())
    with session() as db:
        db.execute("DELETE FROM sessions WHERE expires_at < ?", (now,))
        db.execute("DELETE FROM login_codes WHERE expires_at < ?", (now,))
