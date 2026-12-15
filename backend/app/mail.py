"""Transactional email. Uses Resend when RESEND_API_KEY is set, otherwise logs.

Every email carries the same branded layout and a GDPR footer: who the controller is,
why the recipient got the email, where the privacy notice is, how to exercise their rights,
and the company's registered office.

Customer emails go out in the customer's language (English or Italian, see mail_text.py): users.lang, saved from the
portal's Accept-Language header, and Italian when we don't know it yet. Staff notifications are English only.
"""
import base64
import html as _html
import logging
from datetime import date
from email.utils import formataddr, parseaddr

import httpx

from . import billing, config, db
from .mail_text import DEFAULT_LANG, LANGS, MONTHS_IT, STRINGS

log = logging.getLogger("yott4.mail")

INK = "#0b1626"
MUTED = "#5f6b7a"
FAINT = "#7d8796"
ACCENT = "#0170d6"
FONT = "Helvetica,Arial,sans-serif"

COMPANY = "Yotta"
OFFICE = "Corso Bruno Buozzi 170, 80147 Napoli, Italy"
CONTACT = "b2b@yott4.com"


def _settings() -> dict | None:
    """Our company settings (trading name, Partita IVA, registered office), or None if the database can't be read."""
    try:
        with db.session() as conn:
            return billing.load_settings(conn)
    except Exception:
        log.exception("could not read the company settings for an email, using the defaults")
        return None


def user_lang(email: str) -> str:
    """The language for an email to this address: the one saved on the user ('en' or 'it'), else Italian."""
    try:
        with db.session() as conn:
            row = conn.execute("SELECT lang FROM users WHERE email = ?", ((email or "").strip().lower(),)).fetchone()
    except Exception:
        log.exception("could not read the language for an email, using the default")
        return DEFAULT_LANG
    return row["lang"] if row and row["lang"] in LANGS else DEFAULT_LANG


def _lang(lang: str | None, email: str) -> str:
    """The language a caller asked for, or the recipient's own."""
    return lang if lang in LANGS else user_lang(email)


def _t(lang: str, section: str) -> dict[str, str]:
    return STRINGS[lang][section]


def _first_name(email: str, name: str | None = None) -> str:
    """The customer's first name for the greeting: the name we were given, else the contact on their application (or
    their user name). Empty when we have none, and on any database error."""
    if name is None:
        try:
            with db.session() as conn:
                row = conn.execute(
                    "SELECT COALESCE(NULLIF(TRIM(a.contact_name), ''), u.name, '') AS name FROM users u "
                    "LEFT JOIN applications a ON a.user_id = u.id WHERE u.email = ?", ((email or "").strip().lower(),)).fetchone()
        except Exception:
            log.exception("could not read the customer's name for an email, greeting without it")
            return ""
        name = row["name"] if row else ""
    return ((name or "").split() or [""])[0]


def _greeting(t: dict[str, str], first: str) -> str:
    """'Ciao Giulia,' or 'Buongiorno,' where the section has a greeting (Italian order emails); else empty."""
    if "greeting" not in t:
        return ""
    return (t["greeting"] if first else t["greeting_anon"]).format(first=first)


def _greet_text(greeting: str) -> str:
    return f"{greeting}\n\n" if greeting else ""


def _greet_html(greeting: str) -> str:
    return f'<p style="margin:0 0 12px">{_html.escape(greeting)}</p>' if greeting else ""


def _who(s: dict | None, lang: str = "en") -> tuple[str, str]:
    """(trading name, the public company details line) for the sign-off and footer: trading name, Partita IVA and
    registered office. Emails never show the legal name, which is printed only on invoices and contracts (see
    billing.DEFAULTS); attachments such as the contract PDF may still contain it."""
    t = _t(lang, "layout")
    if not s:
        return COMPANY, f"{COMPANY} · {t['office_label']}: {t['office']}"
    details = billing.public_line(s, t["office_label"])
    if lang == "it" and details.endswith(", Italy"):
        details = details[:-len("Italy")] + "Italia"  # the saved address is written in English
    return s.get("trading_name", "").strip() or COMPANY, details


def sender(s: dict | None = None) -> str:
    """The From header: our trading name from the billing settings (Yotta until it is set) and the MAIL_FROM address.
    Never the legal name."""
    name, address = parseaddr(config.MAIL_FROM)
    s = s if s is not None else _settings()
    if s and s.get("trading_name", "").strip():
        name = s["trading_name"].strip()
    return formataddr((name or COMPANY, address))  # quotes names with commas or dots as the standard requires


def _privacy_url() -> str:
    return f"{config.SITE_URL}/privacy.html"


def _footer_text(reason: str, short: bool = False, s: dict | None = None, lang: str = "en") -> str:
    trading, details = _who(s, lang)
    t = _t(lang, "layout")
    if short:
        # Sign-in codes: same legal facts, no extra links. Short, link-light mail is less likely to be filed as junk.
        return (
            t["short_footer_head"].format(trading=trading, contact=CONTACT)
            + t["short_notice"].format(reason=reason, trading=trading, privacy=_privacy_url())
            + f"\n{details}"
        )
    return (
        t["footer_head"].format(trading=trading, contact=CONTACT, site=config.SITE_URL)
        + t["reason"].format(reason=reason) + "\n\n"
        + t["controller"].format(trading=trading, privacy=_privacy_url()) + "\n"
        + t["rights"].format(contact=CONTACT) + "\n\n"
        + f"{details}\n"
        + t["confidential"]
    )


def _wrap(body: str, reason: str, preheader: str = "", short: bool = False, s: dict | None = None, lang: str = "en") -> str:
    trading, details = (_html.escape(x) for x in _who(s, lang))
    t = _t(lang, "layout")
    # Light design to match the logo (white background). Dark text and the yott4 blue accent
    # stay readable when a mail app forces dark mode and inverts the colours.
    site = config.SITE_URL
    small = f"margin:0 0 10px;font-family:{FONT};font-size:12px;line-height:1.55;color:{FAINT}"
    link = f"color:{MUTED};text-decoration:underline"
    logo = f'<img src="{site}/email/signature-logo.png" width="133" height="40" alt="{trading}" style="display:block;border:0;width:133px;height:40px">'
    contact = CONTACT if short else f'<a href="mailto:{CONTACT}" style="color:{ACCENT};text-decoration:none">{CONTACT}</a>'
    if short:
        notes = (f'<p style="{small}">'
                 + t["short_notice_html"].format(reason=_html.escape(reason), trading=trading, privacy=_privacy_url(), link=link)
                 + "</p>")
    else:
        notes = (f'<p style="{small}">' + t["reason"].format(reason=_html.escape(reason)) + "</p>\n"
                 f'<p style="{small}">' + t["controller_html"].format(trading=trading, privacy=_privacy_url(), contact=CONTACT, link=link)
                 + "</p>\n"
                 f'<p style="{small}">' + t["confidential"] + "</p>")
    return f"""<!DOCTYPE html><html lang="{t['html_lang']}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light">
<style>:root{{color-scheme:light only}}</style><title>{trading}</title></head>
<body style="margin:0;padding:0;background:#f2f5f9">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">{_html.escape(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f5f9"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #e1e7ee;border-radius:16px">
<tr><td style="padding:28px 36px 22px;border-bottom:1px solid #edf1f6">
{logo if short else f'<a href="{site}" style="text-decoration:none">{logo}</a>'}
</td></tr>
<tr><td style="padding:30px 36px 8px;font-family:{FONT};font-size:15px;line-height:1.55;color:{INK}">
{body}
</td></tr>
<tr><td style="padding:22px 36px 30px;font-family:{FONT};font-size:14px;line-height:1.55;color:{INK}">
<p style="margin:0">{t['team_html'].format(trading=trading)}</p>
<p style="margin:2px 0 0;color:{MUTED};font-size:13px">{contact}</p>
</td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px"><tr><td style="padding:22px 36px 0;text-align:left">
{notes}
<p style="margin:16px 0 0;padding-top:14px;border-top:1px solid #dfe5ec;font-family:{FONT};font-size:11px;line-height:1.55;color:{FAINT}">{details}</p>
</td></tr></table>
</td></tr></table></body></html>"""


def send(to: str | list[str], subject: str, text: str, html: str, reason: str, preheader: str = "", reply_to: str = "",
         short: bool = False, attachments: list[tuple[str, bytes]] | None = None, lang: str = "en") -> None:
    """attachments: (filename, bytes) pairs, e.g. the signed contract PDF. lang: the language of the layout and footer
    ('en' or 'it'); the caller writes the subject, text and html in the same language."""
    lang = lang if lang in LANGS else "en"
    s = _settings()  # once per email: the From name, the controller and the company details all come from it
    text = text + _footer_text(reason, short, s, lang)
    if not config.RESEND_API_KEY:
        log.warning("[mail:log] from=%s to=%s subject=%s attachments=%s\n%s", sender(s), to, subject,
                    [f"{n} ({len(b)} bytes)" for n, b in attachments or []], text)
        return
    r = httpx.post(
        "https://api.resend.com/emails",
        headers={"Authorization": f"Bearer {config.RESEND_API_KEY}"},
        json={
            "from": sender(s),
            "to": [to] if isinstance(to, str) else list(to),
            "reply_to": reply_to or CONTACT,  # sender is no-reply; replies reach a real inbox
            "subject": subject,
            "text": text,
            "html": _wrap(html, reason, preheader, short, s, lang),
            **({"attachments": [{"filename": n, "content": base64.b64encode(b).decode()} for n, b in attachments]}
               if attachments else {}),
        },
        timeout=10,
    )
    r.raise_for_status()


def safe_send(*args, **kwargs) -> None:
    """For notifications that must never break the request that triggered them."""
    try:
        send(*args, **kwargs)
    except Exception:
        log.exception("notification email failed")


def _h1(text: str) -> str:
    return f'<h1 style="margin:0 0 14px;font-family:{FONT};font-size:22px;line-height:1.3;font-weight:700;color:{INK}">{text}</h1>'


def _button(href: str, label: str) -> str:
    return (
        f'<a href="{href}" style="display:inline-block;padding:13px 24px;border-radius:999px;background:{ACCENT};'
        f'color:#ffffff;font-family:{FONT};font-size:15px;font-weight:700;text-decoration:none">{label}</a>'
    )


def send_code(email: str, code: str, lang: str | None = None) -> None:
    """lang: the language of the page asking for the code; else the user's saved language."""
    lang = _lang(lang, email)
    t = _t(lang, "send_code")
    send(
        email,
        t["subject"].format(code=code),
        t["text"].format(code=code),
        _h1(t["h1"])
        + f"""<p style="margin:0 0 18px">{t["intro"]}</p>
<p style="margin:0 0 20px;padding:18px 0;background:#eef5fd;border:1px solid #cfe2f7;border-radius:12px;text-align:center;font-family:Menlo,Consolas,monospace;font-size:34px;letter-spacing:10px;font-weight:700;color:{INK}">{_html.escape(code)}</p>
<p style="margin:0;color:{MUTED};font-size:13px">{t["note"]}</p>""",
        reason=_t(lang, "reasons")["code"],
        preheader=t["preheader"],
        short=True,
        lang=lang,
    )


def notify_new_application(app: dict, email: str) -> None:
    e = _html.escape
    rows = [
        ("Company", app["company_name"]),
        ("Contact", f"{app['contact_name']} <{email}>"),
        ("Phone", app["phone"]),
        ("Type", app["business_type"]),
        ("Registered as", {"it_company": "Italian company", "it_sole": "Italian sole trader",
                           "eu": "Business in another EU country", "overseas": "Business outside the EU"}.get(app.get("business_form", ""), "")),
        ("VAT number", app.get("vat_number", "")),
        ("Location", f"{app['city']} {app['postcode']}, {app.get('country', '')}"),
    ]
    table = "".join(
        f'<tr><td style="padding:7px 16px 7px 0;color:{MUTED};font-size:13px;white-space:nowrap;vertical-align:top">{e(k)}</td>'
        f'<td style="padding:7px 0;font-size:14px">{e(v)}</td></tr>'
        for k, v in rows
    )
    safe_send(
        config.ADMIN_NOTIFY,
        f"New trade application: {app['company_name']}",
        "A new trade account application is waiting for review.\n\n"
        + "\n".join(f"{k}: {v}" for k, v in rows)
        + f"\n\nReview it: {config.SITE_URL}/admin",
        _h1("New trade application")
        + f'<p style="margin:0 0 16px">A new trade account application is waiting for your review.</p>'
        f'<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px;border-top:1px solid #edf1f6;width:100%">{table}</table>'
        + _button(f"{config.SITE_URL}/admin", "Review in the admin panel"),
        reason="you are an administrator of the Yotta client portal",
        preheader=f"{app['company_name']} applied for a trade account.",
    )


COUNTRY_IT = {"Italy": "Italia"}  # the form stores country names in English


def application_received(email: str, app: dict, documents: int, updated: bool = False, lang: str | None = None) -> None:
    """Confirmation to the applicant, so they know we have it and what happens next."""
    lang = _lang(lang, email)
    t = _t(lang, "application_received")
    e = _html.escape
    name = app["contact_name"].strip()
    first = name.split()[0] if name else ""
    company = app["company_name"].strip()
    dot = "" if company.endswith(".") else "."  # 'ESEMPIO S.R.L.' already ends the sentence
    italian = app.get("business_form") in ("it_company", "it_sole")
    form = app.get("business_form", "")
    country = app.get("country", "")
    if lang == "it":
        country = COUNTRY_IT.get(country, country)
    if lang == "it":  # Italian order: Via Toledo 12, 80134 Napoli, Italia
        place = f"{app['postcode']} {app['city']}".strip()
        address = ", ".join(x for x in (app["address"], place, country) if x)
    else:
        address = ", ".join(x for x in (app["address"], app["city"], app["postcode"], country) if x)
    rows = [
        (t["row_company"], app["company_name"]),
        (t["row_form"], t.get(f"form_{form}", "") if form else ""),
        (t["row_vat_it"] if italian else t["row_vat"], app.get("vat_number", "")),
        (t["row_number_it"] if italian else t["row_number"], app.get("company_number", "")),
        (t["row_sdi"], app.get("sdi_code", "")),
        (t["row_person"], f"{name}, {app.get('job_title', '')}".strip(", ")),
        (t["row_phone"], app["phone"]),
        (t["row_address"], address),
        (t["row_documents"], (t["documents_one"] if documents == 1 else t["documents"]).format(n=documents)),
    ]
    rows = [(k, v) for k, v in rows if v]
    table = "".join(
        f'<tr><td style="padding:7px 16px 7px 0;color:{MUTED};font-size:13px;white-space:nowrap;vertical-align:top">{e(k)}</td>'
        f'<td style="padding:7px 0;font-size:14px">{e(v)}</td></tr>'
        for k, v in rows
    )
    what = t["what_updated"] if updated else t["what"]
    greeting = (t["greeting"] if first else t["greeting_anon"]).format(first=first)
    steps = (t["step1"], t["step2"], t["step3"])
    safe_send(
        email,
        t["subject_updated"] if updated else t["subject"],
        f"{greeting}\n\n" + t["intro_updated" if updated else "intro"].format(what=what, company=company, dot=dot) + "\n\n"
        + "\n".join(f"{k}: {v}" for k, v in rows)
        + f"\n\n{t['next_text']}\n"
        + "\n".join(f"{i}. {s}" for i, s in enumerate(steps, 1))
        + "\n\n" + t["check"].format(url=f"{config.SITE_URL}/welcome"),
        _h1(t["h1"])
        + f"""<p style="margin:0 0 12px">{e(greeting)}</p>
<p style="margin:0 0 18px">{t["intro_updated_html" if updated else "intro_html"].format(what=e(what), company=e(company), dot=dot)}</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 22px;border-top:1px solid #edf1f6;width:100%">{table}</table>
<p style="margin:0 0 8px;font-weight:700">{t["next_html"]}</p>
<ol style="margin:0 0 22px;padding-left:20px;color:{INK}">"""
        + "".join(f'<li style="margin:0 0 6px">{e(s)}</li>' for s in steps)
        + "</ol>"
        + _button(f"{config.SITE_URL}/welcome", t["button"]),
        reason=_t(lang, "reasons")["applied"],
        preheader=t["preheader"],
        lang=lang,
    )


def notify_contact(msg: dict) -> None:
    e = _html.escape
    rows = [("From", f"{msg['name']} <{msg['email']}>"), ("Company", msg["company"] or "Not given"), ("Needs", msg["need"])]
    table = "".join(
        f'<tr><td style="padding:7px 16px 7px 0;color:{MUTED};font-size:13px;white-space:nowrap;vertical-align:top">{e(k)}</td>'
        f'<td style="padding:7px 0;font-size:14px">{e(v)}</td></tr>'
        for k, v in rows
    )
    body = msg["body"] or "(no message)"
    safe_send(
        config.ADMIN_NOTIFY,
        f"New quote request: {msg['name']} ({msg['need']})",
        "New quote request from the website. Reply to this email to answer them directly.\n\n"
        + "\n".join(f"{k}: {v}" for k, v in rows)
        + f"\n\n{body}\n\nAll messages: {config.SITE_URL}/admin",
        _h1("New quote request")
        + '<p style="margin:0 0 16px">Someone sent a request from the website. Reply to this email to answer them directly.</p>'
        f'<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 16px;border-top:1px solid #edf1f6;width:100%">{table}</table>'
        f'<div style="margin:0 0 24px;padding:14px 16px;border-radius:10px;background:#f3f6f4;font-size:14px;line-height:1.55;white-space:pre-wrap">{e(body)}</div>'
        + _button(f"{config.SITE_URL}/admin", "Open messages in the admin panel"),
        reason="you are an administrator of the Yotta client portal",
        preheader=f"{msg['name']} asked about {msg['need'].lower()}.",
        reply_to=msg["email"],
    )


def _money(p: int | None, lang: str = "en") -> str:
    """English: 1.234,56 €, the same Italian format as the portal and the invoices. Italian emails: € 1.234,56."""
    if p is None:
        return ""
    if lang == "it":
        return f"{'-' if p < 0 else ''}€ {billing.it_number(abs(p) / 100, 2)}"
    return billing.money(p)


def _date(iso: str, lang: str = "en") -> str:
    """English: the date as stored (2026-12-11). Italian: 11 dicembre 2026."""
    if lang != "it":
        return iso
    try:
        d = date.fromisoformat(iso)
    except (TypeError, ValueError):
        return iso
    return f"{d.day} {MONTHS_IT[d.month - 1]} {d.year}"


def _order_table(order: dict, lang: str = "en") -> tuple[str, str]:
    """(html, text) list of order lines at customer prices."""
    e = _html.escape
    t = _t(lang, "order_table")
    m = lambda p: _money(p, lang)
    cell = "padding:8px 10px 8px 0;font-size:14px;border-bottom:1px solid #edf1f6;vertical-align:top"
    rows = "".join(
        f'<tr><td style="{cell}">{e(i["name"])}<div style="color:{MUTED};font-size:12px">'
        f'{e(" · ".join(x for x in (i["platform"], i["region"], i["lead_time"]) if x))}</div></td>'
        f'<td style="{cell};text-align:right;white-space:nowrap">{billing.it_number(i["qty"])} × {m(i["unit_pence"])}</td>'
        f'<td style="{cell};text-align:right;white-space:nowrap;padding-right:0">{m(i["qty"] * i["unit_pence"])}</td></tr>'
        for i in order["items"]
    )
    html = (f'<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:0 0 8px;border-top:1px solid #edf1f6">{rows}</table>'
            f'<p style="margin:0 0 20px;text-align:right;font-size:16px"><b>{t["total_html"].format(total=m(order["total_pence"]))}</b>'
            f'<br><span style="color:{MUTED};font-size:12px">{t["excl_html"]}</span></p>')
    text = "\n".join(t["line_text"].format(
        qty=billing.it_number(i["qty"]), name=i["name"], price=m(i["unit_pence"]), line_total=m(i["qty"] * i["unit_pence"]),
        meta=" · ".join(x for x in (i["platform"], i["region"]) if x) or t["na"],
        details="".join(f", {x}" for x in [" · ".join(x for x in (i["platform"], i["region"], i["lead_time"]) if x)] if x))
        for i in order["items"]) + "\n" + t["total_text"].format(total=m(order["total_pence"]))
    return html, text


def notify_new_order(order: dict, email: str) -> None:
    html, text = _order_table(order)
    who = order.get("company") or email
    note = order.get("note") or ""
    safe_send(
        config.ADMIN_NOTIFY,
        f"New pre-order {order['ref']} from {who}",
        f"New pre-order {order['ref']} from {who} <{email}>.\n\n{text}\n"
        + (f"\nCustomer note: {note}\n" if note else "")
        + f"\nReview it under Shipments: {config.SITE_URL}/admin",
        _h1(f"New pre-order {order['ref']}")
        + f'<p style="margin:0 0 16px"><b>{_html.escape(who)}</b> ({_html.escape(email)}) placed a pre-order.</p>'
        + html
        + (f'<div style="margin:0 0 24px;padding:14px 16px;border-radius:10px;background:#f3f6f4;font-size:14px;white-space:pre-wrap">'
           f'<b>Note:</b> {_html.escape(note)}</div>' if note else "")
        + _button(f"{config.SITE_URL}/admin", "Review in Shipments"),
        reason="you are an administrator of the Yotta client portal",
        preheader=f"{who} ordered {_money(order['total_pence'])}.",
        reply_to=email,
    )


def order_received(order: dict, email: str, lang: str | None = None) -> None:
    lang = _lang(lang, email)
    t = _t(lang, "order_received")
    html, text = _order_table(order, lang)
    ref = order["ref"]
    proforma = f"{config.SITE_URL}/api/documents/proforma/{order['ref']}"
    greeting = _greeting(t, _first_name(email, order.get("contact") or ""))
    safe_send(
        email,
        t["subject"].format(ref=ref),
        _greet_text(greeting) + t["text"].format(ref=ref, table=text, proforma=proforma, portal=f"{config.SITE_URL}/account"),
        _h1(t["h1"])
        + _greet_html(greeting)
        + f'<p style="margin:0 0 16px">{t["intro_html"].format(ref=_html.escape(ref))}</p>'
        + html
        + _button(proforma, t["button"])
        + f'<p style="margin:16px 0 0;color:{MUTED};font-size:13px">'
        + t["track_html"].format(portal=f"{config.SITE_URL}/account", style=f"color:{ACCENT}") + "</p>",
        reason=_t(lang, "reasons")["preorder"],
        preheader=t["preheader"].format(ref=ref, total=_money(order["total_pence"], lang)),
        lang=lang,
    )


ORDER_STATUSES = ("confirmed", "shipped", "delivered", "cancelled")


def order_status(order: dict, lang: str | None = None) -> None:
    lang = _lang(lang, order["email"])
    t = _t(lang, "order_status")
    status = order["status"]
    if status not in ORDER_STATUSES:
        raise KeyError(status)
    head, line = t[f"{status}_head"], t[f"{status}_line"]
    if status == "shipped" and order.get("delivery_method") == "address" and order.get("delivery_to"):
        line += t["delivering"].format(address=order["delivery_to"].replace("\n", ", "))
    html, text = _order_table(order, lang)
    greeting = _greeting(t, _first_name(order["email"], order.get("contact") or ""))
    safe_send(
        order["email"],
        t["subject"].format(ref=order["ref"], head=head),
        _greet_text(greeting) + f"{line}\n\n{text}\n\n" + t["see"].format(url=f"{config.SITE_URL}/account"),
        _h1(t["h1"].format(head=head))
        + _greet_html(greeting)
        + f'<p style="margin:0 0 16px">{t["intro_html"].format(ref=_html.escape(order["ref"]), line=_html.escape(line))}</p>'
        + html
        + _button(f"{config.SITE_URL}/account", t["button"]),
        reason=_t(lang, "reasons")["order"],
        preheader=line,
        lang=lang,
    )


def files_ready(order: dict, lang: str | None = None) -> None:
    """Digital delivery: the files wait in the portal behind sign-in, never as attachments."""
    lang = _lang(lang, order["email"])
    t = _t(lang, "files_ready")
    e = _html.escape
    files = order["files"]
    names = "".join(f'<li style="margin:0 0 4px">{e(f["filename"])}</li>' for f in files)
    one = len(files) == 1
    n = (t["count_one"] if one else t["count"]).format(n=len(files))
    k = lambda key: t.get(f"{key}_one", t[key]) if one else t[key]  # "il file ... è pronto", "scaricarlo"
    ref = order["ref"]
    greeting = _greeting(t, _first_name(order["email"], order.get("contact") or ""))
    safe_send(
        order["email"],
        k("subject").format(ref=ref),
        _greet_text(greeting) + k("text_intro").format(ref=ref, count=n) + "\n"
        + "\n".join(f"- {f['filename']}" for f in files)
        + "\n\n" + k("text_how").format(url=f"{config.SITE_URL}/account")
        + "\n\n" + k("text_safety"),
        _h1(k("h1"))
        + _greet_html(greeting)
        + f'<p style="margin:0 0 12px">{k("intro_html").format(ref=e(ref), count=e(n))}</p>'
        + f'<ul style="margin:0 0 20px;padding-left:20px;font-size:14px">{names}</ul>'
        + _button(f"{config.SITE_URL}/account", t["button"])
        + f'<p style="margin:16px 0 0;color:{MUTED};font-size:13px">{k("safety_html")}</p>',
        reason=_t(lang, "reasons")["order"],
        preheader=t["preheader"].format(count=n, ref=ref),
        lang=lang,
    )


def _mask_name(v: str) -> str:
    """First letter and length only: the account holder can be the owner's own name, which never goes in an email."""
    v = (v or "").strip()
    return f"{v[0]}{'•' * 4} ({len(v)} characters)" if v else v


def bank_details_changed(by: str, changes: list[tuple[str, str]]) -> None:
    e = _html.escape
    changes = [(k, _mask_name(v) if k == "bank_account_name" else v) for k, v in changes]
    labels = {"bank_account_name": "Account holder", "bank_name": "Bank", "iban": "IBAN", "bic": "BIC / SWIFT"}
    rows = [(labels.get(k, k.replace("_", " ").capitalize()), v or "(removed)") for k, v in changes]
    table = "".join(
        f'<tr><td style="padding:7px 16px 7px 0;color:{MUTED};font-size:13px;white-space:nowrap">{e(k)}</td>'
        f'<td style="padding:7px 0;font-size:14px">{e(v)}</td></tr>' for k, v in rows)
    safe_send(
        config.ADMIN_NOTIFY,
        "Security alert: bank details changed in the Yotta portal",
        f"The bank details printed on invoices and pro formas were changed by {by}.\n\n"
        + "\n".join(f"{k}: {v}" for k, v in rows)
        + "\n\nIf you didn't expect this, sign in and check Settings straight away. Changed bank details are the most "
          f"common way invoice fraud starts.\n\n{config.SITE_URL}/admin",
        _h1("Bank details were changed")
        + f'<p style="margin:0 0 16px">The bank details printed on invoices and pro formas were changed by <b>{e(by)}</b>.</p>'
        f'<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 16px;border-top:1px solid #edf1f6;width:100%">{table}</table>'
        f'<p style="margin:0 0 24px;color:{MUTED}">If you didn\'t expect this, check Settings straight away. Changed bank details '
        "are the most common way invoice fraud starts.</p>"
        + _button(f"{config.SITE_URL}/admin", "Check Settings"),
        reason="you are an administrator of the Yotta client portal",
        preheader=f"Changed by {by}.",
    )


def invoice_issued(inv: dict, bank: dict, lang: str | None = None) -> None:
    lang = _lang(lang, inv["email"])
    t = _t(lang, "invoice_issued")
    link = f"{config.SITE_URL}/api/documents/invoice/{inv['number']}"
    # No "Account name" row: for a ditta individuale the account holder is the owner's own name, which never goes in
    # an email. The payee is printed on the invoice itself (the link below).
    pay = [(t["row_iban"], bank.get("iban")), (t["row_bic"], bank.get("bic")), (t["row_reference"], inv["number"])]
    pay = [(k, v) for k, v in pay if v]
    pay_text, pay_html = t["text_pay"], t["pay_html"]
    if not (bank.get("bank_account_name") and bank.get("iban")):
        pay = [(t["row_reference"], inv["number"]), (t["row_bank"], t["bank_missing"])]
        pay_text, pay_html = t["text_pay_no_bank"], t["pay_html_no_bank"]
    greeting = _greeting(t, _first_name(inv["email"]) if "greeting" in t else "")
    e = _html.escape
    gross = _money(inv["gross_pence"], lang)
    due = _date(inv["due_date"], lang)
    table = "".join(
        f'<tr><td style="padding:6px 16px 6px 0;color:{MUTED};font-size:13px;white-space:nowrap">{e(k)}</td>'
        f'<td style="padding:6px 0;font-size:14px"><b>{e(v)}</b></td></tr>' for k, v in pay)
    safe_send(
        inv["email"],
        t["subject"].format(number=inv["number"], gross=gross),
        _greet_text(greeting) + t["text_intro"].format(number=inv["number"], order_ref=inv["order_ref"], gross=gross, due=due) + "\n\n"
        + t["text_view"].format(link=link) + "\n\n" + pay_text + "\n" + "\n".join(f"{k}: {v}" for k, v in pay)
        + "\n\n" + t["text_notes"],
        _h1(t["h1"].format(number=e(inv["number"])))
        + _greet_html(greeting)
        + f'<p style="margin:0 0 16px">{t["intro_html"].format(order_ref=e(inv["order_ref"]))}</p>'
        f'<p style="margin:0 0 20px;font-size:22px"><b>{gross}</b>'
        f'<span style="color:{MUTED};font-size:14px">{t["due_html"].format(due=e(due))}</span></p>'
        f'<p style="margin:0 0 8px;color:{MUTED};font-size:13px">{pay_html}</p>'
        f'<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px;border-top:1px solid #edf1f6;width:100%">{table}</table>'
        + _button(link, t["button"])
        + f'<p style="margin:20px 0 0;color:{MUTED};font-size:13px">{t["notes_html"]}</p>',
        reason=_t(lang, "reasons")["order"],
        preheader=t["preheader"].format(gross=gross, due=due),
        lang=lang,
    )


def invite_customer(email: str, name: str = "", company: str = "", lang: str | None = None) -> None:
    """lang: usually unknown here (no user yet), so Italian; someone already registered gets their own language."""
    lang = _lang(lang, email)
    t = _t(lang, "invite_customer")
    e = _html.escape
    first = (name.split() or [""])[0]
    trading, _ = _who(_settings())
    who = trading or "Yotta"
    greeting = (t["greeting"] if first else t["greeting_anon"]).format(first=first)
    for_co = t["for_company"].format(company=company) if company else ""
    dot = "" if (company.strip() or who).endswith(".") else "."  # 'ESEMPIO S.R.L.' already ends the sentence
    safe_send(
        email,
        t["subject"].format(who=who),
        (f"{greeting}\n\n" if greeting else "") + t["invited"].format(who=who, for_company=for_co, dot=dot) + "\n\n"
        + t["how"] + "\n\n" + t["open"].format(url=f"{config.SITE_URL}/login"),
        _h1(t["h1"])
        + (f'<p style="margin:0 0 12px">{e(greeting)}</p>' if greeting else "")
        + f"""<p style="margin:0 0 12px">{t["invited_html"].format(who=e(who), for_company=e(for_co), dot=dot)}</p>
<p style="margin:0 0 24px;color:{MUTED}">{t["how"]}</p>"""
        + _button(f"{config.SITE_URL}/login", t["button"]),
        reason=_t(lang, "reasons")["invited"],
        preheader=t["preheader"],
        lang=lang,
    )


def notify_approved(email: str, company: str, name: str = "", lang: str | None = None) -> None:
    lang = _lang(lang, email)
    t = _t(lang, "notify_approved")
    e = _html.escape
    first = (name.split() or [""])[0]
    greeting = (t["greeting"] if first else t["greeting_anon"]).format(first=first)
    dot = "" if company.strip().endswith(".") else "."  # 'ESEMPIO S.R.L.' already ends the sentence
    safe_send(
        email,
        t["subject"],
        (f"{greeting}\n\n" if greeting else "") + t["good_news"].format(company=company, dot=dot) + "\n\n"
        + t["last_step"] + "\n\n" + t["sign_in"].format(url=f"{config.SITE_URL}/login"),
        _h1(t["h1"])
        + (f'<p style="margin:0 0 12px">{e(greeting)}</p>' if greeting else "")
        + f"""<p style="margin:0 0 12px">{t["good_news_html"].format(company=e(company), dot=dot)}</p>
<p style="margin:0 0 24px;color:{MUTED}">{t["last_step_html"]}</p>"""
        + _button(f"{config.SITE_URL}/login", t["button"]),
        reason=_t(lang, "reasons")["applied"],
        preheader=t["preheader"],
        lang=lang,
    )


def terms_signed(email: str, company: str, signer: str, ref: str, pdf: bytes | None = None, lang: str | None = None) -> None:
    lang = _lang(lang, email)
    t = _t(lang, "terms_signed")
    e = _html.escape
    link = f"{config.SITE_URL}/api/documents/agreement/{ref}"
    name = signer.strip()
    if lang == "it":
        name = (name.split() or [""])[0]  # "Ciao Marco," reads naturally; the full name is on the contract
    dot = "" if company.endswith(".") else "."  # "S.r.l." already ends the sentence
    greeting = t["greeting"].format(name=name)
    safe_send(
        email,
        t["subject"],
        f"{greeting}\n\n" + t["thanks"].format(company=company, dot=dot, ref=ref) + "\n\n"
        + (t["attached"] + "\n\n" if pdf else "")
        + t["online"].format(link=link) + "\n\n" + t["portal"].format(url=f"{config.SITE_URL}/account"),
        _h1(t["h1"])
        + f"""<p style="margin:0 0 12px">{e(greeting)}</p>
<p style="margin:0 0 12px">{t["thanks_html"].format(company=e(company), dot=dot, ref=e(ref))}</p>
<p style="margin:0 0 20px;color:{MUTED}">{t["keep_attached_html"] if pdf else t["keep_print_html"]}{t["find_html"]}</p>"""
        + _button(link, t["button"])
        + f'<p style="margin:20px 0 0"><a href="{config.SITE_URL}/account" style="color:{ACCENT}">{t["open_portal"]}</a></p>',
        reason=_t(lang, "reasons")["signed"],
        preheader=t["preheader"],
        attachments=[(t["filename"].format(company=company, ref=ref).replace("/", "-"), pdf)] if pdf else None,
        lang=lang,
    )
