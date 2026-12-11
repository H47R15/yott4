"""Sign-in code emails. Uses Resend when RESEND_API_KEY is set, otherwise logs the code."""
import logging

import httpx

from . import config

log = logging.getLogger("greenlinks.mail")


def send_code(email: str, code: str) -> None:
    subject = f"{code} is your Green Links sign-in code"
    text = (
        f"Your Green Links sign-in code is {code}\n\n"
        "It expires in 10 minutes. If you didn't ask for it, you can ignore this email.\n\n"
        "Green Links Logistics LTD"
    )
    html = f"""<div style="font-family:Helvetica,Arial,sans-serif;max-width:440px;margin:auto;padding:32px;background:#030806;color:#e9f2ec;border-radius:16px">
<p style="margin:0 0 4px;font-weight:700;font-size:18px">Green Links</p>
<p style="margin:0 0 28px;color:#8fa597;font-size:12px;letter-spacing:2px">LOGISTICS LTD</p>
<p style="margin:0 0 12px">Your sign-in code:</p>
<p style="margin:0 0 24px;font-size:36px;letter-spacing:10px;font-weight:700;color:#5cff9d">{code}</p>
<p style="margin:0;color:#8fa597;font-size:13px">It expires in 10 minutes. If you didn't ask for it, you can ignore this email.</p></div>"""

    if not config.RESEND_API_KEY:
        log.warning("[mail:log] sign-in code for %s: %s", email, code)
        return
    r = httpx.post(
        "https://api.resend.com/emails",
        headers={"Authorization": f"Bearer {config.RESEND_API_KEY}"},
        json={"from": config.MAIL_FROM, "to": [email], "subject": subject, "text": text, "html": html},
        timeout=10,
    )
    r.raise_for_status()
