// Print button on invoice, credit note and pro forma pages (kept out of inline scripts for the CSP).
document.querySelectorAll('[data-print]').forEach((b) => b.addEventListener('click', () => window.print()));
