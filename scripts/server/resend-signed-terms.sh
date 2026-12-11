#!/usr/bin/env bash
# Resend the "Your signed Yotta wholesale terms" email, with the PDF, to whoever signed an agreement.
# Run from your Mac:  scripts/server/resend-signed-terms.sh [--yes] <agreement reference, e.g. Y4-TA-SD23SI3, or internal id>
#
# First it looks the agreement up (read only) and shows who would get the email; nothing is sent until you answer y.
# --yes skips that question. The `yott4` SSH alias must log in as root (as it does for setup.sh): the script reads
# /etc/yott4/api.env and runs Python as the yott4-api service user.
#
# Which PDF is sent:
#  - agreements signed since the PDF has been stored: exactly the PDF emailed at signing;
#  - otherwise a rebuild from the details frozen at signing (our company settings and the customer's details);
#  - agreements signed before either was stored: a rebuild from today's application details and Settings. That is only
#    allowed while the terms text (which includes our company settings) is unchanged; otherwise it stops and prints
#    the link to the stored signed copy (HTML) to send instead.
set -euo pipefail
yes=0
if [[ "${1:-}" == "--yes" ]]; then yes=1; shift; fi
id="${1:?Usage: $0 [--yes] <agreement reference or id>}"
[[ "$id" =~ ^[0-9]+$ || "$id" =~ ^[A-Za-z0-9-]{6,20}$ ]] || { echo "Give an agreement reference like Y4-TA-SD23SI3, or its id"; exit 1; }

# $1: check (read only) or send. The heredoc is quoted, so nothing in it is expanded on this Mac.
remote() {
  ssh yott4 "bash -s -- $1 $(printf %q "$id")" <<'EOF'
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "The yott4 SSH login must be root (it reads /etc/yott4/api.env)"; exit 1; }
cd /opt/yott4-api/src/backend
set -a; . /etc/yott4/api.env; set +a
# As the service user, so no database file (WAL/SHM) ends up owned by root.
runuser -u yott4-api -- /opt/yott4-api/venv/bin/python - "$1" "$2" <<'PY'
import json, sqlite3, sys
from app import billing, config, contract_pdf, mail, terms

mode, key = sys.argv[1], sys.argv[2].upper()
c = sqlite3.connect(f"file:{config.DB_PATH}?mode=ro", uri=True)
c.row_factory = sqlite3.Row
a = c.execute("SELECT a.*, r.ref FROM agreements a JOIN agreement_refs r ON r.agreement_id = a.id "
              "WHERE " + ("a.id = ?" if key.isdigit() else "r.ref = ?"), (int(key) if key.isdigit() else key,)).fetchone()
if not a:
    sys.exit("No agreement with that reference")


def one(sql):
    try:
        return c.execute(sql, (a["id"],)).fetchone()
    except sqlite3.OperationalError:  # a database from before these tables existed
        return None


stored = one("SELECT pdf FROM agreement_pdfs WHERE agreement_id = ?")
snap = one("SELECT seller_json, customer_json, via_note FROM agreement_snapshots WHERE agreement_id = ?")
warning = ""
if stored:
    pdf, source = bytes(stored["pdf"]), "the PDF stored when it was signed (unchanged)"
else:
    # The drawn signature, as stored with the agreement (every pen point is kept in the SVG).
    try:
        strokes = terms.strokes_from_svg(a["signature_svg"])
    except ValueError:
        sys.exit("This agreement has no drawn signature to put in the PDF")
    if snap:
        s, cust, via_note = json.loads(snap["seller_json"]), json.loads(snap["customer_json"]), snap["via_note"]
        source = "rebuilt from the details frozen when it was signed"
    else:
        s = billing.load_settings(c)
        app = c.execute("SELECT company_number, address, city, postcode, country, vat_number, sdi_code, reviewed_at "
                        "FROM applications WHERE user_id = ?", (a["user_id"],)).fetchone()
        cust = contract_pdf.customer(app)
        via_note = "This computer"
        if a["signature_via"] == "phone":
            link = c.execute("SELECT desktop_ip, desktop_user_agent FROM sign_links WHERE agreement_id = ?", (a["id"],)).fetchone()
            via_note = (f"Phone (scanned from the terms page opened on IP {link['desktop_ip']}, {link['desktop_user_agent']})"
                        if link else "Phone")
        source = "rebuilt from TODAY's application details and Settings"
        warning = ("WARNING: this agreement was signed before the signing details were stored. The customer's VAT, SDI/PEC "
                   "and address in the PDF are the ones on their application now, which may differ from when they signed.")
    if a["terms_version"] != terms.VERSION or a["terms_sha256"] != terms.fingerprint(s):
        sys.exit(f"Agreement {a['ref']} was signed on terms {a['terms_version']} with a different text (the terms or our "
                 "company settings have changed since), so a fresh PDF would not match what was signed. Send the stored "
                 f"signed copy instead: {config.SITE_URL}/api/documents/agreement/{a['ref']}")
    sig = {"company": a["company_name"], "name": a["signer_name"], "title": a["signer_title"], "email": a["signer_email"],
           "signed_at": a["signed_at"], "ip": a["ip"], "user_agent": a["user_agent"], "sha256": a["terms_sha256"],
           "ref": a["ref"], "specific_approval_at": a["specific_approval_at"], "via_note": via_note}
    pdf = contract_pdf.build(s, sig, strokes, a["ref"], cust)

print(f"Agreement  {a['ref']}\nCompany    {a['company_name']}\nSigned by  {a['signer_name']}, {a['signer_title']}\n"
      f"Send to    {a['signer_email']}\nPDF        {source}, {len(pdf)} bytes")
if warning:
    print(warning)
if mode == "send":
    mail.safe_send = mail.send  # here a failed send should stop with its error, not print "Sent"
    mail.terms_signed(a["signer_email"], a["company_name"], a["signer_name"], a["ref"], pdf)
    print(f"Sent to {a['signer_email']}.")
PY
EOF
}

remote check
if (( ! yes )); then
  read -r -p "Send this email now? [y/N] " ok || ok=""
  [[ "$ok" == y || "$ok" == Y ]] || { echo "Nothing sent."; exit 1; }
fi
remote send
