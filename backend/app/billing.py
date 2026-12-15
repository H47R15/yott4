"""Business settings, invoice documents and accounting exports for an Italian seller.

In Italy the legal B2B invoice is the electronic invoice (FatturaPA XML) sent through the Sistema di
Interscambio (SdI). The documents here are what customers see in the portal: pro formas, and courtesy copies
(copie di cortesia) of invoices and credit notes, with the same numbers, dates and amounts as the e-invoice
your accountant or e-invoicing provider sends. Invoice contents follow art. 21 D.P.R. 633/1972; company
details follow art. 2250 of the Civil Code (name, registered office, REA, share capital, Partita IVA).
Issued invoices are stored as snapshots and locked by database triggers; corrections are credit notes
(note di credito, art. 26 D.P.R. 633/1972).
"""
import csv
import html
import io
import json
import re
import time
import zipfile
from datetime import date, timedelta

from . import companies, config

STANDARD_RATE_BP = 2200  # 22.00% Italian standard IVA rate, in basis points

# legal_name is the registered name of the business (for a ditta individuale it includes the owner's own name and
# surname). It is printed ONLY on invoices, credit notes, pro formas, the contract PDF, the signed terms copy, the
# terms text shown to a signed-in customer and admin exports. Everything public uses trading_name instead: the
# website, /api/config and every other unauthenticated endpoint, email sender names, bodies, sign-offs and footers
# (use public_line() there, never company_line()), page titles and meta tags. Attachments such as the contract PDF
# and invoices may contain it. bank_account_name follows the same rule, because the account holder of a ditta
# individuale is usually the registered or owner's own name: it is printed on pro formas and invoices only, never in a
# customer email (invoice_issued leaves it out), and the staff-only bank-change alert shows it masked (mail._mask_name).
DEFAULTS = {
    "legal_name": "Yotta",
    "trading_name": "Yotta",
    "address": "Corso Bruno Buozzi 170\n80147 Napoli NA\nItaly",
    "vat_number": "",
    "tax_code": "",
    "company_number": "",
    "share_capital": "",
    "pec": "",
    "email": "b2b@yott4.com",
    "phone": "",
    "website": "yott4.com",
    "bank_account_name": "",
    "bank_name": "",
    "iban": "",
    "bic": "",
    "payment_terms_days": "30",
    "invoice_note": "",
}
BANK_KEYS = ("bank_account_name", "bank_name", "iban", "bic")
LIMITS = {"address": 300, "invoice_note": 500}


# ───────────── settings ─────────────

def load_settings(conn) -> dict:
    s = dict(DEFAULTS)
    s.update({r["key"]: r["value"] for r in conn.execute("SELECT key, value FROM settings") if r["key"] in DEFAULTS})
    return s


def _iban_ok(iban: str) -> bool:
    if not re.fullmatch(r"[A-Z]{2}\d{2}[A-Z0-9]{10,30}", iban):
        return False
    digits = "".join(str(int(c, 36)) for c in iban[4:] + iban[:4])
    return int(digits) % 97 == 1


def clean_setting(key: str, value: str) -> str:
    """Normalise one setting. Raises ValueError with a message people can act on."""
    if key not in DEFAULTS:
        raise ValueError(f"Unknown setting {key}")
    v = (value or "").strip()
    if len(v) > LIMITS.get(key, 120):
        raise ValueError(f"{key.replace('_', ' ').capitalize()} is too long")
    if key not in ("address", "invoice_note"):
        v = " ".join(v.split())
    if key == "iban" and v:
        v = re.sub(r"\s", "", v).upper()
        if not _iban_ok(v):
            raise ValueError("That IBAN doesn't look right. Check it against your bank statement")
        v = " ".join(v[i:i + 4] for i in range(0, len(v), 4))
    elif key == "bic" and v:
        v = v.replace(" ", "").upper()
        if not re.fullmatch(r"[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?", v):
            raise ValueError("BIC/SWIFT must be 8 or 11 characters")
    elif key == "vat_number" and v:
        cc, n = companies.split(v, "IT")
        if cc != "IT" or not companies.partita_iva_ok(n):
            raise ValueError("Partita IVA must be IT followed by 11 digits, like IT01234567890")
        v = f"IT{n}"
    elif key == "tax_code" and v:
        v = v.replace(" ", "").upper()
        if not re.fullmatch(r"\d{11}|[A-Z]{6}\d{2}[A-Z]\d{2}[A-Z]\d{3}[A-Z]", v):
            raise ValueError("Codice fiscale is 11 digits for a company, or 16 characters for a person")
    elif key == "company_number" and v:
        v = v.replace(" ", "").upper()
        m = re.fullmatch(r"([A-Z]{2})-?(\d{1,7})", v)
        if not m:
            raise ValueError("REA number is the province and a number, like NA-1234567")
        v = f"{m.group(1)}-{m.group(2)}"
    elif key == "pec" and v:
        v = v.lower()
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[a-z]{2,}", v):
            raise ValueError("PEC must be an email address, like yott4@pec.it")
    elif key == "payment_terms_days":
        if not v.isdigit() or not 0 <= int(v) <= 120:
            raise ValueError("Payment terms must be between 0 and 120 days")
    return v


def mask(key: str, v: str) -> str:
    if key == "iban" and len(v) > 4:
        return "•" * 4 + v.replace(" ", "")[-4:]
    return v


def vat_registered(s: dict) -> bool:
    return bool(s.get("vat_number"))


def bank_ready(s: dict) -> bool:
    return bool(s.get("bank_account_name") and s.get("iban"))


def seller_snapshot(s: dict) -> dict:
    return {k: s[k] for k in ("legal_name", "trading_name", "address", "vat_number", "tax_code", "company_number",
                              "share_capital", "pec", "email", "phone", "website")}


def bank_snapshot(s: dict) -> dict:
    return {k: s[k] for k in BANK_KEYS} | {"payment_terms_days": s["payment_terms_days"], "invoice_note": s["invoice_note"]}


# ───────────── money and IVA ─────────────

def vat_for(net_cents: int, rate_bp: int) -> int:
    """IVA on the invoice total, rounded half up to the cent."""
    return (abs(net_cents) * rate_bp + 5000) // 10000 * (1 if net_cents >= 0 else -1)


def it_number(n: int | float, decimals: int = 0) -> str:
    """Italian number format: 1.234,56 (dot for thousands, comma for decimals), the same as the portal."""
    return f"{n:,.{decimals}f}".replace(",", "\x00").replace(".", ",").replace("\x00", ".")


def money(p: int) -> str:
    """1.234,56 € (and -1.234,56 € on credit notes), matching money() in the portal."""
    sign = "-" if p < 0 else ""
    return f"{sign}{it_number(abs(p) / 100, 2)} €"


def pct(bp: int) -> str:
    return f"{bp / 100:g}%".replace(".", ",")


def today() -> str:
    return date.today().isoformat()


def add_days(iso: str, days: int) -> str:
    return (date.fromisoformat(iso) + timedelta(days=days)).isoformat()


def nice_date(iso: str) -> str:
    return date.fromisoformat(iso).strftime("%-d %B %Y") if iso else ""


# Invoices are Y4-<year>-<n> and credit notes Y4-CN-<year>-<n>. Each has its own count, starting at 3301 and
# running on in sequence (never reset, never skipped).
FIRST_SEQ = 3301


def next_seq(conn, kind: str) -> int:
    seq = max(conn.execute("SELECT COALESCE(MAX(seq), 0) + 1 FROM invoices WHERE kind = ?", (kind,)).fetchone()[0], FIRST_SEQ)
    # Credit notes briefly shared the invoice count (Y4-<year>-<n>); never reuse a number one of them took.
    while conn.execute("SELECT 1 FROM invoices WHERE number = ?", (number_for(kind, seq),)).fetchone():
        seq += 1
    return seq


def number_for(kind: str, seq: int) -> str:
    """Italian invoice numbers run in sequence; the year keeps them unique across years."""
    return f"Y4-{date.today().year}-{seq}" if kind == "invoice" else f"Y4-CN-{date.today().year}-{seq}"


def is_eu(country: str) -> bool:
    cc = companies.country_code(country)
    return bool(cc) and cc != "IT"


TREATMENTS = ("standard", "zero", "reverse", "none")
BOLLO_THRESHOLD_CENTS = 7747  # stamp duty is due on documents without IVA above €77.47
BOLLO_NOTE = "Imposta di bollo di €2,00 assolta in modo virtuale (art. 15 D.P.R. 642/1972, D.M. 17 giugno 2014)."


def default_treatment(buyer: dict, settings: dict) -> str:
    """The IVA treatment an invoice to this buyer would normally get. Pro formas use it too, so they match the invoice."""
    if not vat_registered(settings):
        return "none"
    country = (buyer.get("country") or "").strip()
    cc = companies.country_code(country)
    if cc and cc != "IT":
        return "zero" if buyer.get("vat_number") else "standard"
    if country and not cc:
        return "zero"  # outside the EU: export
    return "standard"


def bollo_due(treatment: str, buyer: dict, net_cents: int) -> bool:
    """Stamp duty: exports (art. 8) above €77.47. Intra-EU supplies (art. 41 D.L. 331/1993) are exempt under
    art. 66, comma 1 of the same decree, and reverse charge invoices carry IVA (paid by the customer), so no bollo."""
    return treatment == "zero" and not is_eu(buyer.get("country", "")) and abs(net_cents) > BOLLO_THRESHOLD_CENTS


def treatment_note(treatment: str, buyer: dict, seller: dict, net_cents: int = 0) -> str:
    bollo = (" " + BOLLO_NOTE) if bollo_due(treatment, buyer, net_cents) else ""
    if treatment == "zero":
        if is_eu(buyer.get("country", "")):
            return ("Non-taxable intra-EU supply of goods (operazione non imponibile), art. 41 D.L. 331/1993. "
                    "The customer accounts for VAT in their own country (reverse charge)." + bollo)
        return ("Non-taxable export (operazione non imponibile), art. 8, comma 1, lett. a) D.P.R. 633/1972." + bollo)
    if treatment == "reverse":
        return ("Inversione contabile (reverse charge), art. 17, comma 6, lett. c) and c-bis) D.P.R. 633/1972: "
                "mobile phones, game consoles, tablets, PCs and laptops sold to a reseller. No IVA is charged on this invoice: "
                "the customer adds IVA and records it in both their sales and purchase registers.")
    if treatment == "none":
        return (f"No IVA charged: {seller['legal_name']}'s Partita IVA isn't set in the portal yet, "
                "so this document has no fiscal value.")
    return ""


# ───────────── documents (HTML, print or save as PDF) ─────────────

CSS = """
*{box-sizing:border-box}body{margin:0;background:#eef2f7;color:#0a0e16;font:14px/1.5 Helvetica,Arial,sans-serif}
.bar{max-width:820px;margin:24px auto 0;display:flex;justify-content:space-between;align-items:center;gap:12px;padding:0 4px}
.bar span{color:#5b6676;font-size:13px}.bar button{border:0;border-radius:999px;padding:10px 18px;background:#018dff;color:#0a0e16;font:600 14px Helvetica,Arial,sans-serif;cursor:pointer}
.doc{max-width:820px;margin:16px auto 40px;background:#fff;padding:48px 52px;border-radius:12px;box-shadow:0 1px 3px rgba(0,0,0,.08)}
.top{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;margin-bottom:32px}
.top img{height:40px}.title{text-align:right}.title h1{margin:0;font-size:26px;letter-spacing:-.02em}.title p{margin:2px 0 0;color:#5b6676}
.stamp{display:inline-block;margin-top:8px;padding:3px 10px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase}
.stamp.pro{background:#fff1d6;color:#8a5200}.stamp.paid{background:#dcebff;color:#0068c9}.stamp.cn{background:#fde4e0;color:#a3321f}
.parties{display:grid;grid-template-columns:1fr 1fr 1fr;gap:24px;margin-bottom:28px}
.parties h3,.pay h3{margin:0 0 6px;font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:#7d8796}
.parties p{margin:0;white-space:pre-line}
dl{margin:0;display:grid;grid-template-columns:auto 1fr;gap:2px 12px}dt{color:#7d8796}dd{margin:0;text-align:right}
table{width:100%;border-collapse:collapse;margin-bottom:16px}
th{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#7d8796;text-align:left;padding:8px 6px;border-bottom:2px solid #0a0e16}
td{padding:10px 6px;border-bottom:1px solid #e3e8ef;vertical-align:top}td small{display:block;color:#7d8796;font-size:12px}
.r{text-align:right;white-space:nowrap}
.totals{margin-left:auto;width:300px}.totals div{display:flex;justify-content:space-between;padding:4px 0}
.totals .grand{border-top:2px solid #0a0e16;margin-top:6px;padding-top:8px;font-size:17px;font-weight:700}
.note{margin:18px 0 0;padding:12px 14px;border-radius:8px;background:#f2f5f9;font-size:13px}
.pay{margin-top:28px;padding:18px 20px;border:1px solid #cfe0f5;border-radius:10px;background:#f5f9fe}
.pay .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px 20px}.pay b{display:block;font-size:15px}.pay span{font-size:11px;color:#7d8796;text-transform:uppercase;letter-spacing:.08em}
.foot{margin-top:28px;padding-top:14px;border-top:1px solid #e3e8ef;color:#7d8796;font-size:11.5px}
@media print{body{background:#fff}.bar{display:none}.doc{margin:0;max-width:none;box-shadow:none;border-radius:0;padding:0}@page{size:A4;margin:16mm}}
@media (max-width:640px){.doc{padding:24px}.parties{grid-template-columns:1fr}.pay .grid{grid-template-columns:1fr}.top{flex-direction:column}.title{text-align:left}}
"""


def _e(v) -> str:
    return html.escape(str(v or ""))


def company_line(s: dict) -> str:
    """The details an Italian company must show (art. 2250 c.c.), in one line. Contains the legal name, so it is
    for invoices, pro formas and contracts only; emails and anything public use public_line()."""
    parts = [s["legal_name"]]
    if s.get("vat_number"):
        parts.append(f"P.IVA {s['vat_number']}")
    if s.get("tax_code") and s.get("tax_code") != s.get("vat_number", "")[2:]:
        parts.append(f"C.F. {s['tax_code']}")
    if s.get("company_number"):
        parts.append(f"REA {s['company_number']}")
    if s.get("share_capital"):
        parts.append(f"Share capital {s['share_capital']}")
    parts.append(f"Registered office: {s['address'].replace(chr(10), ', ')}")
    if s.get("pec"):
        parts.append(f"PEC {s['pec']}")
    return " · ".join(parts)


def public_line(s: dict, office_label: str = "Registered office") -> str:
    """The company details for emails and other public text: trading name, Partita IVA and registered office.
    Never the legal name (see DEFAULTS). office_label: "Sede legale" in Italian emails."""
    parts = [s.get("trading_name", "").strip() or DEFAULTS["trading_name"]]
    if s.get("vat_number"):
        parts.append(f"P.IVA {s['vat_number']}")
    parts.append(f"{office_label}: {(s.get('address') or DEFAULTS['address']).replace(chr(10), ', ')}")
    return " · ".join(parts)


def render(doc: dict) -> str:
    """doc: kind (invoice|credit|proforma), number, issue_date, supply_date, due_date, order_ref, seller, buyer,
    bank, lines, net, vat, gross, rate_bp, treatment, status, paid_date, credits_number, reason."""
    s, b, bank = doc["seller"], doc["buyer"], doc["bank"]
    kind = doc["kind"]
    title = {"invoice": "Invoice", "credit": "Credit note", "proforma": "Pro forma invoice"}[kind]
    stamp = ""
    if kind == "proforma":
        stamp = '<span class="stamp pro">Not an invoice</span>'
    elif kind == "credit":
        stamp = '<span class="stamp cn">Credit note</span>'
    elif doc.get("status") == "paid":
        stamp = f'<span class="stamp paid">Paid {nice_date(doc.get("paid_date", ""))}</span>'

    meta = [("Number", doc["number"]), ("Date", nice_date(doc["issue_date"]))]
    if kind != "proforma" and doc.get("supply_date") and doc["supply_date"] != doc["issue_date"]:
        meta.append(("Date of supply", nice_date(doc["supply_date"])))
    # A pro forma's number is the order number with PF- in front, so the order row would only repeat it.
    if doc.get("order_ref") and not (kind == "proforma" and doc["number"] == f"PF-{doc['order_ref']}"):
        meta.append(("Order", doc["order_ref"]))
    if kind == "credit" and doc.get("credits_number"):
        meta.append(("Credits", doc["credits_number"]))
    if kind != "credit" and doc.get("due_date"):
        meta.append(("Payment due", nice_date(doc["due_date"])))

    seller = "\n".join(x for x in (s["legal_name"], s["address"], f"P.IVA {s['vat_number']}" if s.get("vat_number") else "",
                                   s.get("email"), s.get("phone")) if x)
    sdi = b.get("sdi_code", "")
    buyer = "\n".join(x for x in (b.get("company"), b.get("contact"), b.get("address"), b.get("country"),
                                  f"VAT no. {b['vat_number']}" if b.get("vat_number") else "",
                                  f"Reg. no. {b['company_number']}" if b.get("company_number") else "",
                                  (f"PEC {sdi}" if "@" in sdi else f"SDI code {sdi}") if sdi else "", b.get("email")) if x)

    show_vat = doc["treatment"] != "none"
    rows = "".join(
        f"<tr><td>{_e(l['name'])}<small>{_e(' · '.join(x for x in (l.get('sku'), l.get('platform'), l.get('region')) if x))}</small></td>"
        f"<td class='r'>{it_number(l['qty'])}</td><td class='r'>{money(l['unit_pence'])}</td>"
        + (f"<td class='r'>{pct(doc['rate_bp']) if doc['treatment'] == 'standard' else 'RC' if doc['treatment'] == 'reverse' else 'N.I.'}</td>" if show_vat else "")
        + f"<td class='r'>{money(l['unit_pence'] * l['qty'] * (-1 if kind == 'credit' else 1))}</td></tr>"
        for l in doc["lines"]
    )
    head = ("<tr><th>Description</th><th class='r'>Qty</th><th class='r'>Unit price"
            + (" (ex IVA)" if show_vat else "") + "</th>" + ("<th class='r'>IVA</th>" if show_vat else "")
            + "<th class='r'>Amount" + (" (ex IVA)" if show_vat else "") + "</th></tr>")
    totals = (f"<div><span>{'Taxable amount' if show_vat else 'Subtotal'}</span><span>{money(doc['net'])}</span></div>"
              + (f"<div><span>IVA at {pct(doc['rate_bp'])}</span><span>{money(doc['vat'])}</span></div>" if doc["treatment"] == "standard" else "")
              + f"<div class='grand'><span>{'Total credit' if kind == 'credit' else 'Total due' if kind != 'proforma' else 'Total'}</span><span>{money(doc['gross'])}</span></div>")

    notes = []
    tn = treatment_note(doc["treatment"], b, s, doc["net"])
    if tn:
        notes.append(_e(tn))
    if kind == "proforma":
        notes.append("This pro forma is a request for payment, not an invoice, and can't be used to deduct IVA. "
                     "We'll issue the electronic invoice when your order is confirmed. Prices and availability are confirmed by our team.")
    else:
        where = f" to {'PEC' if '@' in sdi else 'SDI code'} {_e(sdi)}" if sdi else ""
        notes.append(f"Courtesy copy (copia di cortesia). The legal document is the electronic "
                     f"{'invoice' if kind == 'invoice' else 'credit note'} sent through the Sistema di Interscambio (SdI){where}.")
    if kind == "credit":
        notes.append(f"This credit note cancels {_e(doc.get('credits_number'))}" + (f": {_e(doc['reason'])}" if doc.get("reason") else "."))
    if bank.get("invoice_note"):
        notes.append(_e(bank["invoice_note"]))
    notes_html = "".join(f'<p class="note">{n}</p>' for n in notes)

    pay = ""
    if kind != "credit" and doc.get("status") != "paid":
        ref = doc["number"] if kind != "proforma" else doc.get("order_ref") or doc["number"]
        cells = [("Account name", bank.get("bank_account_name")), ("Bank", bank.get("bank_name")),
                 ("IBAN", bank.get("iban")), ("BIC / SWIFT", bank.get("bic")), ("Payment reference", ref)]
        if not (bank.get("bank_account_name") and bank.get("iban")):
            # No bank details saved yet: never print guessed numbers, ask the customer to contact us.
            contact = " or ".join(x for x in (s.get("email"), s.get("phone")) if x)
            cells = [("Payment reference", ref), ("Bank details", f"Ask us: {contact}")]
        grid = "".join(f"<div><span>{k}</span><b>{_e(v)}</b></div>" for k, v in cells if v)
        terms = bank.get("payment_terms_days") or "30"
        pay = (f'<div class="pay"><h3>How to pay</h3><div class="grid">{grid}</div>'
               + (f'<p style="margin:12px 0 0;font-size:13px">Please pay by bank transfer within {terms} days and use the reference above. '
                  'Late payments accrue interest under D.Lgs. 231/2002 (late payment in commercial transactions).</p>'
                  if kind == "invoice" else '<p style="margin:12px 0 0;font-size:13px">Use the reference above so we can match your payment.</p>')
               + "</div>") if grid else ""

    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>{_e(title)} {_e(doc['number'])} · {_e(s['legal_name'])}</title><style>{CSS}</style></head><body>
<div class="bar"><span>Use Print and choose "Save as PDF" to keep a copy.</span><button type="button" data-print>Print or save PDF</button></div>
<main class="doc">
<div class="top"><img src="{config.SITE_URL}/email/signature-logo.png" alt="{_e(s['trading_name'] or s['legal_name'])}">
<div class="title"><h1>{_e(title)}</h1>{stamp}</div></div>
<div class="parties"><div><h3>From</h3><p>{_e(seller)}</p></div><div><h3>{'Bill to' if kind != 'credit' else 'Credit to'}</h3><p>{_e(buyer)}</p></div>
<div><h3>Details</h3><dl>{''.join(f'<dt>{k}</dt><dd>{_e(v)}</dd>' for k, v in meta)}</dl></div></div>
<table><thead>{head}</thead><tbody>{rows}</tbody></table>
<div class="totals">{totals}</div>
{notes_html}{pay}
<p class="foot">{_e(company_line(s))}</p>
</main><script src="/doc.js"></script></body></html>"""


def doc_from_invoice(r) -> dict:
    return {
        "kind": r["kind"], "number": r["number"], "issue_date": r["issue_date"], "supply_date": r["supply_date"],
        "due_date": r["due_date"], "order_ref": (r["order_ref"] if "order_ref" in r.keys() else ""),
        "seller": json.loads(r["seller_json"]), "buyer": json.loads(r["buyer_json"]), "bank": json.loads(r["bank_json"]),
        "lines": json.loads(r["lines_json"]), "net": r["net_pence"], "vat": r["vat_pence"], "gross": r["gross_pence"],
        "rate_bp": r["vat_rate_bp"], "treatment": r["vat_treatment"], "status": r["status"], "paid_date": r["paid_date"],
        "credits_number": r["credits_number"] if "credits_number" in r.keys() else "", "reason": r["reason"],
    }


# ───────────── exports for the accountant (commercialista) ─────────────

LEDGER_COLS = ["Type", "Number", "Issue date", "Date of supply", "Due date", "Order", "Credits invoice", "Customer",
               "Customer email", "Customer VAT no.", "SDI code or PEC", "Customer country", "IVA treatment", "IVA rate %",
               "Taxable EUR", "IVA EUR", "Total EUR", "Status", "Paid date"]


def _safe(v) -> str:
    v = "" if v is None else str(v)
    return "'" + v if v[:1] in ("=", "+", "-", "@", "\t", "\r") and not re.fullmatch(r"-?\d+(\.\d+)?", v) else v


def _treatment_label(treatment: str, country: str) -> str:
    if treatment == "standard":
        return "Taxable 22%"
    if treatment == "zero":
        return "Non-taxable intra-EU, art. 41 DL 331/93" if is_eu(country) else "Non-taxable export, art. 8 DPR 633/72"
    if treatment == "reverse":
        return "Reverse charge, art. 17 c.6 lett. c) and c-bis) DPR 633/72"
    return "No IVA (Partita IVA not set)"


def ledger_csv(rows) -> str:
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\r\n")
    w.writerow(LEDGER_COLS)
    for r in rows:
        b = json.loads(r["buyer_json"])
        w.writerow([_safe(x) for x in (
            "Invoice" if r["kind"] == "invoice" else "Credit note", r["number"], r["issue_date"], r["supply_date"], r["due_date"],
            (r["order_ref"] if "order_ref" in r.keys() else ""), r["credits_number"] or "", b.get("company") or b.get("contact"),
            b.get("email"), b.get("vat_number"), b.get("sdi_code"), b.get("country"),
            _treatment_label(r["vat_treatment"], b.get("country", "")),
            f"{r['vat_rate_bp'] / 100:.2f}", f"{r['net_pence'] / 100:.2f}", f"{r['vat_pence'] / 100:.2f}", f"{r['gross_pence'] / 100:.2f}",
            r["status"], r["paid_date"],
        )])
    return "﻿" + out.getvalue()


def vat_summary(rows) -> dict:
    """Sales side of the periodic IVA return (LIPE): taxable sales and IVA due, from documents by date of supply.
    Keys box1/box6 are kept for the admin screen: box1 is IVA due, box6 is total sales excluding IVA."""
    zero = [r for r in rows if r["vat_treatment"] == "zero"]
    eu = [r for r in zero if is_eu(json.loads(r["buyer_json"]).get("country", ""))]
    return {
        "box1": sum(r["vat_pence"] for r in rows), "box6": sum(r["net_pence"] for r in rows),
        "standard_net": sum(r["net_pence"] for r in rows if r["vat_treatment"] == "standard"),
        "zero_net": sum(r["net_pence"] for r in zero),
        "eu_net": sum(r["net_pence"] for r in eu),
        "export_net": sum(r["net_pence"] for r in zero) - sum(r["net_pence"] for r in eu),
        "reverse_net": sum(r["net_pence"] for r in rows if r["vat_treatment"] == "reverse"),
        "outside_net": sum(r["net_pence"] for r in rows if r["vat_treatment"] == "none"),
        "invoices": sum(1 for r in rows if r["kind"] == "invoice"),
        "credits": sum(1 for r in rows if r["kind"] == "credit"),
        "gross": sum(r["gross_pence"] for r in rows),
    }


def intra_eu_csv(rows) -> str:
    """Intra-EU sales per customer VAT number, for the Intrastat sales list (elenco cessioni)."""
    by = {}
    for r in rows:
        b = json.loads(r["buyer_json"])
        if r["vat_treatment"] != "zero" or not is_eu(b.get("country", "")):
            continue
        k = b.get("vat_number") or "(missing)"
        by.setdefault(k, {"customer": b.get("company") or b.get("contact"), "country": b.get("country"), "net": 0, "docs": 0})
        by[k]["net"] += r["net_pence"]
        by[k]["docs"] += 1
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\r\n")
    w.writerow(["Customer VAT no.", "Customer", "Country", "Documents", "Net EUR"])
    for k, v in sorted(by.items()):
        w.writerow([_safe(x) for x in (k, v["customer"], v["country"], v["docs"], f"{v['net'] / 100:.2f}")])
    return "﻿" + out.getvalue()


def summary_csv(frm: str, to: str, v: dict, legal_name: str = "Yotta") -> str:
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\r\n")
    w.writerow([f"{legal_name}: IVA summary (sales)", f"{frm} to {to}"])
    w.writerow([])
    w.writerow(["", "Description", "EUR"])
    w.writerow(["VP2", "Total sales excluding IVA (operazioni attive)", f"{v['box6'] / 100:.2f}"])
    w.writerow(["VP4", "IVA due on sales (IVA esigibile)", f"{v['box1'] / 100:.2f}"])
    w.writerow([])
    w.writerow(["", "of which taxable at 22% (net)", f"{v['standard_net'] / 100:.2f}"])
    w.writerow(["", "of which non-taxable intra-EU, art. 41 DL 331/93 (net)", f"{v['eu_net'] / 100:.2f}"])
    w.writerow(["", "of which non-taxable exports, art. 8 DPR 633/72 (net)", f"{v['export_net'] / 100:.2f}"])
    w.writerow(["", "of which reverse charge to Italian resellers, art. 17 c.6 lett. c) and c-bis) DPR 633/72 (net, IVA paid by the customer)",
                f"{v.get('reverse_net', 0) / 100:.2f}"])
    w.writerow(["", "of which without IVA, Partita IVA not set (net)", f"{v['outside_net'] / 100:.2f}"])
    w.writerow([])
    w.writerow(["Note", "Purchases and any sales made outside this portal are not included. Your accountant adds them "
                        "and checks these figures against the e-invoices on the SdI before filing."])
    return "﻿" + out.getvalue()


def documents_zip(rows, extra: dict[str, str], legal_name: str = "Yotta") -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for r in rows:
            z.writestr(f"{'invoices' if r['kind'] == 'invoice' else 'credit-notes'}/{r['number']}.html", render(doc_from_invoice(r)))
        for name, body in extra.items():
            z.writestr(name, body)
        z.writestr("README.txt", f"{legal_name} sales records exported {time.strftime('%Y-%m-%d %H:%M')}.\r\n\r\n"
                   "These are courtesy copies. The legal invoices are the electronic invoices on the SdI.\r\n"
                   "Open any document in a browser and use Print > Save as PDF if you need a PDF.\r\n"
                   "sales-ledger.csv lists every invoice and credit note in the period; iva-summary.csv gives the sales "
                   "side of the periodic IVA return; intra-eu-sales.csv lists EU sales per customer for Intrastat.\r\n"
                   "Keep accounting records for at least 10 years (art. 2220 Civil Code).\r\n")
    return buf.getvalue()
