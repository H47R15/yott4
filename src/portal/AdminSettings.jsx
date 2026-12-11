// Staff: company, VAT and bank details printed on pro formas and invoices. Every change is audited.
import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Empty, Icon, fmtDate } from './ui.jsx';

const SECTIONS = [
  {
    title: 'Company', note: 'Shown on every invoice and in the wholesale terms, as art. 2250 of the Civil Code requires. Emails and the website use the trading name.',
    fields: [
      ['legal_name', 'Registered company name', { req: true, placeholder: 'Ditta individuale or S.r.l. name as registered',
        help: 'Printed only on invoices, pro formas and contracts. Never on the website or in emails.' }],
      ['trading_name', 'Trading name', { placeholder: 'Yotta', help: 'Shown on the website and as the sender of emails.' }],
      ['company_number', 'REA number', { placeholder: 'NA-1234567' }],
      ['share_capital', 'Share capital', { placeholder: 'e.g. 10.000 € fully paid' }],
      ['address', 'Registered office (sede legale)', { area: true, req: true }],
      ['email', 'Accounts email'],
      ['pec', 'PEC address', { placeholder: 'yott4@pec.it' }],
      ['phone', 'Phone'],
      ['website', 'Website'],
    ],
  },
  {
    title: 'Partita IVA', note: 'Until you add it, documents charge no IVA and say they have no fiscal value. Once added, invoices show IVA at 22%, or no IVA for EU sales (art. 41) and exports (art. 8).',
    fields: [
      ['vat_number', 'Partita IVA', { placeholder: 'IT01234567890', mono: true }],
      ['tax_code', 'Codice fiscale (if different)', { placeholder: '11 digits', mono: true }],
    ],
  },
  {
    title: 'Bank details', note: 'Printed on pro formas and invoices so customers can pay by transfer. Every change is logged and emailed to b2b@ as a fraud check.',
    bank: true,
    fields: [
      ['bank_account_name', 'Account holder', { placeholder: 'As shown on the bank account',
        help: 'Printed only on pro formas and invoices. Left out of invoice emails, and masked in the bank-change alert.' }],
      ['bank_name', 'Bank'],
      ['iban', 'IBAN', { placeholder: 'IT60 X054 2811 1010 0000 0123 456', mono: true, wide: true }],
      ['bic', 'BIC / SWIFT', { mono: true }],
    ],
  },
  {
    title: 'Invoicing', note: 'The legal invoice is the electronic one your accountant or e-invoicing provider sends through the SdI. The portal shows customers a courtesy copy with the same number and amounts.',
    fields: [
      ['payment_terms_days', 'Payment terms (days)', { placeholder: '30' }],
      ['invoice_note', 'Note printed on every invoice', { area: true, placeholder: 'Optional, e.g. returns policy' }],
    ],
  },
];

const LABEL = Object.fromEntries(SECTIONS.flatMap((s) => s.fields.map(([k, l]) => [k, l])));

export default function AdminSettings() {
  const [data, setData] = useState(null);
  const [form, setForm] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');

  const apply = (d) => { setData(d); setForm(d.values); };
  useEffect(() => { api.settings().then(apply).catch((e) => setError(e.message)); }, []);
  useEffect(() => { if (!flash) return undefined; const t = setTimeout(() => setFlash(''), 5000); return () => clearTimeout(t); }, [flash]);

  const dirty = data && Object.keys(form).filter((k) => form[k] !== data.values[k]);
  const bankDirty = dirty?.some((k) => SECTIONS[2].fields.some(([f]) => f === k));

  async function save(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      apply(await api.saveSettings(Object.fromEntries(dirty.map((k) => [k, form[k]]))));
      setFlash(bankDirty ? 'Saved. We emailed b2b@ about the bank details change.' : 'Saved');
    } catch (err) { setError(err.message); }
    setBusy(false);
  }

  if (!data) return <section className="pt-panel">{error ? <p className="pt-error">{error}</p> : <Empty icon="settings" title="Loading…" text="" />}</section>;

  return (
    <form onSubmit={save} className="pt-settings">
      <div className="pt-checks">
        <span className={data.bankReady ? 'is-ok' : 'is-todo'}><Icon name={data.bankReady ? 'check' : 'x'} /> {data.bankReady ? 'Bank details printed on invoices' : 'No bank details yet: documents ask customers to contact you'}</span>
        <span className="is-ok"><Icon name="check" /> {data.vatRegistered ? `Partita IVA ${data.values.vat_number}` : 'No Partita IVA yet: documents charge no IVA'}</span>
        <span className="is-ok"><Icon name="check" /> Issued invoices are locked and kept for 10 years</span>
      </div>

      {SECTIONS.map((sec) => (
        <section key={sec.title} className={`pt-panel ${sec.bank ? 'pt-panel--bank' : ''}`}>
          <header><h3>{sec.title}</h3>{sec.bank && <span className="pt-chip">Audited</span>}</header>
          {sec.note && <p className="pt-note pt-note--plain">{sec.note}</p>}
          <div className="pt-setgrid">
            {sec.fields.map(([k, label, o = {}]) => (
              <label key={k} className={`pt-field ${o.area ? 'pt-field--wide' : o.wide ? 'pt-field--2' : ''}`}>
                <span>{label}{o.req && <i> *</i>}</span>
                {o.area
                  ? <textarea rows={o.req ? 5 : 2} value={form[k] ?? ''} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))} placeholder={o.placeholder}
                    aria-describedby={o.help ? `set-help-${k}` : undefined} />
                  : <input value={form[k] ?? ''} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))} placeholder={o.placeholder}
                    className={o.mono ? 'pt-mono' : ''} autoComplete="off" spellCheck={false} aria-describedby={o.help ? `set-help-${k}` : undefined} />}
                {o.help && <small id={`set-help-${k}`} className="pt-field__help">{o.help}</small>}
              </label>
            ))}
          </div>
        </section>
      ))}

      <div className="pt-savebar">
        {error && <p className="pt-error">{error}</p>}
        {flash && <p className="pt-flash" role="status"><Icon name="check" /> {flash}</p>}
        <button className="btn" disabled={busy || !dirty.length}>{busy ? 'Saving…' : dirty.length ? `Save ${dirty.length} change${dirty.length > 1 ? 's' : ''}` : 'All saved'}</button>
      </div>

      <section className="pt-panel">
        <header><h3>Change log</h3><span className="pt-chip">Last 30</span></header>
        {!data.audit.length ? <p className="pt-note pt-note--plain">No changes yet.</p> : (
          <div className="pt-table pt-table--stack" role="table">
            <div className="pt-tr pt-tr--audit pt-th" role="row"><span>Setting</span><span>From</span><span>To</span><span>By</span><span>When</span></div>
            {data.audit.map((a, i) => (
              <div className="pt-tr pt-tr--audit" role="row" key={i}>
                <span className="pt-td-main">{LABEL[a.key] || a.key}</span>
                <span data-label="From" title={a.old_value}>{a.old_value || 'Empty'}</span>
                <span data-label="To" title={a.new_value}>{a.new_value || 'Empty'}</span>
                <span data-label="By">{a.changed_by}</span>
                <span data-label="When">{fmtDate(a.changed_at)}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </form>
  );
}
