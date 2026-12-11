// Staff: every invoice and credit note, payments, and exports for the accountant (commercialista).
import { useEffect, useState } from 'react';
import { api, docUrl, exportUrl } from './api.js';
import { Dialog, Empty, Icon, ListToolbar, Stat, matches, money } from './ui.jsx';

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const qStart = (d) => new Date(d.getFullYear(), Math.floor(d.getMonth() / 3) * 3, 1);

function presets() {
  const now = new Date();
  const q = qStart(now);
  const lastQ = new Date(q.getFullYear(), q.getMonth() - 3, 1);
  const end = (start, months) => new Date(start.getFullYear(), start.getMonth() + months, 0);
  return [
    ['This quarter', iso(q), iso(end(q, 3))],
    ['Last quarter', iso(lastQ), iso(end(lastQ, 3))],
    ['This year', `${now.getFullYear()}-01-01`, `${now.getFullYear()}-12-31`],
    ['Last year', `${now.getFullYear() - 1}-01-01`, `${now.getFullYear() - 1}-12-31`],
    ['Everything', '2024-01-01', iso(end(now, 12))],
  ];
}

const nice = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const TREAT = { standard: 'IVA 22%', zero: 'Non-taxable (EU or export)', reverse: 'Reverse charge (art. 17 c.6)', none: 'No IVA' };

const KINDS = [['all', 'All'], ['unpaid', 'Unpaid'], ['overdue', 'Overdue'], ['paid', 'Paid'], ['credit', 'Credit notes']];
const KIND_TEST = {
  all: () => true,
  unpaid: (i) => i.kind === 'invoice' && i.status === 'issued',
  overdue: (i, today) => i.kind === 'invoice' && i.status === 'issued' && i.due_date && i.due_date < today,
  paid: (i) => i.kind === 'invoice' && i.status === 'paid',
  credit: (i) => i.kind === 'credit',
};

// The accountant's downloads for the chosen period, opened from Export on the invoice list.
function ExportDialog({ range, onClose }) {
  return (
    <Dialog title="Export for your accountant" onClose={onClose} className="pt-export">
      <span className="pt-chip">{nice(range[0])} to {nice(range[1])}</span>
      <div className="pt-exports">
        <a className="pt-exp" href={exportUrl('records.zip', range[0], range[1])}>
          <Icon name="download" /><div><strong>Full records pack (.zip)</strong><small>Courtesy copies of every invoice and credit note, the sales ledger, IVA summary and EU sales list. Send this to your accountant.</small></div>
        </a>
        <a className="pt-exp" href={exportUrl('sales-ledger.csv', range[0], range[1])}>
          <Icon name="download" /><div><strong>Sales ledger (.csv)</strong><small>One row per document with taxable amount, IVA, total, customer VAT number and SDI code. Opens in Excel.</small></div>
        </a>
        <a className="pt-exp" href={exportUrl('iva-summary.csv', range[0], range[1])}>
          <Icon name="download" /><div><strong>IVA return figures (.csv)</strong><small>Sales side of the periodic IVA return (LIPE) for the period. Your accountant adds purchases.</small></div>
        </a>
        <a className="pt-exp" href={exportUrl('intra-eu-sales.csv', range[0], range[1])}>
          <Icon name="download" /><div><strong>EU sales list (.csv)</strong><small>Non-taxable sales to other EU countries, per customer VAT number, for Intrastat.</small></div>
        </a>
      </div>
      <p className="pt-note pt-note--plain">
        The legal invoices are the electronic ones on the SdI: these figures help your accountant check them and file the IVA return.
        Records are grouped by date of supply. Issued invoices can't be edited or deleted, so the numbers always match what customers received. Keep records for 10 years.
      </p>
    </Dialog>
  );
}

// Phones: the period (quarters, years or exact dates), opened from the calendar button on the invoice list.
function PeriodDialog({ presets: P, range, setRange, onClose }) {
  return (
    <Dialog title="Period" onClose={onClose} className="pt-perioddlg">
      <div className="pt-choices" role="radiogroup" aria-label="Quick periods">
        {P.map(([label, a, b]) => {
          const on = range[0] === a && range[1] === b;
          return (
            <button key={label} type="button" role="radio" aria-checked={on} className={on ? 'is-on' : ''} onClick={() => { setRange([a, b]); onClose(); }}>
              <span>{label}<small>{nice(a)} to {nice(b)}</small></span>{on && <Icon name="check" />}
            </button>
          );
        })}
      </div>
      <p className="pt-dlg-sub">Exact dates</p>
      <div className="pt-dates">
        <label><span>From (date of supply)</span><input type="date" value={range[0]} max={range[1]} onChange={(e) => e.target.value && setRange([e.target.value, range[1]])} /></label>
        <label><span>To</span><input type="date" value={range[1]} min={range[0]} onChange={(e) => e.target.value && setRange([range[0], e.target.value])} /></label>
      </div>
      <button type="button" className="btn btn--small pt-dlg-done" onClick={onClose}>Show invoices</button>
    </Dialog>
  );
}

export default function AdminInvoices() {
  const P = presets();
  const [range, setRange] = useState([P[0][1], P[0][2]]);
  const [data, setData] = useState(null);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('all');
  const [exporting, setExporting] = useState(false);
  const [picking, setPicking] = useState(false);
  const [open, setOpen] = useState(null);
  const [reason, setReason] = useState('');
  const [paid, setPaid] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');

  const load = () => api.invoices(range[0], range[1]).then(setData).catch((e) => { setError(e.message); setData({ items: [], summary: {} }); });
  useEffect(() => { setData(null); load(); }, [range]); // eslint-disable-line react-hooks/exhaustive-deps

  async function act(fn, msg) {
    setBusy(true); setError('');
    try { await fn(); setFlash(msg); setOpen(null); await load(); } catch (e) { setError(e.message); }
    setBusy(false);
  }

  const s = data?.summary || {};
  const unpaid = (data?.items || []).filter((i) => i.kind === 'invoice' && i.status === 'issued');
  const overdue = unpaid.filter((i) => i.due_date && i.due_date < iso(new Date()));
  const period = P.find(([, a, b]) => range[0] === a && range[1] === b)?.[0] || 'Custom dates';
  const shown = (data?.items || []).filter((i) => KIND_TEST[kind](i, iso(new Date())) && matches(i, q));

  return (
    <>
      {/* on phones this panel is hidden: the period opens from the calendar button on the invoice list */}
      <section className="pt-panel pt-period">
        <div className="pt-tabs" role="tablist">
          {P.map(([label, a, b]) => (
            <button key={label} role="tab" aria-selected={range[0] === a && range[1] === b} className={range[0] === a && range[1] === b ? 'is-on' : ''}
              onClick={() => setRange([a, b])}>{label}</button>
          ))}
        </div>
        <div className="pt-dates">
          <label><span>From (date of supply)</span><input type="date" value={range[0]} onChange={(e) => e.target.value && setRange([e.target.value, range[1]])} /></label>
          <label><span>To</span><input type="date" value={range[1]} onChange={(e) => e.target.value && setRange([range[0], e.target.value])} /></label>
        </div>
      </section>

      <p className="pt-period-now">{period} · {nice(range[0])} to {nice(range[1])}</p>
      <div className="pt-stats">
        <Stat label="Sales ex IVA (VP2)" value={data ? money(s.box6 || 0) : null} note={data ? `${s.invoices || 0} invoices, ${s.credits || 0} credit notes` : ''} />
        <Stat label="IVA on sales (VP4)" value={data ? money(s.box1 || 0) : null} note={data?.vatRegistered ? ([s.zero_net ? `${money(s.zero_net)} non-taxable EU and export` : '', s.reverse_net ? `${money(s.reverse_net)} reverse charge, IVA paid by the reseller` : ''].filter(Boolean).join(' · ') || 'Sales at 22%') : 'No Partita IVA set'} />
        <Stat label="Unpaid" value={data ? money(unpaid.reduce((t, i) => t + i.gross_pence, 0)) : null} note={data ? `${unpaid.length} open, ${overdue.length} overdue` : ''} />
      </div>


      <section className="pt-panel">
        <ListToolbar q={q} onQ={setQ} placeholder="Search number, customer, order" filters={KINDS} filter={kind} onFilter={setKind}>
          <button className={`btn btn--small btn--ghost pt-phone-only${period !== P[0][0] ? ' is-set' : ''}`} onClick={() => setPicking(true)}
            aria-label={`Period: ${period}`} title={`Period: ${period}`}><Icon name="calendar" /><span className="pt-btnlabel">Period</span></button>
          <button className="btn btn--small btn--ghost" onClick={() => setExporting(true)} aria-label="Export for your accountant" title="Export for your accountant"><Icon name="download" /><span className="pt-btnlabel">Export</span></button>
        </ListToolbar>
        {exporting && <ExportDialog range={range} onClose={() => setExporting(false)} />}
        {picking && <PeriodDialog presets={P} range={range} setRange={setRange} onClose={() => setPicking(false)} />}
        {flash && <p className="pt-flash" role="status"><Icon name="check" /> {flash}</p>}
        {error && <p className="pt-error">{error}</p>}
        {!data ? <Empty icon="invoices" title="Loading…" text="" /> : !data.items.length ? (
          <Empty icon="invoices" title="No invoices in this period"
            text={data.bankReady ? 'Issue an invoice from a confirmed order in Shipments.' : 'Issue invoices from confirmed orders in Shipments. Until you add bank details in Settings, invoices ask customers to contact you for them.'} />
        ) : !shown.length ? (
          <Empty icon="invoices" title="Nothing matches" text="Try another search or filter." />
        ) : (
          <div className="pt-apps">
            {shown.map((i) => (
              <article key={i.id} className={`pt-app-row ${open === i.id ? 'is-open' : ''}`}>
                <button className="pt-app-row__head" onClick={() => { setOpen(open === i.id ? null : i.id); setReason(''); setPaid(iso(new Date())); }} aria-expanded={open === i.id}>
                  <div><strong>{i.number} · {i.customer}</strong><span>{i.kind === 'credit' ? `Credits ${i.credits_number}` : i.order_ref} · {TREAT[i.vat_treatment]} · supplied {nice(i.supply_date)}</span></div>
                  <span className="pt-app-row__meta"><span>{money(i.gross_pence)}</span><span>{nice(i.issue_date)}</span></span>
                  <i className={`pt-role pt-role--${i.kind === 'credit' ? 'rejected' : i.status === 'paid' ? 'approved' : i.status === 'credited' ? 'new' : i.due_date < iso(new Date()) ? 'rejected' : 'pending'}`}>
                    {i.kind === 'credit' ? 'Credit note' : i.status === 'paid' ? 'Paid' : i.status === 'credited' ? 'Credited' : i.due_date < iso(new Date()) ? 'Overdue' : 'Unpaid'}
                  </i>
                </button>
                {open === i.id && (
                  <div className="pt-app-row__body">
                    <dl className="pt-summary pt-summary--3">
                      <div><dt>Net</dt><dd>{money(i.net_pence)}</dd></div>
                      <div><dt>IVA</dt><dd>{money(i.vat_pence)} ({i.vat_rate_bp / 100}%)</dd></div>
                      <div><dt>Gross</dt><dd>{money(i.gross_pence)}</dd></div>
                      {i.kind === 'invoice' && <div><dt>Due</dt><dd>{nice(i.due_date)}</dd></div>}
                      {i.paid_date && <div><dt>Paid</dt><dd>{nice(i.paid_date)}</dd></div>}
                      {i.reason && <div className="is-full"><dt>Reason</dt><dd>{i.reason}</dd></div>}
                      <div><dt>Issued by</dt><dd>{i.created_by}</dd></div>
                    </dl>
                    <div className="pt-actions">
                      <a className="btn btn--small btn--ghost" href={docUrl.invoice(i.number)} target="_blank" rel="noreferrer"><Icon name="invoices" /> Open document</a>
                      {i.kind === 'invoice' && i.status === 'issued' && (
                        <span className="pt-inline">
                          <input type="date" value={paid} onChange={(e) => setPaid(e.target.value)} aria-label="Date paid" />
                          <button className="btn btn--small" disabled={busy || !paid} onClick={() => act(() => api.markPaid(i.id, paid), `${i.number} marked as paid`)}><Icon name="check" /> Mark paid</button>
                        </span>
                      )}
                      {i.kind === 'invoice' && i.status === 'paid' && (
                        <button className="btn btn--small btn--ghost" disabled={busy} onClick={() => act(() => api.markPaid(i.id, ''), `${i.number} marked as unpaid`)}>Mark unpaid</button>
                      )}
                    </div>
                    {i.kind === 'invoice' && i.status !== 'credited' && (
                      <div className="pt-credit">
                        <label className="pt-field"><span>Cancel with a credit note</span>
                          <input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="Reason, e.g. order cancelled, wrong price" /></label>
                        <button className="btn btn--small btn--ghost pt-danger" disabled={busy || reason.trim().length < 3}
                          onClick={() => act(() => api.creditInvoice(i.id, reason), `Credit note issued for ${i.number}`)}><Icon name="x" /> Issue credit note</button>
                      </div>
                    )}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
