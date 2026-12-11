"""Wholesale terms of trade, and the signed copy we keep.

Changing the wording? Bump VERSION. Every customer is then asked to sign the new version on their next
visit, and their earlier signed copies stay on file unchanged.

This is a starting draft for an Italian B2B wholesaler selling in Italy, the EU and abroad. Have an Italian
lawyer (avvocato) review it before relying on it, in particular the clauses listed in ONEROUS (shown under "Specific approval"),
which art. 1341 of the Civil Code says must be approved specifically in writing. The customer approves them with
a second, separate checkbox when signing, recorded with its own timestamp in the signed copy.
"""
import hashlib
import html
import re
import time

from . import billing, config

VERSION = "2026-12-11"


def sections(s: dict) -> list[tuple[str, list[str]]]:
    """s: our company settings (legal_name, vat_number, address, email, phone)."""
    us = s["legal_name"]
    ids = ", ".join(x for x in (f"Partita IVA {s['vat_number']}" if s.get("vat_number") else "",
                                f"REA {s['company_number']}" if s.get("company_number") else "") if x)
    out = [
        ("About these terms", [
            f"These terms apply to every sale of goods by {us}" + (f" ({ids})" if ids else "")
            + f", with registered office at {', '.join(s['address'].splitlines())} "
            "(\"we\", \"us\") to the business named in the signature block (\"you\").",
            "They apply in place of any terms you send us, including terms on purchase orders. "
            "Changes only apply if we agree them in writing.",
            "You confirm you are buying in the course of your business, for resale or use in that business, and not as a "
            "consumer under the Italian Consumer Code (D.Lgs. 206/2005).",
        ]),
        ("Your trade account", [
            "We open a trade account only after checking the company, VAT, ID and address information you give us. "
            "You confirm that everything you provided is true and complete.",
            "You will tell us in writing within 14 days if your company name, legal representative, directors or owners, "
            "registered or trading address, VAT number, SDI code or PEC address, or bank details change. We may ask for "
            "updated documents at any time, and may suspend your account until we receive them.",
            "You are responsible for everyone who signs in to the portal with your email addresses, and for keeping "
            "access to those email accounts secure.",
        ]),
        ("Orders and pre-orders", [
            "An order or pre-order placed in the portal is a proposal to buy. A contract is formed only when we confirm "
            "the order. We may decline or part-fill any order, for example where stock or allocation is limited.",
            "Pre-order quantities, prices and release dates depend on supply from manufacturers and distributors. "
            "If supply is reduced or delayed we may allocate a reduced quantity or change the delivery date, and we will "
            "tell you as soon as we can. You may cancel the affected part of the order without charge if we do.",
            "Once confirmed, you may only cancel an order with our written agreement.",
        ]),
        ("Prices and payment", [
            "Prices are in euro and exclude IVA, which we add at the applicable rate unless the sale is not taxable. "
            "Delivery charges, if any, are shown on the order or invoice.",
            "We may ask for payment before dispatch, including against a pro forma invoice. Otherwise you will pay each "
            "invoice in full, by bank transfer to the IBAN shown on the invoice, within the payment terms shown on it.",
            "We send invoices electronically through the Sistema di Interscambio (SdI) to the SDI code or PEC address "
            "you gave us. Copies are also available in the portal.",
            "Our bank details are shown in the portal and on our invoices. We will never change them by email alone. "
            "If you receive a message saying our bank details have changed, call us before paying. "
            "Payments sent to the wrong account because this check was not made do not settle our invoice.",
            "If you pay late, interest for late payment in commercial transactions accrues automatically under "
            "D.Lgs. 231/2002, together with compensation for recovery costs, and we may suspend deliveries until your "
            "account is up to date.",
            "You may not withhold or set off any amount against our invoices.",
        ]),
        ("Delivery, risk and ownership", [
            "Delivery dates are estimates. We are not liable for delays outside our reasonable control.",
            "Risk in the goods passes to you on delivery to your address, or when we hand them to your carrier if you "
            "arrange collection.",
            "Ownership of the goods stays with us until we have received payment in full for them (retention of title, "
            "art. 1523 and following of the Civil Code). Until then you keep the goods separately identifiable and "
            "insured. You may resell them in the ordinary course of business.",
        ]),
        ("EU sales, exports and VAT", [
            "For sales to another EU country without IVA (art. 41 D.L. 331/1993), your VAT number must be valid on the "
            "EU VIES register when we invoice, and you must give us proof that the goods arrived in your country "
            "(for example a signed CMR or a declaration of receipt under art. 45-bis of EU Regulation 282/2011) within "
            "30 days of delivery when we ask for it.",
            "For exports outside the EU (art. 8 D.P.R. 633/1972), you must give us the export evidence the customs "
            "authorities require when we ask for it.",
            "If that evidence is not provided, or the tax authorities decide IVA is due, you will pay us the IVA and any "
            "penalties and interest that result.",
            "You are responsible for import duties, taxes and customs formalities in the destination country, and for "
            "making sure the goods may lawfully be imported and sold there.",
        ]),
        ("Checking deliveries and faulty goods", [
            "Please check each delivery on arrival. Tell us about damaged packaging, shortages or wrong items within "
            "48 hours of delivery, with photos, and note any visible damage on the carrier's delivery record.",
            "Tell us about hidden defects within 8 days of discovering them (art. 1495 of the Civil Code). Goods that "
            "are faulty when delivered may be returned with our prior authorisation. We will repair, replace or refund "
            "them, at our choice. Manufacturer warranties pass to you where they allow it.",
            "We do not accept returns of goods that are not faulty unless we agree in writing.",
        ]),
        ("Resale and compliance", [
            "You will comply with the law that applies to your business, including consumer protection, product safety, "
            "anti-corruption, sanctions, and anti-money-laundering rules (D.Lgs. 231/2007).",
            "You will not sell the goods to any person or country subject to EU or Italian sanctions, and will respect "
            "manufacturer region, age rating (PEGI) and release-date restrictions that we tell you about.",
            "You will not use our name or trade marks, or those of the brands we supply, except to describe the goods "
            "honestly in the normal course of resale.",
        ]),
        ("Our liability", [
            "Nothing in these terms limits liability for wilful misconduct or gross negligence (art. 1229 of the Civil "
            "Code), for death or personal injury, or for anything else that cannot be limited by law.",
            "Subject to that, we are not liable for loss of profit, revenue, business or goodwill, or for any indirect "
            "or consequential loss, and our total liability under each order is limited to the price paid for that order.",
        ]),
        ("Your information", [
            "We use the information and documents you provide to open and run your account, to meet our legal and tax "
            "obligations, and to prevent fraud, under the EU General Data Protection Regulation (GDPR), as described in "
            f"our privacy notice at {config.SITE_URL}/privacy.html. We keep trading records, invoices and due diligence "
            "documents for at least ten years (art. 2220 of the Civil Code).",
        ]),
        ("Suspension and ending the account", [
            "Either of us may close your trade account with 30 days' written notice. We may suspend or close it "
            "immediately if you do not pay on time, break these terms, become insolvent, or if we reasonably suspect "
            "fraud or a breach of the law.",
            "Closing the account does not affect orders already confirmed, money owed, or clauses meant to continue, "
            "such as ownership of goods, liability and the law that applies.",
        ]),
        ("General", [
            "Events outside our reasonable control, such as supply shortages, strikes, transport disruption or "
            "manufacturer delays, excuse us from delay or failure to perform for as long as they last.",
            "You may not transfer your rights under these terms without our written consent.",
            "We may update these terms. New terms apply to orders placed after you accept them in the portal.",
            "If any part of these terms is found invalid, the rest stays in force. A failure or delay in enforcing a "
            "right is not a waiver of it.",
            "These terms are governed by Italian law. The UN Convention on Contracts for the International Sale of Goods "
            "(Vienna, 1980) does not apply. The Court of Napoli has exclusive jurisdiction.",
            f"Notices to us: {s['email']}" + (f" or PEC {s['pec']}" if s.get("pec") else "")
            + ". Notices to you: the email address of your trade account, or your PEC address.",
        ]),
    ]
    out.append(("Specific approval", [
        "Under articles 1341 and 1342 of the Italian Civil Code, the following clauses are specifically approved "
        "in writing, by ticking a separate box when signing: " + "; ".join(specific_clauses(out)) + ".",
    ]))
    return out


# Clauses that art. 1341(2) of the Civil Code says only bind if specifically approved in writing:
# (section title, paragraph number within it, short description).
ONEROUS = [
    ("Your trade account", 2, "suspension of the account until updated documents are received"),
    ("Orders and pre-orders", 1, "our right to decline or part-fill orders"),
    ("Orders and pre-orders", 2, "reduced allocation and changed delivery dates for pre-orders"),
    ("Orders and pre-orders", 3, "limits on cancelling confirmed orders"),
    ("Prices and payment", 4, "payments to the wrong bank account do not settle our invoice"),
    ("Prices and payment", 5, "suspension of deliveries for late payment"),
    ("Prices and payment", 6, "no withholding or set-off"),
    ("Delivery, risk and ownership", 1, "no liability for delays outside our control"),
    ("Delivery, risk and ownership", 3, "retention of title"),
    ("EU sales, exports and VAT", 3, "paying IVA, penalties and interest if evidence is missing"),
    ("Checking deliveries and faulty goods", 1, "48 hour time limit to report delivery problems"),
    ("Checking deliveries and faulty goods", 2, "time limit and remedies for hidden defects"),
    ("Checking deliveries and faulty goods", 3, "no returns of goods that are not faulty"),
    ("Resale and compliance", 2, "restrictions on resale"),
    ("Our liability", 2, "limitation of liability"),
    ("Suspension and ending the account", 1, "our right to suspend or close the account immediately"),
    ("General", 1, "force majeure"),
    ("General", 2, "no transfer of your rights"),
    ("General", 3, "our right to update these terms"),
    ("General", 5, "Italian law and exclusive jurisdiction of the Court of Napoli"),
]


def specific_clauses(secs: list[tuple[str, list[str]]] | None = None) -> list[str]:
    """The ONEROUS clauses as "3.1 (our right to ...)", numbered as they appear in sections()."""
    secs = secs if secs is not None else sections({"legal_name": "", "address": "", "email": ""})
    index = {t: (n, len(ps)) for n, (t, ps) in enumerate(secs, start=1)}
    out = []
    for title, para, what in ONEROUS:
        n, count = index[title]
        assert para <= count, f"{title} has no paragraph {para}"
        out.append(f"{n}.{para} ({what})")
    return out


def fingerprint(s: dict) -> str:
    text = VERSION + "\n" + "\n".join(t + "\n" + "\n".join(ps) for t, ps in sections(s))
    return hashlib.sha256(text.encode()).hexdigest()


def as_json(s: dict) -> dict:
    secs = sections(s)
    return {"version": VERSION, "seller": s["legal_name"], "specific_clauses": specific_clauses(secs),
            "sections": [{"title": t, "paragraphs": ps} for t, ps in secs]}


CSS = """
*{box-sizing:border-box}body{margin:0;background:#eef2f7;color:#0a0e16;font:14px/1.6 Helvetica,Arial,sans-serif}
.bar{max-width:820px;margin:24px auto 0;display:flex;justify-content:space-between;align-items:center;gap:12px;padding:0 4px}
.bar span{color:#5b6676;font-size:13px}.bar button{border:0;border-radius:999px;padding:10px 18px;background:#018dff;color:#0a0e16;font:600 14px Helvetica,Arial,sans-serif;cursor:pointer}
.doc{max-width:820px;margin:16px auto 40px;background:#fff;padding:48px 52px;border-radius:12px;box-shadow:0 1px 3px rgba(0,0,0,.08)}
.top{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;margin-bottom:28px}.top img{height:40px}
h1{margin:0;font-size:24px;letter-spacing:-.02em;text-align:right}.top p{margin:2px 0 0;color:#5b6676;text-align:right}
h2{font-size:15px;margin:24px 0 6px}ol{padding-left:22px;margin:0}li{margin:0 0 6px}
.sig{margin-top:32px;padding:20px 22px;border:1px solid #cfe0f5;border-radius:10px;background:#f5f9fe}
.sig h3{margin:0 0 10px;font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:#7d8796}
.sig .name{font:italic 26px Georgia,serif;margin:4px 0 10px}
.sig .drawn{margin:4px 0 0;padding:4px 0 6px;border-bottom:1px solid #b9cfe8;max-width:360px}.sig .drawn svg{display:block;max-width:100%;max-height:120px;width:auto;height:auto}
.sig .drawn+.name{font:600 14px Helvetica,Arial,sans-serif;margin:6px 0 14px}
dl{margin:0;display:grid;grid-template-columns:170px 1fr;gap:3px 12px}dt{color:#7d8796}dd{margin:0;word-break:break-word}
.foot{margin-top:28px;padding-top:14px;border-top:1px solid #e3e8ef;color:#7d8796;font-size:11.5px}
@media print{body{background:#fff}.bar{display:none}.doc{margin:0;max-width:none;box-shadow:none;border-radius:0;padding:0}@page{size:A4;margin:16mm}}
@media (max-width:640px){.doc{padding:24px}dl{grid-template-columns:1fr}.top{flex-direction:column}h1,.top p{text-align:left}}
"""


def _e(v) -> str:
    return html.escape(str(v or ""))


MAX_STROKES = 80
MAX_POINTS = 3000


def clean_strokes(raw) -> list[list[tuple[float, float]]]:
    """A drawn signature as pen strokes of (x, y) points in screen pixels. Raises ValueError if it isn't one."""
    if not isinstance(raw, list) or not 0 < len(raw) <= MAX_STROKES:
        raise ValueError("Please draw your signature")
    out, total = [], 0
    for stroke in raw:
        if not isinstance(stroke, list) or not stroke:
            raise ValueError("Please draw your signature")
        pts = []
        for p in stroke:
            if not (isinstance(p, (list, tuple)) and len(p) == 2):
                raise ValueError("Please draw your signature")
            x, y = float(p[0]), float(p[1])
            if not (0 <= x <= 4000 and 0 <= y <= 4000):
                raise ValueError("Please draw your signature")
            pts.append((round(x, 1), round(y, 1)))
        total += len(pts)
        out.append(pts)
    if total > MAX_POINTS:
        raise ValueError("That signature is too detailed. Clear it and sign again.")
    xs = [x for st in out for x, _ in st]
    ys = [y for st in out for _, y in st]
    if total < 8 or max(max(xs) - min(xs), max(ys) - min(ys)) < 30:
        raise ValueError("Your signature is too small. Please sign across the box.")
    return out


def signature_svg(strokes: list[list[tuple[float, float]]]) -> str:
    """Smooth pen lines, cropped to the signature. Built from numbers only, so it is safe to embed."""
    pad = 6
    xs = [x for st in strokes for x, _ in st]
    ys = [y for st in strokes for _, y in st]
    x0, y0 = min(xs) - pad, min(ys) - pad
    w, h = max(xs) - x0 + pad, max(ys) - y0 + pad
    paths = []
    for st in strokes:
        pts = [(x - x0, y - y0) for x, y in st]
        if len(pts) == 1:
            x, y = pts[0]
            paths.append(f"M{x:.1f} {y:.1f}l0.1 0")
            continue
        d = [f"M{pts[0][0]:.1f} {pts[0][1]:.1f}"]
        for (ax, ay), (bx, by) in zip(pts[1:], pts[2:]):
            d.append(f"Q{ax:.1f} {ay:.1f} {(ax + bx) / 2:.1f} {(ay + by) / 2:.1f}")
        d.append(f"L{pts[-1][0]:.1f} {pts[-1][1]:.1f}")
        paths.append("".join(d))
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:.1f} {h:.1f}" width="{w:.0f}" height="{h:.0f}" '
            f'role="img" aria-label="Signature"><path d="{" ".join(paths)}" fill="none" stroke="#0a0e16" stroke-width="2.6" '
            f'stroke-linecap="round" stroke-linejoin="round"/></svg>')


def strokes_from_svg(svg: str) -> list[list[tuple[float, float]]]:
    """The pen strokes back from a stored signature_svg (for redrawing a signed agreement in a PDF).
    signature_svg keeps every point: the M point, each Q control point and the final L point."""
    m = re.search(r'<path d="([^"]*)"', svg or "")
    out = []
    for part in re.findall(r"M[^M]*", m.group(1) if m else ""):
        nums = [float(n) for n in re.findall(r"-?\d+(?:\.\d+)?", part)]
        if "l" in part:  # a single dot: "M x y l0.1 0"
            out.append([(nums[0], nums[1])])
            continue
        pts = [(nums[0], nums[1])]
        qs = re.findall(r"Q([^QL]*)", part)
        for q in qs:
            a = [float(n) for n in re.findall(r"-?\d+(?:\.\d+)?", q)]
            pts.append((a[0], a[1]))
        last = re.search(r"L([^QLM]*)", part)
        if last:
            a = [float(n) for n in re.findall(r"-?\d+(?:\.\d+)?", last.group(1))]
            pts.append((a[0], a[1]))
        out.append(pts)
    if not out:
        raise ValueError("No signature drawn in this agreement")
    return out


def render_signed(s: dict, sig: dict) -> str:
    """The signed copy, stored as-is. sig: company, name, title, email, signed_at, ip, user_agent, sha256, ref,
    specific_approval_at (when the separate art. 1341/1342 box was approved), and optionally svg (the drawn
    signature, from signature_svg) and via_note (where it was drawn)."""
    fmt = "%-d %B %Y at %H:%M:%S UTC"
    when = time.strftime(fmt, time.gmtime(sig["signed_at"]))
    secs = sections(s)
    clauses = "; ".join(specific_clauses(secs))
    approved_at = sig.get("specific_approval_at")
    approved_when = time.strftime(fmt, time.gmtime(approved_at)) if approved_at else ""
    body = "".join(
        f"<h2>{n}. {_e(t)}</h2><ol>" + "".join(f"<li>{_e(p)}</li>" for p in ps) + "</ol>"
        for n, (t, ps) in enumerate(secs, start=1)
    )
    approval = (f"""<p><b>Acceptance.</b> {_e(sig['name'])} declared having read these terms and agreed to them on behalf of
<b>{_e(sig['company'])}</b>, on {_e(when)}.</p>
<p><b>Specific approval.</b> Under articles 1341 and 1342 of the Italian Civil Code, {_e(sig['name'])} separately and
specifically approved clauses {_e(clauses)}, on {_e(approved_when)}.</p>""" if approved_at else "")
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Wholesale terms signed by {_e(sig['company'])} · {_e(s['legal_name'])}</title><style>{CSS}</style></head><body>
<div class="bar"><span>Your signed copy. Use Print and choose "Save as PDF" to keep it.</span><button data-print>Print or save PDF</button></div>
<main class="doc">
<div class="top"><img src="{_e(config.SITE_URL)}/email/signature-logo.png" alt="{_e(s['legal_name'])}">
<div><h1>Wholesale terms of trade</h1><p>Version {_e(VERSION)}</p></div></div>
<p>Between <b>{_e(s['legal_name'])}</b>{f" (Partita IVA {_e(s['vat_number'])})" if s.get('vat_number') else ""} and <b>{_e(sig['company'])}</b>.</p>
{body}
<section class="sig"><h3>Signed electronically</h3>
<p>Signed for and on behalf of <b>{_e(sig['company'])}</b>, by a person confirming they are authorised to bind it:</p>
{f'<div class="drawn">{sig["svg"]}</div>' if sig.get("svg") else ""}
<p class="name">{_e(sig['name'])}</p>
{approval}
<dl>{f"<dt>Agreement</dt><dd>{_e(sig['ref'])}</dd>" if sig.get("ref") else ""}<dt>Name</dt><dd>{_e(sig['name'])}</dd><dt>Position</dt><dd>{_e(sig['title'])}</dd>
<dt>Signed in as</dt><dd>{_e(sig['email'])}</dd><dt>Date and time</dt><dd>{_e(when)}</dd>
{f"<dt>Specific approval (art. 1341, 1342 c.c.)</dt><dd>{_e(approved_when)}</dd>" if approved_at else ""}
<dt>IP address</dt><dd>{_e(sig['ip'])}</dd><dt>Browser</dt><dd>{_e(sig['user_agent'])}</dd>
{f"<dt>Signature drawn on</dt><dd>{_e(sig['via_note'])}</dd>" if sig.get("via_note") else ""}
<dt>Terms version</dt><dd>{_e(VERSION)}</dd><dt>Document fingerprint</dt><dd>SHA-256 {_e(sig['sha256'])}</dd></dl>
</section>
<p class="foot">{_e(billing.company_line(s))}
· Signed with an electronic signature under EU Regulation 910/2014 (eIDAS) and art. 20 of the Digital Administration Code (D.Lgs. 82/2005).</p>
</main><script src="/doc.js"></script></body></html>"""
