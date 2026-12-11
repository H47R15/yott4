"""Customer due diligence: what we ask each kind of business for before opening a trade account.

Games, consoles and electronics are goods the EU treats as high risk for missing trader (MTIC, carousel)
VAT fraud: in Italy they fall under the domestic reverse charge rules for some electronics, and the Agenzia
delle Entrate expects wholesalers to check who they trade with. For sales to other EU countries the buyer's
VAT number must be valid on VIES. These documents are that evidence, kept with the application and the
signed terms, and they also cover our anti-money-laundering checks (D.Lgs. 231/2007).
"""

FORMS = {
    "it_company": {
        "label": "Italian company (S.r.l., S.p.A., S.n.c., S.a.s.)",
        "country": "IT",
        "vat_required": True,
        "number_label": "",
        "number_required": False,
    },
    "it_sole": {
        "label": "Italian sole trader (ditta individuale)",
        "country": "IT",
        "vat_required": True,
        "number_label": "",
        "number_required": False,
    },
    "eu": {
        "label": "Business registered in another EU country",
        "country": "EU",
        "vat_required": True,
        "number_label": "Company registration number",
        "number_required": True,
    },
    "overseas": {
        "label": "Business registered outside the EU",
        "country": "",
        "vat_required": False,
        "number_label": "Company registration number",
        "number_required": True,
    },
}

# kind -> label, help text, which forms need it (required) and which may add it (optional)
DOCS = {
    "photo_id": {
        "label": "Photo ID of the person ordering",
        "help": "Carta d'identità, passport or driving licence. Must be the legal representative, a director, partner or the owner.",
        "required": ("it_company", "it_sole"),
    },
    "passport": {
        "label": "Passport or national ID card of the person ordering",
        "help": "The photo page of a director or owner of the business.",
        "required": ("eu", "overseas"),
    },
    "registration": {
        "label": "Company register extract",
        "help": "Italy: a Visura camerale from the Registro delle Imprese, less than 6 months old. "
                "Other countries: an extract from your business register, with a translation if not in English or Italian.",
        "required": ("it_company", "eu", "overseas"),
        "optional": ("it_sole",),
    },
    "address_proof": {
        "label": "Proof of business address",
        "help": "Utility bill, bank statement or rental contract for the business premises, dated in the last 3 months.",
        "required": ("it_company", "it_sole", "eu", "overseas"),
    },
    "vat_certificate": {
        "label": "VAT registration certificate",
        "help": "Italy: the certificato di attribuzione della Partita IVA. Other countries: your VAT or sales tax registration.",
        "optional": ("it_company", "it_sole", "eu", "overseas"),
        # Italian and EU numbers are checked on VIES. A tax number from outside the EU is only typed in, so the
        # certificate is the evidence for it. (An Italian Partita IVA that VIES doesn't list needs it too: see missing().)
        "required_with_vat": ("overseas",),
    },
}

# Asked for when VIES doesn't list an Italian Partita IVA, so staff can check it by hand.
UNLISTED_VAT_DOC = "vat_certificate"

MAX_BYTES = 10 * 1024 * 1024
MAX_FILES_PER_KIND = 3

# Magic numbers: we trust the file's own bytes, never its name or the browser's claim.
SIGNATURES = (
    (b"%PDF-", "application/pdf"),
    (b"\xff\xd8\xff", "image/jpeg"),
    (b"\x89PNG\r\n\x1a\n", "image/png"),
)


def sniff(data: bytes) -> str | None:
    for magic, mime in SIGNATURES:
        if data.startswith(magic):
            return mime
    return None


def docs_for(form: str, has_vat: bool, vat_unlisted: bool = False) -> list[dict]:
    """The documents a business of this form should upload, in display order.
    vat_unlisted: the VAT number is real-looking but VIES doesn't list it, so the certificate becomes required."""
    out = []
    for kind, d in DOCS.items():
        optional = form in d.get("optional", ())
        required = (form in d.get("required", ())
                    or (has_vat and form in d.get("required_with_vat", ()))
                    or (vat_unlisted and kind == UNLISTED_VAT_DOC and optional))
        if required or optional:
            out.append({"kind": kind, "label": d["label"], "help": d["help"], "required": bool(required)})
    return out


def missing(form: str, has_vat: bool, uploaded_kinds: set[str], vat_unlisted: bool = False) -> list[str]:
    return [d["label"] for d in docs_for(form, has_vat, vat_unlisted) if d["required"] and d["kind"] not in uploaded_kinds]


def public_rules() -> dict:
    """Everything the application form needs to show the right fields and uploads."""
    return {
        "forms": [{"key": k, **v} for k, v in FORMS.items()],
        "docs": {k: {"vat": docs_for(k, True), "novat": docs_for(k, False)} for k in FORMS},
        "unlistedVatDoc": UNLISTED_VAT_DOC,
        "maxBytes": MAX_BYTES,
    }
