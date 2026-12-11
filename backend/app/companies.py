"""Company lookup by VAT number: the EU VIES register (VAT Information Exchange System).

Free, no key. Covers every EU country, Italy included (Partita IVA). We use it to confirm that a customer's
VAT number is valid for intra-EU trade, to fill in the registered name and address where the country shares
them (Italy does; some countries, like Germany and Spain, only say valid or not), and to keep a dated copy of
what the register said when the customer applied, as part of our due diligence.
https://ec.europa.eu/taxation_customs/vies/
"""
import logging
import re
import time

import httpx

from . import config

log = logging.getLogger("yott4.companies")

API = "https://ec.europa.eu/taxation_customs/vies/rest-api/ms/{cc}/vat/{number}"

# VIES country codes (Greece is EL, not GR) and their names as we store them on applications
EU = {
    "AT": "Austria", "BE": "Belgium", "BG": "Bulgaria", "CY": "Cyprus", "CZ": "Czechia", "DE": "Germany",
    "DK": "Denmark", "EE": "Estonia", "EL": "Greece", "ES": "Spain", "FI": "Finland", "FR": "France",
    "HR": "Croatia", "HU": "Hungary", "IE": "Ireland", "IT": "Italy", "LT": "Lithuania", "LU": "Luxembourg",
    "LV": "Latvia", "MT": "Malta", "NL": "Netherlands", "PL": "Poland", "PT": "Portugal", "RO": "Romania",
    "SE": "Sweden", "SI": "Slovenia", "SK": "Slovakia",
}
# English names plus the names in each country's own language(s) and common Italian forms, so an EU
# business can't pass as an overseas one (no IVA) by typing "Deutschland" or "Repubblica Italiana".
EU_ALIASES = {
    "AT": "austria osterreich oesterreich", "BE": "belgium belgique belgie belgien belgio", "BG": "bulgaria balgariya",
    "CY": "cyprus kypros kibris cipro", "CZ": "czechia czech republic cesko ceska republika repubblica ceca cechia",
    "DE": "germany deutschland germania", "DK": "denmark danmark danimarca", "EE": "estonia eesti",
    "EL": "greece hellas ellada ellas grecia", "ES": "spain espana spagna", "FI": "finland suomi finlandia",
    "FR": "france francia", "HR": "croatia hrvatska croazia", "HU": "hungary magyarorszag ungheria",
    "IE": "ireland eire irlanda", "IT": "italy italia repubblica italiana", "LT": "lithuania lietuva lituania",
    "LU": "luxembourg luxemburg letzebuerg lussemburgo", "LV": "latvia latvija lettonia", "MT": "malta",
    "NL": "netherlands nederland holland the netherlands paesi bassi olanda", "PL": "poland polska polonia",
    "PT": "portugal portogallo", "RO": "romania", "SE": "sweden sverige svezia", "SI": "slovenia slovenija",
    "SK": "slovakia slovensko slovacchia",
}
_MULTI = {"czech republic", "ceska republika", "repubblica ceca", "repubblica italiana", "the netherlands", "paesi bassi"}


def _aliases():
    out = {}
    for cc, words in EU_ALIASES.items():
        rest = words
        for m in _MULTI:
            if m in rest:
                out[m] = cc
                rest = rest.replace(m, " ")
        for w in rest.split():
            out[w] = cc
    return out


EU_NAMES = {v.lower(): k for k, v in EU.items()} | _aliases()


def _plain(text: str) -> str:
    import unicodedata
    t = unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode().lower()
    return " ".join(re.sub(r"[^a-z]+", " ", t).split())

# VIES answers that mean "the national register is busy or down", not "invalid"
BUSY = {"MS_UNAVAILABLE", "MS_MAX_CONCURRENT_REQ", "MS_MAX_CONCURRENT_REQ_TIME", "SERVICE_UNAVAILABLE",
        "TIMEOUT", "GLOBAL_MAX_CONCURRENT_REQ", "GLOBAL_MAX_CONCURRENT_REQ_TIME"}


class LookupError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


def country_code(country: str) -> str:
    """'Italy', 'IT', 'italia', 'GR' -> VIES code. Empty if not an EU country."""
    c = (country or "").strip()
    if c.upper() == "GR":
        return "EL"
    if c.upper() in EU:
        return c.upper()
    plain = _plain(c)
    if re.search(r"\b(northern|north|n|nord)\s+(ireland|irlanda)\b|\b(ireland|irlanda)\s+(del\s+)?(nord|north|northern)\b", plain):
        return ""  # Northern Ireland is the UK, not the Republic of Ireland
    if plain in EU_NAMES:
        return EU_NAMES[plain]
    # "Italy (Napoli)", "Germany - Berlin": an EU name as a whole word anywhere in the text still counts
    padded = f" {plain} "
    for name in sorted(EU_NAMES, key=len, reverse=True):
        if f" {name} " in padded:
            return EU_NAMES[name]
    return ""


def split(value: str, default_cc: str = "IT") -> tuple[str, str]:
    """'IT 012 345 678 90' -> ('IT', '01234567890'). A bare number gets the default country."""
    v = re.sub(r"[^0-9A-Za-z]", "", value or "").upper()
    cc = default_cc
    if v[:2].isalpha():
        cc, v = v[:2], v[2:]
    return ("EL" if cc == "GR" else cc), v


def clean_number(value: str, default_cc: str = "IT") -> str:
    cc, n = split(value, default_cc)
    return f"{cc}{n}" if n else ""


def partita_iva_ok(n: str) -> bool:
    """Italian Partita IVA: 11 digits, the last one a check digit."""
    if not re.fullmatch(r"\d{11}", n):
        return False
    total = 0
    for i, ch in enumerate(n[:10]):
        d = int(ch)
        if i % 2:
            d *= 2
            d = d - 9 if d > 9 else d
        total += d
    return (10 - total % 10) % 10 == int(n[10])


def check_format(cc: str, n: str) -> str | None:
    """Returns an error message, or None if the number looks right before we ask VIES."""
    if cc not in EU:
        return "Start the VAT number with an EU country code, like IT for Italy or FR for France."
    if cc == "IT" and not partita_iva_ok(n):
        return "A Partita IVA is 11 digits, like IT 01234567890. Check the number."
    if not re.fullmatch(r"[0-9A-Z]{2,13}", n):
        return "That VAT number doesn't look right. Check it against your VAT registration."
    return None


def enabled() -> bool:
    return config.COMPANY_LOOKUP


def _get(cc: str, n: str) -> dict:
    try:
        r = httpx.get(API.format(cc=cc, number=n), timeout=10, headers={"Accept": "application/json"})
    except httpx.HTTPError:
        raise LookupError(502, "Couldn't reach the EU VAT register (VIES). Try again, or fill in the details yourself.")
    if r.status_code == 429:
        raise LookupError(429, "Too many lookups. Wait a minute and try again.")
    if r.status_code != 200:
        raise LookupError(502, "The EU VAT register (VIES) didn't answer. Try again, or fill in the details yourself.")
    try:
        data = r.json()
    except ValueError:
        data = None
    if not isinstance(data, dict):
        raise LookupError(502, "The EU VAT register (VIES) is busy or unavailable. Try again, or fill in the details yourself.")
    return data


def _blank(v: str | None) -> str:
    v = " ".join((v or "").split())
    return "" if v in ("---", "-") else v


def _address(cc: str, raw: str) -> dict:
    """VIES gives one free-text address. Italy writes 'VIA EMILIA EST 1163\\n41122 MODENA MO'."""
    lines = [" ".join(x.split()) for x in (raw or "").splitlines() if x.strip() and x.strip() != "---"]
    out = {"line1": "", "line2": "", "city": "", "postcode": "", "province": "", "country": EU.get(cc, "")}
    if not lines:
        return out
    m = re.match(r"^(\d{4,5})\s+(.+?)(?:\s+([A-Z]{2}))?$", lines[-1])
    if m:
        out["postcode"], out["city"], out["province"] = m.group(1), m.group(2).title(), m.group(3) or ""
        lines = lines[:-1]
    out["line1"] = lines[0].title() if lines else ""
    out["line2"] = ", ".join(lines[1:]).title()
    return out


def _dev_stub(cc: str, n: str) -> dict:
    """Local development offline: a fictional company so the form can be tested."""
    if n.endswith("0000000"):
        return {"isValid": False, "userError": "INVALID"}
    return {"isValid": True, "userError": "VALID", "name": "ESEMPIO GAMES S.R.L.",
            "address": "VIA DI ESEMPIO 12\n80100 NAPOLI NA"}


def lookup(value: str, default_cc: str = "IT") -> dict:
    """Returns our summary of the register entry. Raises LookupError."""
    cc, n = split(value, default_cc)
    problem = check_format(cc, n)
    if problem:
        raise LookupError(400, problem)
    if not config.COMPANY_LOOKUP:
        raise LookupError(503, "Company lookup is turned off. Fill in the details yourself.")
    stub = config.DEV_AUTH and config.DEV_LOOKUP_STUB
    data = _dev_stub(cc, n) if stub else _get(cc, n)
    err = data.get("userError", "")
    wrapped = {str(w.get("error", "")) for w in data.get("errorWrappers") or [] if isinstance(w, dict)}
    if (err in BUSY or wrapped & BUSY or data.get("actionSucceed") is False
            or "isValid" not in data or not isinstance(data.get("isValid"), bool)):
        raise LookupError(503, f"The {EU[cc]} VAT register isn't answering right now. Try again in a minute, "
                               "or fill in the details yourself.")
    if data["isValid"] is False and cc == "IT":
        # The checksum passed, so the number may be real but not enabled for intra-EU trade. Staff check it
        # by hand on the Agenzia delle Entrate service.
        raise LookupError(409, "This Partita IVA isn't listed on the EU VIES register. Fill in your details "
                               "below and we'll check it by hand.")
    if data["isValid"] is False:
        raise LookupError(404, f"{cc} {n} isn't a valid VAT number for EU trade on the VIES register. "
                               "Check the number, or ask your accountant whether it's enabled for VIES.")
    return {
        "number": f"{cc}{n}",
        "country_code": cc,
        "name": _blank(data.get("name")),
        "status": "active",
        "type": "",
        "type_label": "",
        "accepted": True,
        "created": "",
        "address": _address(cc, data.get("address", "")),
        "directors": [],
        "checked_at": int(time.time()),
        "source": "Development stub" if stub else "EU VIES",
    }


def name_matches(person: str, directors: list[str]) -> bool | None:
    """VIES doesn't list directors, so staff check the Visura camerale instead. None means: not checked."""
    return None
