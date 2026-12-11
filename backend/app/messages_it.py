"""Italian versions of the error messages the API shows to people.

The API raises its errors in English. The exception handlers in main.py pass each message through translate(),
which answers in Italian when the request's Accept-Language starts with "it" (the portal sends the page language).
A message missing here stays in English, so a new error never breaks, it just shows untranslated.
"""
import re
from typing import Callable

# Fixed messages, English -> Italian.
EXACT: dict[str, str] = {
    # middleware and sessions
    "Bad origin": "Richiesta non valida. Ricarica la pagina e riprova.",
    "That request is too large": "La richiesta è troppo grande",
    "The signature is too large": "La firma è troppo grande",
    "Too many attempts. Try again later.": "Troppi tentativi. Riprova più tardi.",
    "Not signed in": "Non hai effettuato l'accesso",
    "Please complete the security check and try again": "Completa il controllo di sicurezza e riprova",
    "Admins only": "Solo per lo staff",
    "Customers only": "Solo per i clienti",
    "Your trade account is waiting for approval": "Il tuo account rivenditore è in attesa di approvazione",
    "Please sign our wholesale terms to continue": "Firma le nostre condizioni di vendita per continuare",
    "Not found": "Non trovato",
    # sign in
    "Enter a valid email address": "Inserisci un indirizzo email valido",
    "Wait 30 seconds before asking for another code": "Attendi 30 secondi prima di chiedere un altro codice",
    "Couldn't send the code. Try again.": "Non siamo riusciti a inviare il codice. Riprova.",
    "Staff accounts sign in with Google": "Gli account dello staff accedono con Google",
    "That code has expired. Ask for a new one.": "Il codice è scaduto. Chiedine uno nuovo.",
    "Too many wrong codes. Ask for a new one.": "Troppi codici errati. Chiedine uno nuovo.",
    "That code isn't right": "Il codice non è corretto",
    "Google sign-in is not set up yet": "L'accesso con Google non è ancora configurato",
    "Couldn't reach Google. Try again.": "Impossibile contattare Google. Riprova.",
    "Google couldn't verify that account. Try again.": "Google non è riuscito a verificare l'account. Riprova.",
    "Sign-in expired. Please try again.": "L'accesso è scaduto. Riprova.",
    "This team address doesn't have staff access. Ask the account owner to add it.":
        "Questo indirizzo del team non ha accesso come staff. Chiedi al titolare dell'account di aggiungerlo.",
    "Not a staff address": "Non è un indirizzo dello staff",
    # application (richiesta di apertura account)
    "Your account is already approved": "Il tuo account è già approvato",
    "Choose a business type": "Scegli un tipo di attività",
    "Choose how your business is registered": "Scegli come è registrata la tua attività",
    "Please confirm the declaration at the end of the form": "Conferma la dichiarazione in fondo al modulo",
    "Choose the EU country your business is registered in. For an Italian business, choose an Italian business type above":
        "Scegli il Paese UE in cui è registrata la tua attività. Per un'attività italiana, scegli sopra un tipo di attività italiano",
    "For a business registered in the EU, choose an Italian or EU business type above":
        "Per un'attività registrata nell'UE, scegli sopra un tipo di attività italiano o UE",
    "Enter your Partita IVA": "Inserisci la tua Partita IVA",
    "Enter your VAT number": "Inserisci la tua Partita IVA",
    "Enter your 7-character SDI code (codice destinatario) or your PEC address, so we can send you electronic invoices":
        "Inserisci il tuo codice SDI di 7 caratteri (codice destinatario) o il tuo indirizzo PEC, "
        "così possiamo inviarti le fatture elettroniche",
    "Enter your company registration number": "Inserisci il numero di registrazione dell'azienda",
    "Unknown status": "Stato sconosciuto",
    "Unknown decision": "Decisione sconosciuta",
    "Application not found": "Richiesta non trovata",
    # VAT checks (companies.py)
    "Start the VAT number with an EU country code, like IT for Italy or FR for France.":
        "Inizia la Partita IVA con il codice di un Paese UE, come IT per l'Italia o FR per la Francia.",
    "A Partita IVA is 11 digits, like IT 01234567890. Check the number.":
        "La Partita IVA ha 11 cifre, come IT 01234567890. Controlla il numero.",
    "That VAT number doesn't look right. Check it against your VAT registration.":
        "La Partita IVA non sembra corretta. Controllala sul tuo certificato di attribuzione.",
    "Couldn't reach the EU VAT register (VIES). Try again, or fill in the details yourself.":
        "Impossibile contattare il registro IVA europeo (VIES). Riprova, oppure inserisci i dati a mano.",
    "Too many lookups. Wait a minute and try again.": "Troppe ricerche. Attendi un minuto e riprova.",
    "The EU VAT register (VIES) didn't answer. Try again, or fill in the details yourself.":
        "Il registro IVA europeo (VIES) non ha risposto. Riprova, oppure inserisci i dati a mano.",
    "The EU VAT register (VIES) is busy or unavailable. Try again, or fill in the details yourself.":
        "Il registro IVA europeo (VIES) è occupato o non disponibile. Riprova, oppure inserisci i dati a mano.",
    "Company lookup is turned off. Fill in the details yourself.":
        "La ricerca dell'azienda è disattivata. Inserisci i dati a mano.",
    "This Partita IVA isn't listed on the EU VIES register. Fill in your details below and we'll check it by hand.":
        "Questa Partita IVA non è presente nel registro europeo VIES. Inserisci i tuoi dati qui sotto e la "
        "verificheremo a mano.",
    # documents
    "Unknown document type": "Tipo di documento sconosciuto",
    "Your account is already approved. Email us to update your documents.":
        "Il tuo account è già approvato. Scrivici per aggiornare i documenti.",
    "Bad upload": "Caricamento non valido",
    "That file is over 10 MB. Try a smaller scan or photo.":
        "Il file supera i 10 MB. Prova con una scansione o una foto più leggera.",
    "That file is empty": "Il file è vuoto",
    "Upload a PDF, JPG or PNG file": "Carica un file PDF, JPG o PNG",
    "Document not found": "Documento non trovato",
    # terms and signing
    "This signing link isn't valid": "Questo link per la firma non è valido",
    "These terms are already signed. You can close this page.":
        "Le condizioni di vendita sono già firmate. Puoi chiudere questa pagina.",
    "These terms are already signed.": "Le condizioni di vendita sono già firmate.",
    "This signing link has expired. Make a new QR code on your computer.":
        "Questo link per la firma è scaduto. Crea un nuovo codice QR sul computer.",
    "This signing link has expired or was already used. Make a new QR code on your computer.":
        "Questo link per la firma è scaduto o è già stato usato. Crea un nuovo codice QR sul computer.",
    "Our terms were just updated. Reload the terms on your computer, read the new version and make a new QR code.":
        "Le condizioni di vendita sono appena state aggiornate. Ricaricale sul computer, leggi la nuova versione "
        "e crea un nuovo codice QR.",
    "Our terms were just updated. Please read the new version and sign again.":
        "Le condizioni di vendita sono appena state aggiornate. Leggi la nuova versione e firma di nuovo.",
    "Link not found": "Link non trovato",
    "Tick the box to confirm you agree and are authorised to sign":
        "Spunta la casella per confermare che accetti e che sei autorizzato a firmare",
    "Tick the second box to specifically approve the clauses listed under articles 1341 and 1342 of the Civil Code":
        "Spunta la seconda casella per approvare specificamente le clausole elencate ai sensi degli articoli "
        "1341 e 1342 del Codice civile",
    "Type your full name and role on your computer first": "Prima scrivi nome e cognome e il tuo ruolo sul computer",
    "Please draw your signature": "Traccia la tua firma nel riquadro",
    "That signature is too detailed. Clear it and sign again.": "La firma è troppo complessa. Cancellala e firma di nuovo.",
    "Your signature is too small. Please sign across the box.": "La firma è troppo piccola. Firma occupando tutto il riquadro.",
    "No signature drawn in this agreement": "In questo contratto non c'è una firma disegnata",
    # products
    "Send between 1 and 5000 products": "Invia da 1 a 5000 prodotti",
    "Product not found": "Prodotto non trovato",
    # customers
    "That email already has an approved trade account": "Questa email ha già un account rivenditore approvato",
    "Choose a business type from the list": "Scegli un tipo di attività dall'elenco",
    "That email belongs to a staff account": "Questa email appartiene a un account dello staff",
    "That email already has an account. Find it under Customers.":
        "Questa email ha già un account. Lo trovi in Clienti.",
    # orders
    "Some products in your cart are no longer available. Refresh the page and check your cart.":
        "Alcuni prodotti nel tuo carrello non sono più disponibili. Ricarica la pagina e controlla il carrello.",
    "A product on this order no longer exists. Refresh and try again.":
        "Un prodotto di questo ordine non esiste più. Ricarica e riprova.",
    "Customer not found": "Cliente non trovato",
    "Approve this customer before placing an order for them": "Approva questo cliente prima di inserire un ordine per suo conto",
    "Only trade customers can place orders": "Solo i clienti con account rivenditore possono fare ordini",
    "Order not found": "Ordine non trovato",
    "Enter the delivery address": "Inserisci l'indirizzo di consegna",
    "Choose how to deliver the order": "Scegli come consegnare l'ordine",
    "That file is over 10 MB. Zip it or split it into smaller files.":
        "Il file supera i 10 MB. Comprimilo in uno ZIP o dividilo in file più piccoli.",
    "Upload a PDF, CSV, TXT, Excel, Word, ZIP, PNG or JPG file": "Carica un file PDF, CSV, TXT, Excel, Word, ZIP, PNG o JPG",
    "Choose email delivery first": "Prima scegli la consegna via email",
    "Confirm the order before adding files": "Conferma l'ordine prima di aggiungere file",
    "File not found": "File non trovato",
    "Confirm the order before sending files": "Conferma l'ordine prima di inviare i file",
    "Add at least one file first": "Prima aggiungi almeno un file",
    # contact form and messages
    "Choose what you need": "Scegli di cosa hai bisogno",
    "Message not found": "Messaggio non trovato",
    "Unknown item": "Voce sconosciuta",
    # settings (billing.py)
    "Legal name and registered office are required on invoices":
        "Ragione sociale e sede legale sono obbligatorie in fattura",
    "That IBAN doesn't look right. Check it against your bank statement":
        "L'IBAN non sembra corretto. Controllalo sull'estratto conto",
    "BIC/SWIFT must be 8 or 11 characters": "Il BIC/SWIFT deve avere 8 o 11 caratteri",
    "Partita IVA must be IT followed by 11 digits, like IT01234567890":
        "La Partita IVA deve essere IT seguito da 11 cifre, come IT01234567890",
    "Codice fiscale is 11 digits for a company, or 16 characters for a person":
        "Il codice fiscale ha 11 cifre per un'azienda, o 16 caratteri per una persona",
    "REA number is the province and a number, like NA-1234567": "Il numero REA è la provincia e un numero, come NA-1234567",
    "PEC must be an email address, like yott4@pec.it": "La PEC deve essere un indirizzo email, come yott4@pec.it",
    "Payment terms must be between 0 and 120 days": "I termini di pagamento devono essere tra 0 e 120 giorni",
    # invoices
    "Dates must look like 2026-01-31": "Le date devono avere il formato 2026-01-31",
    "Choose a period of up to 10 years, start before end": "Scegli un periodo di massimo 10 anni, con l'inizio prima della fine",
    "Confirm the order before invoicing it": "Conferma l'ordine prima di emettere la fattura",
    "This order already has an invoice. Issue a credit note first to re-invoice it":
        "Questo ordine ha già una fattura. Emetti prima una nota di credito per fatturarlo di nuovo",
    "Choose IVA at 22%, reverse charge (Italian reseller) or not taxable (EU or export sale)":
        "Scegli IVA al 22%, reverse charge (rivenditore italiano) o non imponibile (vendita UE o export)",
    "Sales to Italian customers carry IVA at 22% or reverse charge. Not taxable is only for EU and export sales":
        "Le vendite a clienti italiani hanno IVA al 22% o reverse charge. Non imponibile vale solo per vendite UE ed export",
    "An EU sale without IVA needs the customer's VIES-valid VAT number on their account":
        "Una vendita UE senza IVA richiede che il cliente abbia sul suo account una Partita IVA valida su VIES",
    "Reverse charge (art. 17 c.6) is only for Italian resellers with a Partita IVA on their account":
        "Il reverse charge (art. 17 c.6) vale solo per rivenditori italiani con Partita IVA sul loro account",
    "The EU VAT register (VIES) isn't answering, so we can't confirm the customer's VAT number. Try again in a few minutes":
        "Il registro IVA europeo (VIES) non risponde, quindi non possiamo verificare la Partita IVA del cliente. "
        "Riprova tra qualche minuto",
    "The date of supply can't be in the future": "La data di consegna non può essere nel futuro",
    "Date of supply must look like 2026-01-31": "La data di consegna deve avere il formato 2026-01-31",
    "Invoice not found": "Fattura non trovata",
    "This invoice has already been credited": "Per questa fattura è già stata emessa una nota di credito",
    "Paid date must look like 2026-01-31": "La data di pagamento deve avere il formato 2026-01-31",
    "Only open invoices can be marked as paid": "Solo le fatture aperte possono essere segnate come pagate",
    "Unknown export": "Esportazione sconosciuta",
    # generic fallback the frontend also uses
    "Something went wrong. Try again.": "Qualcosa è andato storto. Riprova.",
}

# Document names listed in "Please upload: ..." (kyc.DOCS labels).
DOCUMENTS: dict[str, str] = {
    "Photo ID of the person ordering": "documento d'identità di chi ordina",
    "Passport or national ID card of the person ordering": "passaporto o carta d'identità di chi ordina",
    "Company register extract": "visura camerale o estratto del registro delle imprese",
    "Proof of business address": "documento che attesti l'indirizzo dell'attività",
    "VAT registration certificate": "certificato di attribuzione della Partita IVA",
}

# Form field names, as the validation handler names them ("Check the {field} field").
FIELDS: dict[str, str] = {
    "form": "modulo",
    "email": "email",
    "code": "codice",
    "credential": "credenziale",
    "turnstile": "controllo di sicurezza",
    "business form": "forma giuridica",
    "country": "Paese",
    "company name": "ragione sociale",
    "company": "azienda",
    "contact name": "nome del referente",
    "job title": "ruolo",
    "title": "ruolo",
    "name": "nome",
    "phone": "telefono",
    "business type": "tipo di attività",
    "company number": "numero di registrazione",
    "vat number": "Partita IVA",
    "sdi code": "codice SDI o PEC",
    "website": "sito web",
    "address": "indirizzo",
    "city": "città",
    "postcode": "CAP",
    "monthly volume": "volume mensile",
    "interests": "interessi",
    "message": "messaggio",
    "body": "messaggio",
    "note": "nota",
    "staff note": "nota dello staff",
    "need": "richiesta",
    "decision": "decisione",
    "declared": "dichiarazione",
    "version": "versione",
    "agree": "accettazione",
    "specific approval": "approvazione specifica",
    "strokes": "firma",
    "x": "firma",
    "y": "firma",
    "sku": "SKU",
    "platform": "piattaforma",
    "region": "regione",
    "cost pence": "costo",
    "price pence": "prezzo",
    "stock": "disponibilità",
    "lead time": "tempi di consegna",
    "active": "attivo",
    "items": "prodotti",
    "product id": "prodotto",
    "qty": "quantità",
    "status": "stato",
    "method": "metodo di consegna",
    "to": "destinatario",
    "treatment": "regime IVA",
    "supply date": "data di consegna",
    "paid date": "data di pagamento",
    "reason": "motivo",
    "values": "impostazioni",
    "user id": "cliente",
}


def _upload_list(m: re.Match) -> str:
    names = [DOCUMENTS.get(n.strip(), n.strip()) for n in m.group(1).split(", ")]
    return "Carica: " + ", ".join(names)


# Messages built with f-strings: (pattern, template). A template uses {1}, {2}... for the captured groups,
# or is a function of the match.
PATTERNS: list[tuple[re.Pattern, str | Callable[[re.Match], str]]] = [
    (re.compile(r"Please upload: (.+)"), _upload_list),
    (re.compile(r"Your VAT number should start with (\w+), the country your business is registered in"),
     "La tua Partita IVA deve iniziare con {1}, il Paese in cui è registrata la tua attività"),
    (re.compile(r"The VAT number should start with (\w+), the country the business is registered in"),
     "La Partita IVA deve iniziare con {1}, il Paese in cui è registrata l'attività"),
    (re.compile(r"You can upload up to (\d+) files for each document\. Remove one first\."),
     "Puoi caricare al massimo {1} file per ogni documento. Prima rimuovine uno."),
    (re.compile(r"SKU (.+) is already in the table"), "Lo SKU {1} è già presente nella tabella"),
    (re.compile(r"SKU (.+) is already used by another product"), "Lo SKU {1} è già usato da un altro prodotto"),
    (re.compile(r"@(\S+) addresses are staff accounts, not customers"),
     "Gli indirizzi @{1} sono account dello staff, non clienti"),
    (re.compile(r"Up to ([\d.]+) of each product per order"), "Massimo {1} pezzi di ogni prodotto per ordine"),
    (re.compile(r"Confirm (\S+) first, then choose its delivery"), "Prima conferma {1}, poi scegli la consegna"),
    (re.compile(r"An order can have up to (\d+) files\. Zip some together\."),
     "Un ordine può avere al massimo {1} file. Raggruppane alcuni in uno ZIP."),
    (re.compile(r"The customer's VAT number (\S+) is no longer valid on VIES, invoice with IVA at 22% instead"),
     "La Partita IVA {1} del cliente non è più valida su VIES, emetti la fattura con IVA al 22%"),
    (re.compile(r"The customer's VAT number is registered in (.+), not (.+)\. Check their account before invoicing without IVA"),
     "La Partita IVA del cliente è registrata in {1}, non in {2}. Controlla il suo account prima di fatturare senza IVA"),
    (re.compile(r"The (.+) VAT register isn't answering right now\. Try again in a minute, or fill in the details yourself\."),
     "Il registro IVA ({1}) non risponde in questo momento. Riprova tra un minuto, oppure inserisci i dati a mano."),
    (re.compile(r"(\w+) (\S+) isn't a valid VAT number for EU trade on the VIES register\. "
                r"Check the number, or ask your accountant whether it's enabled for VIES\."),
     "{1} {2} non è una Partita IVA valida per gli scambi UE nel registro VIES. "
     "Controlla il numero, o chiedi al tuo commercialista se è abilitata al VIES."),
    (re.compile(r"Unknown setting (.+)"), "Impostazione sconosciuta: {1}"),
    (re.compile(r"(.+) is too long"), "{1}: testo troppo lungo"),
]


def wants_italian(accept_language: str | None) -> bool:
    """True when the first language in the Accept-Language header is Italian (it, it-IT, it-CH...)."""
    if not accept_language:
        return False
    first = accept_language.split(",")[0].split(";")[0].strip().lower()
    return first.split("-")[0] == "it"


def _italian(msg: str) -> str:
    if msg in EXACT:
        return EXACT[msg]
    for rx, template in PATTERNS:
        m = rx.fullmatch(msg)
        if m:
            if callable(template):
                return template(m)
            return template.format(None, *m.groups())
    return msg


def translate(msg: str, accept_language: str | None) -> str:
    """The message in Italian when the request asks for it first, else unchanged. Unknown messages stay in English."""
    if not isinstance(msg, str) or not wants_italian(accept_language):
        return msg
    return _italian(msg)


def field_error(field: str, accept_language: str | None) -> str:
    """The validation error for one form field, in the request's language."""
    if wants_italian(accept_language):
        return f"Controlla il campo {FIELDS.get(field, field)}"
    return f"Check the {field} field"
