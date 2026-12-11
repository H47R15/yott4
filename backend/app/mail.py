"""Transactional email. Uses Resend when RESEND_API_KEY is set, otherwise logs.

Every email carries the same branded layout and a GDPR footer: who the controller is,
why the recipient got the email, where the privacy notice is, how to exercise their rights,
and the company's registered office.
"""
import base64
import html as _html
import logging
from email.utils import formataddr, parseaddr

import httpx

from . import billing, config, db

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


def _who(s: dict | None) -> tuple[str, str]:
    """(trading name, the public company details line) for the sign-off and footer: trading name, Partita IVA and
    registered office. Emails never show the legal name, which is printed only on invoices and contracts (see
    billing.DEFAULTS); attachments such as the contract PDF may still contain it."""
    if not s:
        return COMPANY, f"{COMPANY} · Registered office: {OFFICE}"
    return s.get("trading_name", "").strip() or COMPANY, billing.public_line(s)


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


def _footer_text(reason: str, short: bool = False, s: dict | None = None) -> str:
    trading, details = _who(s)
    if short:
        # Sign-in codes: same legal facts, no extra links. Short, link-light mail is less likely to be filed as junk.
        return (
            "\n\n--\n"
            f"{trading} · {CONTACT}\n"
            f"You're receiving this email because {reason}. {trading} handles your data under the EU GDPR, "
            f"as explained in our privacy notice: {_privacy_url()}\n"
            f"{details}"
        )
    return (
        "\n\n--\n"
        f"The {trading} team\n{CONTACT} · {config.SITE_URL}\n\n"
        f"You're receiving this email because {reason}. It's a service email about your account, "
        "not marketing, so there's nothing to unsubscribe from.\n\n"
        f"{trading} is the controller of your personal data, which we handle under the EU General Data Protection "
        f"Regulation (GDPR). Privacy notice: {_privacy_url()}\n"
        f"To access, correct or delete your data, or object to how we use it, email {CONTACT}. "
        "You can also complain to the Garante per la protezione dei dati personali: https://www.garanteprivacy.it/\n\n"
        f"{details}\n"
        "This email is confidential and meant only for the person it was sent to. If you got it by mistake, "
        "please tell us and delete it."
    )


def _wrap(body: str, reason: str, preheader: str = "", short: bool = False, s: dict | None = None) -> str:
    trading, details = (_html.escape(x) for x in _who(s))
    # Light design to match the logo (white background). Dark text and the yott4 blue accent
    # stay readable when a mail app forces dark mode and inverts the colours.
    site = config.SITE_URL
    small = f"margin:0 0 10px;font-family:{FONT};font-size:12px;line-height:1.55;color:{FAINT}"
    link = f"color:{MUTED};text-decoration:underline"
    logo = f'<img src="{site}/email/signature-logo.png" width="133" height="40" alt="{trading}" style="display:block;border:0;width:133px;height:40px">'
    contact = CONTACT if short else f'<a href="mailto:{CONTACT}" style="color:{ACCENT};text-decoration:none">{CONTACT}</a>'
    if short:
        notes = (f'<p style="{small}">You\'re receiving this email because {_html.escape(reason)}. {trading} handles your data under the EU GDPR, '
                 f'as explained in our <a href="{_privacy_url()}" style="{link}">privacy notice</a>.</p>')
    else:
        notes = f"""<p style="{small}">You're receiving this email because {_html.escape(reason)}. It's a service email about your account, not marketing, so there's nothing to unsubscribe from.</p>
<p style="{small}">{trading} is the controller of your personal data, which we handle under the EU General Data Protection Regulation (GDPR). Read our <a href="{_privacy_url()}" style="{link}">privacy notice</a>. To access, correct or delete your data, or object to how we use it, email <a href="mailto:{CONTACT}" style="{link}">{CONTACT}</a>. You can also complain to the <a href="https://www.garanteprivacy.it/" style="{link}">Garante per la protezione dei dati personali</a>.</p>
<p style="{small}">This email is confidential and meant only for the person it was sent to. If you got it by mistake, please tell us and delete it.</p>"""
    return f"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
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
<p style="margin:0">The {trading} team</p>
<p style="margin:2px 0 0;color:{MUTED};font-size:13px">{contact}</p>
</td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px"><tr><td style="padding:22px 36px 0;text-align:left">
{notes}
<p style="margin:16px 0 0;padding-top:14px;border-top:1px solid #dfe5ec;font-family:{FONT};font-size:11px;line-height:1.55;color:{FAINT}">{details}</p>
</td></tr></table>
</td></tr></table></body></html>"""


def send(to: str, subject: str, text: str, html: str, reason: str, preheader: str = "", reply_to: str = "",
         short: bool = False, attachments: list[tuple[str, bytes]] | None = None) -> None:
    """attachments: (filename, bytes) pairs, e.g. the signed contract PDF."""
    s = _settings()  # once per email: the From name, the controller and the company details all come from it
    text = text + _footer_text(reason, short, s)
    if not config.RESEND_API_KEY:
        log.warning("[mail:log] from=%s to=%s subject=%s attachments=%s\n%s", sender(s), to, subject,
                    [f"{n} ({len(b)} bytes)" for n, b in attachments or []], text)
        return
    r = httpx.post(
        "https://api.resend.com/emails",
        headers={"Authorization": f"Bearer {config.RESEND_API_KEY}"},
        json={
            "from": sender(s),
            "to": [to],
            "reply_to": reply_to or CONTACT,  # sender is no-reply; replies reach a real inbox
            "subject": subject,
            "text": text,
            "html": _wrap(html, reason, preheader, short, s),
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


def send_code(email: str, code: str) -> None:
    send(
        email,
        f"{code} is your Yotta sign-in code",
        f"Your Yotta sign-in code is {code}\n\nIt expires in 10 minutes and can only be used once. "
        "We will never ask you for this code. If you didn't try to sign in, you can ignore this email.",
        _h1("Your sign-in code")
        + f"""<p style="margin:0 0 18px">Enter this code on the Yotta client portal to sign in:</p>
<p style="margin:0 0 20px;padding:18px 0;background:#eef5fd;border:1px solid #cfe2f7;border-radius:12px;text-align:center;font-family:Menlo,Consolas,monospace;font-size:34px;letter-spacing:10px;font-weight:700;color:{INK}">{code}</p>
<p style="margin:0;color:{MUTED};font-size:13px">It expires in 10 minutes and can only be used once. We will never ask you for this code. If you didn't try to sign in, you can ignore this email.</p>""",
        reason="someone asked to sign in to the Yotta client portal with this address",
        preheader="Your code expires in 10 minutes.",
        short=True,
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


FORM_LABEL = {"it_company": "Italian company", "it_sole": "Italian sole trader",
              "eu": "Business registered in another EU country", "overseas": "Business registered outside the EU"}


def application_received(email: str, app: dict, documents: int, updated: bool = False) -> None:
    """Confirmation to the applicant, so they know we have it and what happens next."""
    e = _html.escape
    name = app["contact_name"].strip()
    first = name.split()[0] if name else ""
    company = app["company_name"].strip()
    dot = "" if company.endswith(".") else "."  # 'ESEMPIO S.R.L.' already ends the sentence
    italian = app.get("business_form") in ("it_company", "it_sole")
    rows = [
        ("Company", app["company_name"]),
        ("Registered as", FORM_LABEL.get(app.get("business_form", ""), "")),
        ("Partita IVA" if italian else "VAT number", app.get("vat_number", "")),
        ("Registration number", app.get("company_number", "")),
        ("SDI code or PEC", app.get("sdi_code", "")),
        ("Person ordering", f"{name}, {app.get('job_title', '')}".strip(", ")),
        ("Phone", app["phone"]),
        ("Address", ", ".join(x for x in (app["address"], app["city"], app["postcode"], app.get("country", "")) if x)),
        ("Documents", f"{documents} uploaded"),
    ]
    rows = [(k, v) for k, v in rows if v]
    table = "".join(
        f'<tr><td style="padding:7px 16px 7px 0;color:{MUTED};font-size:13px;white-space:nowrap;vertical-align:top">{e(k)}</td>'
        f'<td style="padding:7px 0;font-size:14px">{e(v)}</td></tr>'
        for k, v in rows
    )
    what = "your updated application" if updated else "your trade account application"
    steps = (
        "We check your company and documents, usually within one working day.",
        "We email you as soon as your account is approved, or if we need anything else.",
        "When you next sign in, you read and sign our wholesale terms, and your price list opens.",
    )
    safe_send(
        email,
        "We've received your updated application" if updated else "We've received your Yotta trade account application",
        f"Dear {first},\n\nThank you for applying for a trade account with Yotta. We've received {what} for "
        f"{company}{dot}\n\n"
        + "\n".join(f"{k}: {v}" for k, v in rows)
        + "\n\nWhat happens next:\n"
        + "\n".join(f"{i}. {s}" for i, s in enumerate(steps, 1))
        + f"\n\nYou can check or update your application at any time: {config.SITE_URL}/welcome",
        _h1("Application received")
        + f"""<p style="margin:0 0 12px">Dear {e(first)},</p>
<p style="margin:0 0 18px">Thank you for applying for a trade account with Yotta. We've received {e(what)} for <b>{e(company)}</b>{dot}</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 22px;border-top:1px solid #edf1f6;width:100%">{table}</table>
<p style="margin:0 0 8px;font-weight:700">What happens next</p>
<ol style="margin:0 0 22px;padding-left:20px;color:{INK}">"""
        + "".join(f'<li style="margin:0 0 6px">{e(s)}</li>' for s in steps)
        + "</ol>"
        + _button(f"{config.SITE_URL}/welcome", "View your application"),
        reason="you applied for a Yotta trade account",
        preheader="We'll review it, usually within one working day.",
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


def _money(p: int | None) -> str:
    """1.234,56 €, the same Italian format as the portal and the invoices."""
    return "" if p is None else billing.money(p)


def _order_table(order: dict) -> tuple[str, str]:
    """(html, text) list of order lines at customer prices."""
    e = _html.escape
    cell = "padding:8px 10px 8px 0;font-size:14px;border-bottom:1px solid #edf1f6;vertical-align:top"
    rows = "".join(
        f'<tr><td style="{cell}">{e(i["name"])}<div style="color:{MUTED};font-size:12px">'
        f'{e(" · ".join(x for x in (i["platform"], i["region"], i["lead_time"]) if x))}</div></td>'
        f'<td style="{cell};text-align:right;white-space:nowrap">{billing.it_number(i["qty"])} × {_money(i["unit_pence"])}</td>'
        f'<td style="{cell};text-align:right;white-space:nowrap;padding-right:0">{_money(i["qty"] * i["unit_pence"])}</td></tr>'
        for i in order["items"]
    )
    html = (f'<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:0 0 8px;border-top:1px solid #edf1f6">{rows}</table>'
            f'<p style="margin:0 0 20px;text-align:right;font-size:16px"><b>Total {_money(order["total_pence"])}</b>'
            f'<br><span style="color:{MUTED};font-size:12px">Excluding IVA and delivery unless agreed otherwise</span></p>')
    text = "\n".join(f"- {billing.it_number(i['qty'])} x {i['name']} ({' · '.join(x for x in (i['platform'], i['region']) if x) or 'n/a'}) @ {_money(i['unit_pence'])}"
                     for i in order["items"]) + f"\nTotal: {_money(order['total_pence'])} (excluding IVA and delivery unless agreed otherwise)"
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


def order_received(order: dict, email: str) -> None:
    html, text = _order_table(order)
    safe_send(
        email,
        f"We received your pre-order {order['ref']}",
        f"Thanks for your pre-order {order['ref']}. Our team will confirm availability, delivery dates and the final invoice shortly.\n\n{text}"
        f"\n\nPro forma with our bank details: {config.SITE_URL}/api/documents/proforma/{order['id']}"
        f"\nTrack it in the client portal: {config.SITE_URL}/account",
        _h1("Thanks, we received your pre-order")
        + f'<p style="margin:0 0 16px">Order reference <b>{order["ref"]}</b>. Our team will confirm availability, '
        f'delivery dates and the final invoice shortly.</p>'
        + html
        + _button(f"{config.SITE_URL}/api/documents/proforma/{order['id']}", "View the pro forma with our bank details")
        + f'<p style="margin:16px 0 0;color:{MUTED};font-size:13px">You can also track the order in the '
        f'<a href="{config.SITE_URL}/account" style="color:{ACCENT}">client portal</a>.</p>',
        reason="you placed a pre-order in the Yotta client portal",
        preheader=f"Order {order['ref']}, total {_money(order['total_pence'])}.",
    )


STATUS_TEXT = {
    "confirmed": ("is confirmed", "We've confirmed your pre-order. We'll be in touch with the invoice and delivery details."),
    "shipped": ("has shipped", "Your order is on its way."),
    "delivered": ("was delivered", "Your order has been delivered. Thanks for trading with Yotta."),
    "cancelled": ("was cancelled", "Your pre-order was cancelled. If this is unexpected, just reply to this email."),
}


def order_status(order: dict) -> None:
    head, line = STATUS_TEXT[order["status"]]
    if order["status"] == "shipped" and order.get("delivery_method") == "address" and order.get("delivery_to"):
        line += " Delivering to: " + order["delivery_to"].replace("\n", ", ") + "."
    html, text = _order_table(order)
    safe_send(
        order["email"],
        f"Your order {order['ref']} {head}",
        f"{line}\n\n{text}\n\nSee it in the client portal: {config.SITE_URL}/account",
        _h1(f"Your order {head}")
        + f'<p style="margin:0 0 16px">Order <b>{order["ref"]}</b>. {_html.escape(line)}</p>'
        + html
        + _button(f"{config.SITE_URL}/account", "Open the client portal"),
        reason="you placed an order in the Yotta client portal",
        preheader=line,
    )


def files_ready(order: dict) -> None:
    """Digital delivery: the files wait in the portal behind sign-in, never as attachments."""
    e = _html.escape
    files = order["files"]
    names = "".join(f'<li style="margin:0 0 4px">{e(f["filename"])}</li>' for f in files)
    n = f"{len(files)} file{'' if len(files) == 1 else 's'}"
    safe_send(
        order["email"],
        f"Your order {order['ref']} is ready to download",
        f"The files for your order {order['ref']} are ready ({n}):\n"
        + "\n".join(f"- {f['filename']}" for f in files)
        + f"\n\nSign in to the client portal and open Orders to download them: {config.SITE_URL}/account"
        "\n\nFor your security we don't attach them to this email. Once you've downloaded them, the order is marked as delivered.",
        _h1("Your order is ready to download")
        + f'<p style="margin:0 0 12px">The files for order <b>{order["ref"]}</b> are ready ({n}):</p>'
        + f'<ul style="margin:0 0 20px;padding-left:20px;font-size:14px">{names}</ul>'
        + _button(f"{config.SITE_URL}/account", "Sign in and download")
        + f'<p style="margin:16px 0 0;color:{MUTED};font-size:13px">For your security we don\'t attach them to this email. '
        "Open Orders in the client portal to download them. Once you have, the order is marked as delivered.</p>",
        reason="you placed an order in the Yotta client portal",
        preheader=f"{n} for order {order['ref']}.",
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


def invoice_issued(inv: dict, bank: dict) -> None:
    link = f"{config.SITE_URL}/api/documents/invoice/{inv['number']}"
    # No "Account name" row: for a ditta individuale the account holder is the owner's own name, which never goes in
    # an email. The payee is printed on the invoice itself (the link below).
    pay = [("IBAN", bank.get("iban")), ("BIC / SWIFT", bank.get("bic")), ("Reference", inv["number"])]
    pay = [(k, v) for k, v in pay if v]
    if not (bank.get("bank_account_name") and bank.get("iban")):
        pay = [("Reference", inv["number"]), ("Bank details", "Reply to this email and we'll send them")]
    e = _html.escape
    table = "".join(
        f'<tr><td style="padding:6px 16px 6px 0;color:{MUTED};font-size:13px;white-space:nowrap">{e(k)}</td>'
        f'<td style="padding:6px 0;font-size:14px"><b>{e(v)}</b></td></tr>' for k, v in pay)
    safe_send(
        inv["email"],
        f"Invoice {inv['number']} from Yotta ({_money(inv['gross_pence'])})",
        f"Your invoice {inv['number']} for order {inv['order_ref']} is ready: {_money(inv['gross_pence'])}, due {inv['due_date']}.\n\n"
        f"View, print or save it as PDF: {link}\n\nPay by bank transfer to the account shown on the invoice:\n" + "\n".join(f"{k}: {v}" for k, v in pay)
        + "\n\nThis is a courtesy copy: the legal invoice reaches you electronically through the SdI.\n"
        "Our bank details never change by email. If you ever get a message saying they have, call us on a number you already have before paying.",
        _h1(f"Invoice {inv['number']}")
        + f'<p style="margin:0 0 16px">Your invoice for order <b>{e(inv["order_ref"])}</b> is ready.</p>'
        f'<p style="margin:0 0 20px;font-size:22px"><b>{_money(inv["gross_pence"])}</b>'
        f'<span style="color:{MUTED};font-size:14px"> due {e(inv["due_date"])}</span></p>'
        f'<p style="margin:0 0 8px;color:{MUTED};font-size:13px">Pay by bank transfer to the account shown on the invoice.</p>'
        f'<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px;border-top:1px solid #edf1f6;width:100%">{table}</table>'
        + _button(link, "View or download the invoice")
        + f'<p style="margin:20px 0 0;color:{MUTED};font-size:13px">Our bank details never change by email. If you ever get a message '
        "saying they have, call us on a number you already have before paying. This is a courtesy copy: the legal invoice reaches you "
        "electronically through the SdI.</p>",
        reason="you placed an order in the Yotta client portal",
        preheader=f"{_money(inv['gross_pence'])} due {inv['due_date']}.",
    )


def invite_customer(email: str, name: str = "", company: str = "") -> None:
    first = (name.split() or [""])[0]
    trading, _ = _who(_settings())
    who = trading or "Yotta"
    dear = f"Dear {first},\n\n" if first else ""
    for_co = f" for {company}" if company else ""
    safe_send(
        email,
        f"{who} invites you to open a trade account",
        f"{dear}{who} has invited you to open a wholesale trade account{for_co}.\n\n"
        "Sign in with this email address, tell us about your business, and we'll review it. Once approved you can see our "
        f"product and price list and place orders.\n\nOpen your account: {config.SITE_URL}/login",
        _h1("You're invited to open a trade account")
        + (f'<p style="margin:0 0 12px">Dear {_html.escape(first)},</p>' if first else "")
        + f"""<p style="margin:0 0 12px"><b>{_html.escape(who)}</b> has invited you to open a wholesale trade account{_html.escape(for_co)}.</p>
<p style="margin:0 0 24px;color:{MUTED}">Sign in with this email address, tell us about your business, and we'll review it. Once approved you can see our product and price list and place orders.</p>"""
        + _button(f"{config.SITE_URL}/login", "Open your trade account"),
        reason="our team invited you to open a trade account",
        preheader="Sign in with this email address to apply.",
    )


def notify_approved(email: str, company: str, name: str = "") -> None:
    first = (name.split() or [""])[0]
    dear = f"Dear {first},\n\n" if first else ""
    safe_send(
        email,
        "Your Yotta trade account is approved",
        f"{dear}Good news: {company} is approved for trade with Yotta.\n\n"
        "One last step: next time you sign in, we'll ask you to read and sign our wholesale terms of trade. "
        f"Then our product and price list opens and you can place orders.\n\nSign in: {config.SITE_URL}/login",
        _h1("Your trade account is approved")
        + (f'<p style="margin:0 0 12px">Dear {_html.escape(first)},</p>' if first else "")
        + f"""<p style="margin:0 0 12px">Good news: <b>{_html.escape(company)}</b> is approved for trade with Yotta.</p>
<p style="margin:0 0 24px;color:{MUTED}">One last step: when you sign in, we'll ask you to read and sign our wholesale terms of trade. Then our product and price list opens and you can place orders.</p>"""
        + _button(f"{config.SITE_URL}/login", "Sign in and sign the terms"),
        reason="you applied for a Yotta trade account",
        preheader="Sign our wholesale terms to start ordering.",
    )


def terms_signed(email: str, company: str, signer: str, ref: str, pdf: bytes | None = None) -> None:
    link = f"{config.SITE_URL}/api/documents/agreement/{ref}"
    name = signer.strip()
    dot = "" if company.endswith(".") else "."  # "S.r.l." already ends the sentence
    safe_send(
        email,
        "Your signed Yotta wholesale terms",
        f"Dear {name},\n\nThank you. You signed our wholesale terms of trade for {company}{dot}\nAgreement reference: {ref}\n\n"
        + ("Your signed copy is attached as a PDF. Please keep it for your records.\n\n" if pdf else "")
        + f"Your signed copy online: {link}\n\nYour client portal is now open: {config.SITE_URL}/account",
        _h1("Wholesale terms signed")
        + f"""<p style="margin:0 0 12px">Dear {_html.escape(name)},</p>
<p style="margin:0 0 12px">Thank you. You signed our wholesale terms of trade for <b>{_html.escape(company)}</b>{dot}<br>Agreement reference: <b>{_html.escape(ref)}</b></p>
<p style="margin:0 0 20px;color:{MUTED}">{"Your signed copy, with your signature, is attached as a PDF. Please keep it for your records. " if pdf else "Keep a copy for your records. Open it below and choose Print, then Save as PDF. "}You can also find it in the portal under Account.</p>"""
        + _button(link, "View your signed copy")
        + f'<p style="margin:20px 0 0"><a href="{config.SITE_URL}/account" style="color:{ACCENT}">Open your client portal</a></p>',
        reason="you signed the Yotta wholesale terms in the client portal",
        preheader="Your signed copy of our wholesale terms.",
        attachments=[(f"Yotta wholesale terms - {company} - {ref} - signed.pdf".replace("/", "-"), pdf)] if pdf else None,
    )