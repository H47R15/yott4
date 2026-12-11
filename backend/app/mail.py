"""Transactional email. Uses Resend when RESEND_API_KEY is set, otherwise logs."""
import html as _html
import logging

import httpx

from . import config

log = logging.getLogger("greenlinks.mail")


MUTED = "#5f6f66"
ACCENT = "#0f7a43"


def _wrap(body: str) -> str:
    # Light design to match the logo (white background). Dark text and a dark green accent
    # stay readable when a mail app forces dark mode and inverts the colours.
    return f"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light">
<style>:root{{color-scheme:light only}}</style></head>
<body style="margin:0;padding:0;background:#f2f5f3">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f5f3"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border:1px solid #e1e8e3;border-radius:16px">
<tr><td style="padding:28px 32px 20px;border-bottom:1px solid #edf1ee">
<img src="{config.SITE_URL}/email/signature-logo.png" width="142" height="40" alt="Green Links Logistics LTD" style="display:block;border:0;width:142px;height:40px">
</td></tr>
<tr><td style="padding:28px 32px 32px;font-family:Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#0d1f15">
{body}
</td></tr></table>
<p style="margin:20px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:12px;line-height:1.5;color:{MUTED}">Green Links Logistics LTD · Company no. 16856885<br>
<a href="{config.SITE_URL}" style="color:{MUTED}">greenlinksltd.co.uk</a></p>
</td></tr></table></body></html>"""


def send(to: str, subject: str, text: str, html: str) -> None:
    if not config.RESEND_API_KEY:
        log.warning("[mail:log] to=%s subject=%s\n%s", to, subject, text)
        return
    r = httpx.post(
        "https://api.resend.com/emails",
        headers={"Authorization": f"Bearer {config.RESEND_API_KEY}"},
        json={"from": config.MAIL_FROM, "to": [to], "subject": subject, "text": text, "html": _wrap(html)},
        timeout=10,
    )
    r.raise_for_status()


def safe_send(*args) -> None:
    """For notifications that must never break the request that triggered them."""
    try:
        send(*args)
    except Exception:
        log.exception("notification email failed")


def send_code(email: str, code: str) -> None:
    send(
        email,
        f"{code} is your Green Links sign-in code",
        f"Your Green Links sign-in code is {code}\n\nIt expires in 10 minutes. "
        "If you didn't ask for it, you can ignore this email.\n\nGreen Links Logistics LTD",
        f"""<p style="margin:0 0 16px">Here is your sign-in code for the Green Links client portal:</p>
<p style="margin:0 0 20px;padding:18px 0;background:#eef7f1;border:1px solid #cfe6d7;border-radius:12px;text-align:center;font-family:Menlo,Consolas,monospace;font-size:34px;letter-spacing:10px;font-weight:700;color:#0d1f15">{code}</p>
<p style="margin:0;color:{MUTED};font-size:13px">It expires in 10 minutes. If you didn't ask for it, you can ignore this email.</p>""",
    )


def notify_new_application(app: dict, email: str) -> None:
    e = _html.escape
    lines = [
        f"Company: {app['company_name']}",
        f"Contact: {app['contact_name']} <{email}>, {app['phone']}",
        f"Type: {app['business_type']}",
        f"Location: {app['city']} {app['postcode']}",
    ]
    safe_send(
        config.ADMIN_NOTIFY,
        f"New trade application: {app['company_name']}",
        "\n".join(lines) + f"\n\nReview it: {config.SITE_URL}/admin",
        "".join(f'<p style="margin:0 0 6px">{e(line)}</p>' for line in lines)
        + f'<p style="margin:20px 0 0"><a style="color:{ACCENT};font-weight:700" href="{config.SITE_URL}/admin">Review in the admin panel</a></p>',
    )


def notify_approved(email: str, company: str) -> None:
    safe_send(
        email,
        "Your Green Links trade account is approved",
        f"Good news: {company} is approved for trade with Green Links.\n\n"
        f"Sign in to see our product and price list and place orders: {config.SITE_URL}/login\n\nGreen Links Logistics LTD",
        f"""<p style="margin:0 0 12px">Good news: <b>{_html.escape(company)}</b> is approved for trade with Green Links.</p>
<p style="margin:0 0 24px;color:{MUTED}">You can now see our product and price list and place orders.</p>
<p style="margin:0"><a style="display:inline-block;padding:12px 22px;border-radius:999px;background:{ACCENT};color:#ffffff;font-weight:700;text-decoration:none" href="{config.SITE_URL}/login">Open the client portal</a></p>""",
    )
