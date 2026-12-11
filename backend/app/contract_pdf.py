"""The signed wholesale terms as a PDF, for the customer's records (attached to the 'terms signed' email).

Layout: letterhead and parties on page 1, the clauses, then an execution page with both parties, the drawn
signature, the two acceptances (the terms as a whole, and the separate specific approval under articles 1341
and 1342 of the Civil Code) and the electronic signature record. Built-in Helvetica keeps it dependency-free.
"""
import time
import unicodedata
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from fpdf import FPDF

from . import billing, terms

LOGO = Path(__file__).parent / "assets" / "logo.png"  # 1200 x 332, the YOTT4 wordmark from the site header

BLUE = (1, 141, 255)  # yott4 blue: headings, rules, labels
ORANGE = (255, 154, 0)  # the orange of the 4: small accents only
INK = (10, 14, 22)
BODY = (38, 46, 60)
MUTED = (91, 102, 118)
RULE = (214, 226, 240)
TINT = (241, 247, 255)
FMT = "%-d %B %Y at %H:%M:%S UTC"  # the electronic signature record: exact times, in UTC
ROME = ZoneInfo("Europe/Rome")  # dates the parties read (Issued, Signed, Date): Italian time, so a signature
                                # at 00:30 in Napoli is not dated the day before


def _rome(ts: int) -> datetime:
    return datetime.fromtimestamp(ts, ROME)


def _day(ts: int) -> str:
    return f"{_rome(ts).day} {_rome(ts):%B %Y}"


def _day_time(ts: int) -> str:
    d = _rome(ts)
    return f"{d.day} {d:%B %Y, %H:%M %Z}"  # CET or CEST

M = 22  # page margin, mm


def _t(v) -> str:
    """The built-in PDF fonts cover Windows-1252 (all Italian accents included); anything else is spelled without accents."""
    s = str(v or "")
    try:
        s.encode("cp1252")
        return s
    except UnicodeEncodeError:
        return "".join(c if c.encode("cp1252", "ignore") else unicodedata.normalize("NFKD", c).encode("ascii", "ignore").decode()
                       for c in s)


def reference(ref: str | None) -> str:
    return ref or "Y4-TA-DRAFT"


def _fit(pdf: FPDF, text: str, w: float) -> str:
    """One line of text, shortened with an ellipsis if it would run out of its box."""
    s = _t(text)
    if pdf.get_string_width(s) <= w:
        return s
    while s and pdf.get_string_width(s + "...") > w:
        s = s[:-1]
    return s.rstrip() + "..."


class _Doc(FPDF):
    def __init__(self, seller: dict, company: str, ref: str):
        super().__init__(format="A4")
        self.seller, self.company, self.ref = seller, company, ref
        self.set_margins(M, 30, M)
        self.c_margin = 0  # no inner cell padding: headings, body text and rules share one left edge
        self.set_auto_page_break(True, margin=24)
        self.alias_nb_pages()

    def logo(self, x: float, y: float, w: float) -> None:
        if LOGO.exists():
            self.image(str(LOGO), x=x, y=y, w=w)
        else:  # never fail a contract over a missing image
            self.set_xy(x, y)
            self.set_font("Helvetica", "B", w / 3)
            self.set_text_color(*BLUE)
            self.cell(w, w / 4, "YOTT4")

    def header(self):
        if self.page_no() == 1:
            return
        self.logo(M, 11.5, 26)
        self.set_xy(M, 12.5)
        self.set_font("Helvetica", size=7.5)
        self.set_text_color(*MUTED)
        self.cell(0, 4, _fit(self, f"Wholesale Terms of Trade  ·  {self.company}", self.w - 2 * M - 34), align="R",
                  new_x="LMARGIN", new_y="NEXT")
        self.set_x(M)
        self.cell(0, 4, _t(f"Agreement {self.ref}  ·  Version {terms.VERSION}"), align="R")
        self.set_draw_color(*RULE)
        self.set_line_width(0.2)
        self.line(M, 21, self.w - M, 21)
        self.set_y(30)

    def footer(self):
        self.set_draw_color(*RULE)
        self.set_line_width(0.2)
        self.line(M, self.h - 17, self.w - M, self.h - 17)
        self.set_xy(M, self.h - 14.5)
        self.set_font("Helvetica", size=7)
        self.set_text_color(*MUTED)
        self.multi_cell(self.w - 2 * M - 30, 3.4, _t(billing.company_line(self.seller)), align="L")
        self.set_xy(self.w - M - 30, self.h - 14.5)
        self.set_font("Helvetica", "B", 7)
        self.cell(30, 3.4, f"Page {self.page_no()} of {{nb}}", align="R")

    # ── small helpers ──
    def label(self, text: str, x: float, y: float, w: float = 0, color=MUTED) -> None:
        self.set_xy(x, y)
        self.set_font("Helvetica", "B", 6.8)
        self.set_text_color(*color)
        self.set_char_spacing(0.9)
        self.cell(w, 3.5, _t(text.upper()))
        self.set_char_spacing(0)

    def text_at(self, x: float, y: float, w: float, text: str, size=8.5, style="", color=BODY, lh=4.3) -> float:
        self.set_xy(x, y)
        self.set_font("Helvetica", style, size)
        self.set_text_color(*color)
        self.multi_cell(w, lh, _t(text), align="L", new_x="LMARGIN", new_y="NEXT")
        return self.get_y()


def _lines(pdf: FPDF, w: float, text: str, size: float, style: str = "") -> int:
    pdf.set_font("Helvetica", style, size)
    return max(1, len(pdf.multi_cell(w, 4, _t(text), dry_run=True, output="LINES")))


def _party_height(pdf: FPDF, w: float, name: str, rows: list[tuple[str, str]]) -> float:
    inner = w - 10
    return 10 + _lines(pdf, inner, name, 11, "B") * 5 + sum(1.8 + 4.4 + _lines(pdf, inner, v, 8.3) * 4 for _, v in rows if v) + 5


def _party(pdf: _Doc, x: float, y: float, w: float, h: float, role: str, name: str, rows: list[tuple[str, str]]) -> float:
    """One party box: tinted panel with a blue edge. Returns its bottom edge."""
    pad, inner = 5, w - 10
    rows = [(k, v) for k, v in rows if v]
    pdf.set_fill_color(*TINT)
    pdf.rect(x, y, w, h, style="F", round_corners=True, corner_radius=2.5)
    pdf.set_fill_color(*BLUE)
    pdf.rect(x, y, 1.2, h, style="F")
    pdf.label(role, x + pad, y + 5, color=BLUE)
    end = pdf.text_at(x + pad, y + 10, inner, name, size=11, style="B", color=INK, lh=5)
    for k, v in rows:
        pdf.set_xy(x + pad, end + 1.8)
        pdf.set_font("Helvetica", "B", 7.5)
        pdf.set_text_color(*MUTED)
        pdf.cell(0, 4.4, _t(k))
        end = pdf.text_at(x + pad, end + 6.2, inner, v, size=8.3, lh=4)
    return y + h


def _signature(pdf: FPDF, strokes, x: float, y: float, w: float, h: float) -> None:
    pts = [p for st in strokes for p in st]
    x0, y0 = min(p[0] for p in pts), min(p[1] for p in pts)
    sw, sh = max(p[0] for p in pts) - x0 or 1, max(p[1] for p in pts) - y0 or 1
    k = min(w / sw, h / sh)
    ox, oy = x, y + (h - sh * k)  # left-aligned, sitting on the line
    pdf.set_draw_color(*INK)
    pdf.set_line_width(0.42)
    for st in strokes:
        line = [(ox + (px - x0) * k, oy + (py - y0) * k) for px, py in st]
        if len(line) == 1:
            line.append((line[0][0] + 0.2, line[0][1]))
        pdf.polyline(line)


def _seller_ids(s: dict) -> list[tuple[str, str]]:
    """Our identifiers as an Italian company shows them (art. 2250 c.c.), only those filled in under Settings."""
    tax = s.get("tax_code", "")
    return [("Partita IVA", s.get("vat_number", "")),
            ("Codice fiscale", tax if tax and tax != s.get("vat_number", "")[2:] else ""),
            ("REA", s.get("company_number", ""))]


def _sdi(code: str) -> tuple[str, str]:
    if not code:
        return ("", "")
    return ("PEC (e-invoices)", code) if "@" in code else ("SDI code (e-invoices)", code)


def customer(app_row) -> dict:
    """The customer's details for the parties block, from their applications row (the build() customer argument)."""
    if not app_row:
        return {}
    country = app_row["country"] if app_row["country"] and app_row["country"] != "Italy" else ""
    return {"company_number": app_row["company_number"], "vat_number": app_row["vat_number"], "sdi_code": app_row["sdi_code"],
            # Italian and European order: street, then postcode before the town, then the country.
            "address": ", ".join(x for x in (app_row["address"], f"{app_row['postcode'] or ''} {app_row['city'] or ''}".strip(),
                                             country) if x),
            "issued_at": app_row["reviewed_at"]}  # we issue the terms when we approve the application


def build(s: dict, sig: dict, strokes, ref: str | None = None, customer: dict | None = None) -> bytes:
    """s: our company settings. sig: as passed to terms.render_signed (with specific_approval_at). strokes: the drawn
    signature. customer: optional company_number, vat_number, sdi_code, address and issued_at for the parties block."""
    customer = customer or {}
    ref = reference(ref)
    when = time.gmtime(sig["signed_at"])
    signed_day = _day(sig["signed_at"])
    # Issued: when we approved the application and offered these terms (frozen at signing with the customer's
    # details). Only shown if it comes before signing.
    issued_ts = customer.get("issued_at")
    issued = issued_ts if issued_ts and issued_ts <= sig["signed_at"] else None
    issued_day = _day(issued) if issued else ""
    secs = terms.sections(s)
    pdf = _Doc(s, sig["company"], ref)
    pdf.set_title(_t(f"Wholesale Terms of Trade, {sig['company']}, {ref}"))
    pdf.set_author(_t(s["legal_name"]))
    pdf.set_subject("Signed trade account agreement")
    pdf.set_creator(_t(f"{s.get('trading_name') or s['legal_name']} client portal"))
    pdf.add_page()
    W = pdf.w - 2 * M

    # ── letterhead ──
    pdf.logo(M, 17, 50)
    meta = [("Agreement", ref), ("Version", terms.VERSION)] + ([("Issued", issued_day)] if issued else []) + [("Signed", signed_day)]
    y = 16 if issued else 17
    for k, v in meta:
        pdf.label(k, pdf.w - M - 60, y, 24)
        pdf.set_xy(pdf.w - M - 36, y - 0.4)
        pdf.set_font("Helvetica", "B", 8.5)
        pdf.set_text_color(*INK)
        pdf.cell(36, 4, _t(v), align="R")
        y += 4.8 if issued else 5.2
    pdf.set_draw_color(*BLUE)
    pdf.set_line_width(0.7)
    pdf.line(M, 38, pdf.w - M, 38)
    pdf.set_draw_color(*ORANGE)
    pdf.line(pdf.w - M - 14, 38, pdf.w - M, 38)

    pdf.set_xy(M, 46)
    pdf.set_font("Helvetica", "B", 24)
    pdf.set_text_color(*INK)
    pdf.cell(0, 10, "Wholesale Terms of Trade", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", size=10.5)
    pdf.set_text_color(*MUTED)
    pdf.cell(0, 6, "Trade account agreement for the supply of goods between businesses", new_x="LMARGIN", new_y="NEXT")

    # ── parties ──
    pdf.label("Parties", M, 70)
    col = (W - 6) / 2
    seller_rows = _seller_ids(s) + [("Registered office", ", ".join(s["address"].splitlines())),
                                    ("PEC", s.get("pec", "")), ("Contact", s.get("email", ""))]
    vat = customer.get("vat_number", "")
    buyer_rows = [("Partita IVA" if vat.upper().startswith("IT") else "VAT number", vat),
                  ("Registration number", customer.get("company_number", "")), _sdi(customer.get("sdi_code", "")),
                  ("Address", customer.get("address", "")), ("Signed by", f"{sig['name']}, {sig['title']}")]
    h = max(_party_height(pdf, col, s["legal_name"], seller_rows), _party_height(pdf, col, sig["company"], buyer_rows))
    b1 = _party(pdf, M, 76, col, h, "Supplier (we, us)", s["legal_name"], seller_rows)
    b2 = _party(pdf, M + col + 6, 76, col, h, "Customer (you)", sig["company"], buyer_rows)
    y = max(b1, b2) + 7
    y = pdf.text_at(M, y, W, (
        "The Customer has applied for a trade account and been approved by the Supplier. By signing, the Customer agrees "
        "that the terms below govern every order it places with the Supplier, from the date of signing. The clauses listed "
        "under \"Specific approval\" were approved separately under articles 1341 and 1342 of the Italian Civil Code."),
        size=9, color=BODY, lh=4.8)

    # ── clauses ──
    pdf.set_y(y + 5)
    for n, (title, paras) in enumerate(secs, start=1):
        if pdf.get_y() > pdf.h - 48:  # keep a heading with its first clause
            pdf.add_page()
        pdf.ln(2.5)
        y = pdf.get_y()
        pdf.set_xy(M, y)
        pdf.set_font("Helvetica", "B", 11)
        pdf.set_text_color(*BLUE)
        pdf.cell(9, 6, f"{n}.")
        pdf.set_text_color(*INK)
        pdf.cell(0, 6, _t(title), new_x="LMARGIN", new_y="NEXT")
        pdf.ln(1)
        for i, p in enumerate(paras, start=1):
            # Number and text start on the same page: a short clause stays whole, a long one
            # keeps at least two lines before it may continue overleaf.
            pdf.set_font("Helvetica", size=9.3)
            lines = len(pdf.multi_cell(W - 9, 4.9, _t(p), dry_run=True, output="LINES"))
            if pdf.get_y() + (lines if lines <= 3 else 2) * 4.9 > pdf.page_break_trigger:
                pdf.add_page()
            y = pdf.get_y()
            pdf.set_xy(M, y)
            pdf.set_font("Helvetica", size=8.3)
            pdf.set_text_color(*MUTED)
            pdf.cell(9, 4.9, f"{n}.{i}")
            pdf.set_xy(M + 9, y)
            pdf.set_font("Helvetica", size=9.3)
            pdf.set_text_color(*BODY)
            pdf.multi_cell(W - 9, 4.9, _t(p), align="L", new_x="LMARGIN", new_y="NEXT")
            pdf.ln(1.4)

    # ── execution ──
    # Starts on the same page when the heading, the introduction and both signature boxes fit there; the
    # acceptances and the signature record follow, overleaf if need be. No half-empty page before the signatures.
    if pdf.get_y() + 12 + _EXEC_HEAD + _intro_height(pdf, s, W) <= pdf.page_break_trigger:
        pdf.set_draw_color(*RULE)
        pdf.set_line_width(0.3)
        pdf.line(M, pdf.get_y() + 5, M + W, pdf.get_y() + 5)
        pdf.set_y(pdf.get_y() + 12)
    else:
        pdf.add_page()
    _execution(pdf, s, sig, strokes, ref, when, signed_day, W, col, secs, issued)
    return bytes(pdf.output())


def _box_rows(pdf: "_Doc", x: float, y: float, w: float, rows) -> None:
    for k, v in rows:
        pdf.set_xy(x, y)
        pdf.set_font("Helvetica", size=7.8)
        pdf.set_text_color(*MUTED)
        pdf.cell(19, 4.4, k)
        pdf.set_font("Helvetica", "B", 8.5)
        pdf.set_text_color(*INK)
        pdf.cell(w - 19, 4.4, _fit(pdf, v, w - 20))
        y += 5.4


BOX_H = 66  # the two signature boxes
_EXEC_HEAD = 8 + 3 + 6 + BOX_H  # heading, gaps and the boxes (the introduction is measured)


def _intro(s: dict) -> str:
    return (f"This agreement was signed electronically through the {s.get('trading_name') or s['legal_name']} client portal, "
            "with an electronic signature under EU Regulation 910/2014 (eIDAS) and art. 20 of the Italian Digital "
            "Administration Code (D.Lgs. 82/2005, CAD). The parties agree to sign in this way and accept this record as "
            "evidence of their agreement.")


def _intro_height(pdf: FPDF, s: dict, W: float) -> float:
    pdf.set_font("Helvetica", size=9.3)
    return len(pdf.multi_cell(W, 4.9, _t(_intro(s)), dry_run=True, output="LINES")) * 4.9


def _room(pdf: FPDF, y: float, need: float) -> float:
    """y, or the top of a new page if a block of height need would not fit below y."""
    if y + need > pdf.page_break_trigger:
        pdf.add_page()
        return pdf.get_y()
    return y


def _execution(pdf: "_Doc", s: dict, sig: dict, strokes, ref: str, when, signed_day: str, W: float, col: float,
               secs, issued=None) -> None:
    """Execution block: both parties, the two acceptances, the signature record and the legal note. Starts at the current y."""
    pdf.set_x(M)
    pdf.set_font("Helvetica", "B", 16)
    pdf.set_text_color(*INK)
    pdf.cell(0, 8, "Execution", new_x="LMARGIN", new_y="NEXT")
    pdf.set_draw_color(*ORANGE)
    pdf.set_line_width(0.8)
    pdf.line(M, pdf.get_y() + 0.5, M + 12, pdf.get_y() + 0.5)
    y = pdf.text_at(M, pdf.get_y() + 3, W, _intro(s), size=9.3, lh=4.9)

    top = y + 6
    h = BOX_H
    # Customer box: drawn signature on a line.
    pdf.set_draw_color(*RULE)
    pdf.set_line_width(0.3)
    pdf.rect(M, top, col, h, round_corners=True, corner_radius=2.5)
    pdf.label("For the Customer", M + 5, top + 5, color=BLUE)
    pdf.set_xy(M + 5, top + 10)
    pdf.set_font("Helvetica", "B", 10)
    pdf.set_text_color(*INK)
    pdf.cell(col - 10, 4.8, _fit(pdf, sig["company"], col - 10))
    _signature(pdf, strokes, M + 7, top + 18, col - 20, 19)
    pdf.set_draw_color(*INK)
    pdf.set_line_width(0.25)
    pdf.line(M + 5, top + 39, M + col - 5, top + 39)
    _box_rows(pdf, M + 5, top + 42, col - 10, [("Name", sig["name"]), ("Position", sig["title"]),
                                               ("Date", _day_time(sig["signed_at"]))])

    # Supplier box: issued through the portal (no invented signature).
    x2 = M + col + 6
    pdf.set_draw_color(*RULE)
    pdf.set_line_width(0.3)
    pdf.rect(x2, top, col, h, round_corners=True, corner_radius=2.5)
    pdf.label("For the Supplier", x2 + 5, top + 5, color=BLUE)
    pdf.set_xy(x2 + 5, top + 10)
    pdf.set_font("Helvetica", "B", 10)
    pdf.set_text_color(*INK)
    pdf.cell(col - 10, 4.8, _fit(pdf, s["legal_name"], col - 10))
    pdf.text_at(x2 + 5, top + 18, col - 10, (
        "Issued through our client portal after we approved the Customer's trade account. "
        "Binding on us from the moment the Customer signs."), size=8.3, color=MUTED, lh=4.2)
    pdf.set_draw_color(*INK)
    pdf.set_line_width(0.25)
    pdf.line(x2 + 5, top + 39, x2 + col - 5, top + 39)
    ids = [(k if k != "Codice fiscale" else "C.F.", v) for k, v in _seller_ids(s) if v][:1]
    _box_rows(pdf, x2 + 5, top + 42, col - 10,
              ids + [("PEC", s["pec"]) if s.get("pec") else ("Contact", s.get("email", "")),
                     ("Issued", _day_time(issued)) if issued else ("Date", signed_day)])

    # The two acceptances, each with its own time: the terms as a whole, then the clauses under art. 1341 and 1342 c.c.
    approved_at = sig.get("specific_approval_at")
    acc = [("Acceptance", f"{sig['name']} declared having read these terms and agreed to them on behalf of "
                          f"{sig['company']}, on {time.strftime(FMT, when)}.")]
    if approved_at:
        acc.append(("Specific approval (art. 1341 and 1342 c.c.)",
                    f"{sig['name']} separately and specifically approved, by ticking a second box, these clauses "
                    f"(listed in clause {len(secs)}): {'; '.join(terms.specific_clauses(secs))}. "
                    f"Approved on {time.strftime(FMT, time.gmtime(approved_at))}."))
    y = top + h + 7
    for k, v in acc:
        pdf.set_font("Helvetica", size=8.5)
        y = _room(pdf, y, 4.6 + len(pdf.multi_cell(W, 4.3, _t(v), dry_run=True, output="LINES")) * 4.3)
        pdf.label(k, M, y, color=BLUE)
        y = pdf.text_at(M, y + 4.6, W, v, size=8.5, color=BODY, lh=4.3) + 3

    # Electronic signature record (the audit trail), kept together with the legal note below it.
    record = [("Agreement", ref), ("Terms version", terms.VERSION),
              ("Issued at", time.strftime(FMT, time.gmtime(issued)) if issued else ""),
              ("Accepted at", time.strftime(FMT, when)),
              ("Specific approval at", time.strftime(FMT, time.gmtime(approved_at)) if approved_at else ""),
              ("Signed in as", sig["email"]), ("IP address", sig["ip"]),
              ("Signature drawn on", sig.get("via_note", "")),
              ("Browser", sig.get("user_agent", "")), ("Terms fingerprint", f"SHA-256 {sig['sha256']}")]
    rows_out = [(k, _t(v)[:240]) for k, v in record if v]
    # Draw rows over a tinted panel; the panel is sized after measuring.
    lines = 0
    for k, v in rows_out:
        mono = k == "Terms fingerprint"
        pdf.set_font("Courier" if mono else "Helvetica", size=7.6 if mono else 8.2)
        lines += max(1, len(pdf.multi_cell(W - 48, 4.2, v, dry_run=True, output="LINES")))
    probe_h = lines * 4.2 + len(rows_out) * 1.6 + 8
    note = _t(
        "Electronic signature under EU Regulation 910/2014 (eIDAS) and art. 20 of D.Lgs. 82/2005 (CAD). These terms are "
        "governed by Italian law and the Court of Napoli has exclusive jurisdiction. The terms fingerprint identifies the "
        f"exact text agreed. {s['legal_name']} keeps this record, the Customer's due diligence documents and the signed copy "
        "for at least ten years (art. 2220 of the Civil Code).")
    pdf.set_font("Helvetica", size=7.8)
    note_h = len(pdf.multi_cell(W, 4, note, dry_run=True, output="LINES")) * 4
    y = _room(pdf, y + 3, 6 + probe_h + 6 + note_h)
    pdf.label("Electronic signature record", M, y)
    start = y + 6
    pdf.set_fill_color(*TINT)
    pdf.rect(M, start, W, probe_h, style="F", round_corners=True, corner_radius=2.5)
    y = start + 4
    for k, v in rows_out:
        pdf.set_xy(M + 5, y)
        pdf.set_font("Helvetica", size=7.8)
        pdf.set_text_color(*MUTED)
        pdf.cell(38, 4.2, k)
        pdf.set_xy(M + 43, y)
        mono = k == "Terms fingerprint"
        pdf.set_font("Courier" if mono else "Helvetica", size=7.6 if mono else 8.2)
        pdf.set_text_color(*INK)
        pdf.multi_cell(W - 48, 4.2, v, align="L", new_x="LMARGIN", new_y="NEXT")
        y = pdf.get_y() + 1.6

    pdf.set_xy(M, start + probe_h + 6)
    pdf.set_font("Helvetica", size=7.8)
    pdf.set_text_color(*MUTED)
    pdf.multi_cell(W, 4, note, align="L")
