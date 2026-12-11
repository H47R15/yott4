"""Transactional email. Uses Resend when RESEND_API_KEY is set, otherwise logs.

Every email carries the same branded layout and a UK GDPR footer: who the controller is,
why the recipient got the email, where the privacy notice is, how to exercise their rights,
and the company's registered details (Companies Act 2006 requires them on business email).
"""
import html as _html
import logging

import httpx

from . import config

log = logging.getLogger("greenlinks.mail")

INK = "#0d1f15"
MUTED = "#5f6f66"
FAINT = "#7d8a83"
ACCENT = "#0f7a43"
FONT = "Helvetica,Arial,sans-serif"

COMPANY = "Green Links Logistics LTD"
COMPANY_NO = "16856885"
OFFICE = "8 Sturrock Close, Thurnby, Leicestershire, LE7 9QP"
CONTACT = "wholesale@greenlinksltd.co.uk"
PHONE = "+44 7456 622547"


def _privacy_url() -> str:
    return f"{config.SITE_URL}/privacy.html"


def _footer_text(reason: str) -> str:
    return (
        "\n\n--\n"
        f"{COMPANY}\n{CONTACT} · {PHONE} · {config.SITE_URL}\n\n"
        f"You're receiving this email because {reason}. It's a service email about your account, "
        "not marketing, so there's nothing to unsubscribe from.\n\n"
        f"{COMPANY} is the controller of your personal data, which we handle under the UK GDPR and the "
        f"Data Protection Act 2018. Privacy notice: {_privacy_url()}\n"
        f"To access, correct or delete your data, or object to how we use it, email {CONTACT}. "
        "You can also complain to the Information Commissioner's Office: https://ico.org.uk/make-a-complaint/\n\n"
        f"Registered in England and Wales, company no. {COMPANY_NO}. Registered office: {OFFICE}.\n"
        "This email is confidential and meant only for the person it was sent to. If you got it by mistake, "
        "please tell us and delete it."
    )


def _wrap(body: str, reason: str, preheader: str = "") -> str:
    # Light design to match the logo (white background). Dark text and a dark green accent
    # stay readable when a mail app forces dark mode and inverts the colours.
    site = config.SITE_URL
    small = f"margin:0 0 10px;font-family:{FONT};font-size:12px;line-height:1.55;color:{FAINT}"
    link = f"color:{MUTED};text-decoration:underline"
    return f"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light">
<style>:root{{color-scheme:light only}}</style><title>{COMPANY}</title></head>
<body style="margin:0;padding:0;background:#f2f5f3">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">{_html.escape(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f5f3"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #e1e8e3;border-radius:16px">
<tr><td style="padding:28px 36px 22px;border-bottom:1px solid #edf1ee">
<a href="{site}" style="text-decoration:none"><img src="{site}/email/signature-logo.png" width="142" height="40" alt="{COMPANY}" style="display:block;border:0;width:142px;height:40px"></a>
</td></tr>
<tr><td style="padding:30px 36px 8px;font-family:{FONT};font-size:15px;line-height:1.55;color:{INK}">
{body}
</td></tr>
<tr><td style="padding:22px 36px 30px;font-family:{FONT};font-size:14px;line-height:1.55;color:{INK}">
<p style="margin:0">The Green Links team</p>
<p style="margin:2px 0 0;color:{MUTED};font-size:13px"><a href="mailto:{CONTACT}" style="color:{ACCENT};text-decoration:none">{CONTACT}</a> · {PHONE}</p>
</td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px"><tr><td style="padding:22px 36px 0;text-align:left">
<p style="{small}">You're receiving this email because {_html.escape(reason)}. It's a service email about your account, not marketing, so there's nothing to unsubscribe from.</p>
<p style="{small}">{COMPANY} is the controller of your personal data, which we handle under the UK GDPR and the Data Protection Act 2018. Read our <a href="{_privacy_url()}" style="{link}">privacy notice</a>. To access, correct or delete your data, or object to how we use it, email <a href="mailto:{CONTACT}" style="{link}">{CONTACT}</a>. You can also complain to the <a href="https://ico.org.uk/make-a-complaint/" style="{link}">Information Commissioner's Office</a>.</p>
<p style="{small}">This email is confidential and meant only for the person it was sent to. If you got it by mistake, please tell us and delete it.</p>
<p style="margin:16px 0 0;padding-top:14px;border-top:1px solid #dfe6e1;font-family:{FONT};font-size:11px;line-height:1.55;color:{FAINT}">{COMPANY} · Registered in England and Wales, company no. {COMPANY_NO}<br>Registered office: {OFFICE}</p>
</td></tr></table>
</td></tr></table></body></html>"""


def send(to: str, subject: str, text: str, html: str, reason: str, preheader: str = "") -> None:
    text = text + _footer_text(reason)
    if not config.RESEND_API_KEY:
        log.warning("[mail:log] to=%s subject=%s\n%s", to, subject, text)
        return
    r = httpx.post(
        "https://api.resend.com/emails",
        headers={"Authorization": f"Bearer {config.RESEND_API_KEY}"},
        json={
            "from": config.MAIL_FROM,
            "to": [to],
            "reply_to": CONTACT,  # sender is no-reply; replies reach a real inbox
            "subject": subject,
            "text": text,
            "html": _wrap(html, reason, preheader),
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
        f"{code} is your Green Links sign-in code",
        f"Your Green Links sign-in code is {code}\n\nIt expires in 10 minutes and can only be used once. "
        "We will never ask you for this code. If you didn't try to sign in, you can ignore this email.",
        _h1("Your sign-in code")
        + f"""<p style="margin:0 0 18px">Enter this code on the Green Links client portal to sign in:</p>
<p style="margin:0 0 20px;padding:18px 0;background:#eef7f1;border:1px solid #cfe6d7;border-radius:12px;text-align:center;font-family:Menlo,Consolas,monospace;font-size:34px;letter-spacing:10px;font-weight:700;color:{INK}">{code}</p>
<p style="margin:0;color:{MUTED};font-size:13px">It expires in 10 minutes and can only be used once. We will never ask you for this code. If you didn't try to sign in, you can ignore this email.</p>""",
        reason="someone asked to sign in to the Green Links client portal with this address",
        preheader="Your code expires in 10 minutes.",
    )


def notify_new_application(app: dict, email: str) -> None:
    e = _html.escape
    rows = [
        ("Company", app["company_name"]),
        ("Contact", f"{app['contact_name']} <{email}>"),
        ("Phone", app["phone"]),
        ("Type", app["business_type"]),
        ("Location", f"{app['city']} {app['postcode']}"),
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
        f'<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px;border-top:1px solid #edf1ee;width:100%">{table}</table>'
        + _button(f"{config.SITE_URL}/admin", "Review in the admin panel"),
        reason="you are an administrator of the Green Links client portal",
        preheader=f"{app['company_name']} applied for a trade account.",
    )


def notify_approved(email: str, company: str) -> None:
    safe_send(
        email,
        "Your Green Links trade account is approved",
        f"Good news: {company} is approved for trade with Green Links.\n\n"
        f"Sign in to see our product and price list and place orders: {config.SITE_URL}/login",
        _h1("Your trade account is approved")
        + f"""<p style="margin:0 0 12px">Good news: <b>{_html.escape(company)}</b> is approved for trade with Green Links.</p>
<p style="margin:0 0 24px;color:{MUTED}">You can now sign in to see our product and price list and place orders.</p>"""
        + _button(f"{config.SITE_URL}/login", "Open the client portal"),
        reason="you applied for a Green Links trade account",
        preheader="You can now see our price list and place orders.",
    )
