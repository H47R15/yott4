"""The signed wholesale terms as a PDF, for the customer's records (attached to the 'terms signed' email)."""
import time
import unicodedata

from fpdf import FPDF

from . import billing, terms

BLUE = (1, 141, 255)
BLUE_TEXT = (0, 104, 201)
INK = (10, 14, 22)
MUTED = (91, 102, 118)
FMT = "%-d %B %Y at %H:%M:%S UTC"


def _t(v) -> str:
    """The built-in PDF fonts cover Windows-1252 (all Italian accents included); anything else is spelled without accents."""
    s = str(v or "")
    try:
        s.encode("cp1252")
        return s
    except UnicodeEncodeError:
        return "".join(c if c.encode("cp1252", "ignore") else unicodedata.normalize("NFKD", c).encode("ascii", "ignore").decode()
                       for c in s)


def _md(v) -> str:
    """Text for a markdown=True cell: user values must not switch styles on and off, escape markers or make links."""
    s = _t(v).replace("\\", "/").replace("[", "(").replace("]", ")")
    for m in ("**", "__", "--", "~~"):
        while m in s:
            s = s.replace(m, f"{m[0]} {m[1]}")
    return s


class _Doc(FPDF):
    footer_text = ""

    def footer(self):
        self.set_y(-15)
        self.set_font("Helvetica", size=7.5)
        self.set_text_color(*MUTED)
        self.multi_cell(self.w - 70, 3.6, self.footer_text, align="L")
        self.set_xy(self.w - 50, -15)
        self.cell(30, 3.6, f"Page {self.page_no()} of {{nb}}", align="R")


def _signature(pdf: FPDF, strokes, x: float, y: float, w: float, h: float) -> None:
    pts = [p for st in strokes for p in st]
    x0, y0 = min(p[0] for p in pts), min(p[1] for p in pts)
    sw, sh = max(p[0] for p in pts) - x0 or 1, max(p[1] for p in pts) - y0 or 1
    k = min(w / sw, h / sh)
    ox, oy = x, y + (h - sh * k)  # left-aligned, sitting on the line
    pdf.set_draw_color(*INK)
    pdf.set_line_width(0.45)
    for st in strokes:
        line = [(ox + (px - x0) * k, oy + (py - y0) * k) for px, py in st]
        if len(line) == 1:
            line.append((line[0][0] + 0.2, line[0][1]))
        pdf.polyline(line)


def build(s: dict, sig: dict, strokes) -> bytes:
    """s: our company settings. sig: as passed to terms.render_signed (with specific_approval_at). strokes: the drawn signature."""
    pdf = _Doc(format="A4")
    pdf.footer_text = _t(billing.company_line(s))
    pdf.set_margins(20, 18, 20)
    pdf.set_auto_page_break(True, margin=22)
    pdf.alias_nb_pages()
    pdf.set_title(_t(f"Wholesale terms signed by {sig['company']}"))
    pdf.set_author(_t(s["legal_name"]))
    pdf.add_page()

    pdf.set_font("Helvetica", "B", 11)
    pdf.set_text_color(*BLUE_TEXT)
    pdf.cell(0, 6, _t(s.get("trading_name") or s["legal_name"]), new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "B", 20)
    pdf.set_text_color(*INK)
    pdf.cell(0, 11, "Wholesale terms of trade", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", size=9.5)
    pdf.set_text_color(*MUTED)
    pdf.cell(0, 5, _t(f"Version {terms.VERSION} · signed copy"), new_x="LMARGIN", new_y="NEXT")
    pdf.ln(4)
    pdf.set_text_color(*INK)
    pdf.set_font("Helvetica", size=10)
    piva = f" (Partita IVA {s['vat_number']})" if s.get("vat_number") else ""
    pdf.multi_cell(0, 5, f"Between **{_md(s['legal_name'])}**{_md(piva)} and **{_md(sig['company'].rstrip('.'))}**.",
                   markdown=True, new_x="LMARGIN", new_y="NEXT")

    secs = terms.sections(s)
    for n, (title, paras) in enumerate(secs, start=1):
        pdf.ln(3)
        pdf.set_font("Helvetica", "B", 11)
        pdf.multi_cell(0, 6, _t(f"{n}. {title}"), new_x="LMARGIN", new_y="NEXT")
        pdf.set_font("Helvetica", size=9.5)
        for i, p in enumerate(paras, start=1):
            pdf.set_x(20)
            pdf.cell(8, 4.8, f"{n}.{i}")
            pdf.multi_cell(0, 4.8, _t(p), align="L", new_x="LMARGIN", new_y="NEXT")
            pdf.ln(1)

    when = time.strftime(FMT, time.gmtime(sig["signed_at"]))
    approved_at = sig.get("specific_approval_at")
    approved_when = time.strftime(FMT, time.gmtime(approved_at)) if approved_at else ""

    # Signature block, kept together on one page.
    if pdf.get_y() > pdf.h - 150:
        pdf.add_page()
    pdf.ln(6)
    top = pdf.get_y()
    pdf.set_draw_color(*BLUE)
    pdf.set_line_width(0.6)
    pdf.line(20, top, pdf.w - 20, top)
    pdf.set_xy(26, top + 5)
    pdf.set_font("Helvetica", "B", 8)
    pdf.set_text_color(*MUTED)
    pdf.cell(0, 4, "SIGNED ELECTRONICALLY", new_x="LMARGIN", new_y="NEXT")
    pdf.set_xy(26, top + 11)
    pdf.set_font("Helvetica", size=9.5)
    pdf.set_text_color(*INK)
    pdf.multi_cell(pdf.w - 52, 4.8, f"Signed for and on behalf of **{_md(sig['company'])}**, by a person confirming they are "
                                    "authorised to bind it:", markdown=True)
    _signature(pdf, strokes, 28, top + 22, 70, 18)
    pdf.set_draw_color(185, 207, 232)
    pdf.line(26, top + 42, 110, top + 42)
    pdf.set_xy(26, top + 44)
    pdf.set_font("Helvetica", "B", 10)
    pdf.cell(0, 5, _t(sig["name"]), new_x="LMARGIN", new_y="NEXT")

    # The two acceptances, each with its own time: the terms as a whole, then the clauses under art. 1341 and 1342 c.c.
    pdf.set_xy(26, top + 52)
    pdf.set_font("Helvetica", size=8.5)
    pdf.multi_cell(pdf.w - 52, 4.2, f"**Acceptance.** {_md(sig['name'])} declared having read these terms and agreed to them "
                                    f"on behalf of **{_md(sig['company'])}**, on {_md(when)}.",
                   markdown=True, new_x="LMARGIN", new_y="NEXT")
    if approved_at:
        pdf.ln(1)
        pdf.set_x(26)
        pdf.multi_cell(pdf.w - 52, 4.2, f"**Specific approval.** Under articles 1341 and 1342 of the Italian Civil Code, "
                                        f"{_md(sig['name'])} separately and specifically approved clauses "
                                        f"{_md('; '.join(terms.specific_clauses(secs)))}, on {_md(approved_when)}.",
                       markdown=True, new_x="LMARGIN", new_y="NEXT")
    pdf.ln(3)

    rows = [("Name", sig["name"]), ("Position", sig["title"]), ("Signed in as", sig["email"]), ("Date and time", when),
            ("Specific approval", approved_when),
            ("IP address", sig["ip"]), ("Signature drawn on", sig.get("via_note", "")),
            ("Terms version", terms.VERSION), ("Fingerprint", f"SHA-256 {sig['sha256']}")]
    for k, v in rows:
        if not v:
            continue
        pdf.set_x(26)
        pdf.set_font("Helvetica", size=8)
        pdf.set_text_color(*MUTED)
        pdf.cell(34, 4.2, _t(k))
        pdf.set_text_color(*INK)
        pdf.multi_cell(pdf.w - 86, 4.2, _t(v)[:220], new_x="LMARGIN", new_y="NEXT")
    pdf.ln(4)
    pdf.set_font("Helvetica", size=8)
    pdf.set_text_color(*MUTED)
    pdf.multi_cell(0, 4, _t("Signed with an electronic signature under EU Regulation 910/2014 (eIDAS) and art. 20 of the "
                            "Digital Administration Code (D.Lgs. 82/2005). The full record, including the browser details, "
                            f"is kept by {s['legal_name']}."))
    return bytes(pdf.output())
