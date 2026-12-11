"""Transactional email. Uses Resend when RESEND_API_KEY is set, otherwise logs."""
import html as _html
import logging

import httpx

from . import config

log = logging.getLogger("greenlinks.mail")


def _wrap(body: str) -> str:
    return f"""<div style="font-family:Helvetica,Arial,sans-serif;max-width:480px;margin:auto;padding:32px;background:#030806;color:#e9f2ec;border-radius:16px">
<p style="margin:0 0 4px;font-weight:700;font-size:18px">Green Links</p>
<p style="margin:0 0 28px;color:#8fa597;font-size:12px;letter-spacing:2px">LOGISTICS LTD</p>
{body}</div>"""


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
        f"""<p style="margin:0 0 12px">Your sign-in code:</p>
<p style="margin:0 0 24px;font-size:36px;letter-spacing:10px;font-weight:700;color:#5cff9d">{code}</p>
<p style="margin:0;color:#8fa597;font-size:13px">It expires in 10 minutes. If you didn't ask for it, you can ignore this email.</p>""",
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
        + f'<p style="margin:20px 0 0"><a style="color:#5cff9d" href="{config.SITE_URL}/admin">Review in the admin panel</a></p>',
    )


def notify_approved(email: str, company: str) -> None:
    safe_send(
        email,
        "Your Green Links trade account is approved",
        f"Good news: {company} is approved for trade with Green Links.\n\n"
        f"Sign in to see our product and price list and place orders: {config.SITE_URL}/login\n\nGreen Links Logistics LTD",
        f"""<p style="margin:0 0 12px">Good news: <b>{_html.escape(company)}</b> is approved for trade with Green Links.</p>
<p style="margin:0 0 24px;color:#8fa597">You can now see our product and price list and place orders.</p>
<p style="margin:0"><a style="display:inline-block;padding:12px 22px;border-radius:999px;background:#5cff9d;color:#030806;font-weight:700;text-decoration:none" href="{config.SITE_URL}/login">Open the client portal</a></p>""",
    )
