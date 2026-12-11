// Staff: every invoice and credit note, payments, and exports for the accountant (commercialista).
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import i18n from '../i18n/index.js';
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
    ['thisQuarter', iso(q), iso(end(q, 3))],
    ['lastQuarter', iso(lastQ), iso(end(lastQ, 3))],
    ['thisYear', `${now.getFullYear()}-01-01`, `${now.getFullYear()}-12-31`],
    ['lastYear', `${now.getFullYear() - 1}-01-01`, `${now.getFullYear() - 1}-12-31`],
    ['everything', '2024-01-01', iso(end(now, 12))],
  ];
}

const nice = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString(i18n.resolvedLanguage === 'it' ? 'it-IT' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

const KINDS = ['all', 'unpaid', 'overdue', 'paid', 'credit'];
const KIND_TEST = {
  all: () => true,
  unpaid: (i) => i.kind === 'invoice' && i.status === 'issued',
  overdue: (i, today) => i.kind === 'invoice' && i.status === 'issued' && i.due_date && i.due_date < today,
  paid: (i) => i.kind === 'invoice' && i.status === 'paid',
  credit: (i) => i.kind === 'credit',
};

// The accountant's downloads for the chosen period, opened from Export on the invoice list.
function ExportDialog({ range, onClose }) {
  const { t } = useTranslation();
  return (
    <Dialog title={t('portal.staff.invoices.export.title')} onClose={onClose} className="pt-export">
      <span className="pt-chip">{t('portal.staff.invoices.range', { from: nice(range[0]), to: nice(range[1]) })}</span>
      <div className="pt-exports">
        <a className="pt-exp" href={exportUrl('records.zip', range[0], range[1])}>
          <Icon name="download" /><div><strong>{t('portal.staff.invoices.export.packTitle')}</strong><small>{t('portal.staff.invoices.export.packText')}</small></div>
        </a>
        <a className="pt-exp" href={exportUrl('sales-ledger.csv', range[0], range[1])}>
          <Icon name="download" /><div><strong>{t('portal.staff.invoices.export.ledgerTitle')}</strong><small>{t('portal.staff.invoices.export.ledgerText')}</small></div>
        </a>
        <a className="pt-exp" href={exportUrl('iva-summary.csv', range[0], range[1])}>
          <Icon name="download" /><div><strong>{t('portal.staff.invoices.export.ivaTitle')}</strong><small>{t('portal.staff.invoices.export.ivaText')}</small></div>
        </a>
        <a className="pt-exp" href={exportUrl('intra-eu-sales.csv', range[0], range[1])}>
          <Icon name="download" /><div><strong>{t('portal.staff.invoices.export.euTitle')}</strong><small>{t('portal.staff.invoices.export.euText')}</small></div>
        </a>
      </div>
      <p className="pt-note pt-note--plain">
        {t('portal.staff.invoices.export.note1')}
        {' '}{t('portal.staff.invoices.export.note2')}
      </p>
    </Dialog>
  );
}

// Phones: the period (quarters, years or exact dates), opened from the calendar button on the invoice list.
function PeriodDialog({ presets: P, range, setRange, onClose }) {
  const { t } = useTranslation();
  return (
    <Dialog title={t('portal.staff.invoices.period.title')} onClose={onClose} className="pt-perioddlg">
      <div className="pt-choices" role="radiogroup" aria-label={t('portal.staff.invoices.period.quick')}>
        {P.map(([label, a, b]) => {
          const on = range[0] === a && range[1] === b;
          return (
            <button key={label} type="button" role="radio" aria-checked={on} className={on ? 'is-on' : ''} onClick={() => { setRange([a, b]); onClose(); }}>
              <span>{t(`portal.staff.invoices.presets.${label}`)}<small>{t('portal.staff.invoices.range', { from: nice(a), to: nice(b) })}</small></span>{on && <Icon name="check" />}
            </button>
          );
        })}
      </div>
      <p className="pt-dlg-sub">{t('portal.staff.invoices.period.exact')}</p>
      <div className="pt-dates">
        <label><span>{t('portal.staff.invoices.period.from')}</span><input type="date" value={range[0]} max={range[1]} onChange={(e) => e.target.value && setRange([e.target.value, range[1]])} /></label>
        <label><span>{t('portal.staff.invoices.period.to')}</span><input type="date" value={range[1]} min={range[0]} onChange={(e) => e.target.value && setRange([range[0], e.target.value])} /></label>
      </div>
      <button type="button" className="btn btn--small pt-dlg-done" onClick={onClose}>{t('portal.staff.invoices.period.show')}</button>
    </Dialog>
  );
}

export default function AdminInvoices() {
  const { t } = useTranslation();
  const kinds = KINDS.map((k) => [k, t(`portal.staff.invoices.kinds.${k}`)]);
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
  const presetKey = P.find(([, a, b]) => range[0] === a && range[1] === b)?.[0];
  const period = presetKey ? t(`portal.staff.invoices.presets.${presetKey}`) : t('portal.staff.invoices.period.custom');
  const shown = (data?.items || []).filter((i) => KIND_TEST[kind](i, iso(new Date())) && matches(i, q));

  return (
    <>
      {/* on phones this panel is hidden: the period opens from the calendar button on the invoice list */}
      <section className="pt-panel pt-period">
        <div className="pt-tabs" role="tablist">
          {P.map(([label, a, b]) => (
            <button key={label} role="tab" aria-selected={range[0] === a && range[1] === b} className={range[0] === a && range[1] === b ? 'is-on' : ''}
              onClick={() => setRange([a, b])}>{t(`portal.staff.invoices.presets.${label}`)}</button>
          ))}
        </div>
        <div className="pt-dates">
          <label><span>{t('portal.staff.invoices.period.from')}</span><input type="date" value={range[0]} onChange={(e) => e.target.value && setRange([e.target.value, range[1]])} /></label>
          <label><span>{t('portal.staff.invoices.period.to')}</span><input type="date" value={range[1]} onChange={(e) => e.target.value && setRange([range[0], e.target.value])} /></label>
        </div>
      </section>

      <p className="pt-period-now">{period} · {t('portal.staff.invoices.range', { from: nice(range[0]), to: nice(range[1]) })}</p>
      <div className="pt-stats">
        <Stat label={t('portal.staff.invoices.stats.sales')} value={data ? money(s.box6 || 0) : null} note={data ? t('portal.staff.invoices.stats.salesNote', { invoices: s.invoices || 0, credits: s.credits || 0 }) : ''} />
        <Stat label={t('portal.staff.invoices.stats.iva')} value={data ? money(s.box1 || 0) : null} note={data?.vatRegistered ? ([s.zero_net ? t('portal.staff.invoices.stats.zeroNet', { amount: money(s.zero_net) }) : '', s.reverse_net ? t('portal.staff.invoices.stats.reverseNet', { amount: money(s.reverse_net) }) : ''].filter(Boolean).join(' · ') || t('portal.staff.invoices.stats.at22')) : t('portal.staff.invoices.stats.noVat')} />
        <Stat label={t('portal.staff.invoices.stats.unpaid')} value={data ? money(unpaid.reduce((sum, i) => sum + i.gross_pence, 0)) : null} note={data ? t('portal.staff.invoices.stats.unpaidNote', { open: unpaid.length, overdue: overdue.length }) : ''} />
      </div>


      <section className="pt-panel">
        <ListToolbar q={q} onQ={setQ} placeholder={t('portal.staff.invoices.search')} filters={kinds} filter={kind} onFilter={setKind}>
          <button className={`btn btn--small btn--ghost pt-phone-only${presetKey !== P[0][0] ? ' is-set' : ''}`} onClick={() => setPicking(true)}
            aria-label={t('portal.staff.invoices.period.aria', { period })} title={t('portal.staff.invoices.period.aria', { period })}><Icon name="calendar" /><span className="pt-btnlabel">{t('portal.staff.invoices.period.button')}</span></button>
          <button className="btn btn--small btn--ghost" onClick={() => setExporting(true)} aria-label={t('portal.staff.invoices.export.title')} title={t('portal.staff.invoices.export.title')}><Icon name="download" /><span className="pt-btnlabel">{t('portal.staff.invoices.export.button')}</span></button>
        </ListToolbar>
        {exporting && <ExportDialog range={range} onClose={() => setExporting(false)} />}
        {picking && <PeriodDialog presets={P} range={range} setRange={setRange} onClose={() => setPicking(false)} />}
        {flash && <p className="pt-flash" role="status"><Icon name="check" /> {flash}</p>}
        {error && <p className="pt-error">{error}</p>}
        {!data ? <Empty icon="invoices" title={t('portal.staff.common.loading')} text="" /> : !data.items.length ? (
          <Empty icon="invoices" title={t('portal.staff.invoices.emptyTitle')}
            text={data.bankReady ? t('portal.staff.invoices.emptyBank') : t('portal.staff.invoices.emptyNoBank')} />
        ) : !shown.length ? (
          <Empty icon="invoices" title={t('portal.staff.common.nothingMatches')} text={t('portal.staff.common.tryAnother')} />
        ) : (
          <div className="pt-apps">
            {shown.map((i) => (
              <article key={i.id} className={`pt-app-row ${open === i.id ? 'is-open' : ''}`}>
                <button className="pt-app-row__head" onClick={() => { setOpen(open === i.id ? null : i.id); setReason(''); setPaid(iso(new Date())); }} aria-expanded={open === i.id}>
                  <div><strong>{i.number} · {i.customer}</strong><span>{i.kind === 'credit' ? t('portal.staff.invoices.credits', { number: i.credits_number }) : i.order_ref} · {i.vat_treatment ? t(`portal.staff.invoices.treat.${i.vat_treatment}`, { defaultValue: '' }) : ''} · {t('portal.staff.invoices.supplied', { date: nice(i.supply_date) })}</span></div>
                  <span className="pt-app-row__meta"><span>{money(i.gross_pence)}</span><span>{nice(i.issue_date)}</span></span>
                  <i className={`pt-role pt-role--${i.kind === 'credit' ? 'rejected' : i.status === 'paid' ? 'approved' : i.status === 'credited' ? 'new' : i.due_date < iso(new Date()) ? 'rejected' : 'pending'}`}>
                    {t(`portal.staff.invoices.status.${i.kind === 'credit' ? 'credit' : i.status === 'paid' ? 'paid' : i.status === 'credited' ? 'credited' : i.due_date < iso(new Date()) ? 'overdue' : 'unpaid'}`)}
                  </i>
                </button>
                {open === i.id && (
                  <div className="pt-app-row__body">
                    <dl className="pt-summary pt-summary--3">
                      <div><dt>{t('portal.staff.invoices.net')}</dt><dd>{money(i.net_pence)}</dd></div>
                      <div><dt>{t('portal.staff.invoices.iva')}</dt><dd>{money(i.vat_pence)} ({i.vat_rate_bp / 100}%)</dd></div>
                      <div><dt>{t('portal.staff.invoices.gross')}</dt><dd>{money(i.gross_pence)}</dd></div>
                      {i.kind === 'invoice' && <div><dt>{t('portal.staff.invoices.due')}</dt><dd>{nice(i.due_date)}</dd></div>}
                      {i.paid_date && <div><dt>{t('portal.staff.invoices.paid')}</dt><dd>{nice(i.paid_date)}</dd></div>}
                      {i.reason && <div className="is-full"><dt>{t('portal.staff.invoices.reason')}</dt><dd>{i.reason}</dd></div>}
                      <div><dt>{t('portal.staff.invoices.issuedBy')}</dt><dd>{i.created_by}</dd></div>
                    </dl>
                    <div className="pt-actions">
                      <a className="btn btn--small btn--ghost" href={docUrl.invoice(i.number)} target="_blank" rel="noreferrer"><Icon name="invoices" /> {t('portal.staff.invoices.open')}</a>
                      {i.kind === 'invoice' && i.status === 'issued' && (
                        <span className="pt-inline">
                          <input type="date" value={paid} onChange={(e) => setPaid(e.target.value)} aria-label={t('portal.staff.invoices.datePaid')} />
                          <button className="btn btn--small" disabled={busy || !paid} onClick={() => act(() => api.markPaid(i.id, paid), t('portal.staff.invoices.markedPaid', { number: i.number }))}><Icon name="check" /> {t('portal.staff.invoices.markPaid')}</button>
                        </span>
                      )}
                      {i.kind === 'invoice' && i.status === 'paid' && (
                        <button className="btn btn--small btn--ghost" disabled={busy} onClick={() => act(() => api.markPaid(i.id, ''), t('portal.staff.invoices.markedUnpaid', { number: i.number }))}>{t('portal.staff.invoices.markUnpaid')}</button>
                      )}
                    </div>
                    {i.kind === 'invoice' && i.status !== 'credited' && (
                      <div className="pt-credit">
                        <label className="pt-field"><span>{t('portal.staff.invoices.creditLabel')}</span>
                          <input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder={t('portal.staff.invoices.creditPlaceholder')} /></label>
                        <button className="btn btn--small btn--ghost pt-danger" disabled={busy || reason.trim().length < 3}
                          onClick={() => act(() => api.creditInvoice(i.id, reason), t('portal.staff.invoices.creditIssued', { number: i.number }))}><Icon name="x" /> {t('portal.staff.invoices.issueCredit')}</button>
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
