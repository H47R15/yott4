// Staff: customer pre-orders, from pending through to delivered.
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StaffOrderForm } from './StaffForms.jsx';
import { api, docUrl, uploadOrderFile } from './api.js';
import { Empty, Icon, ListToolbar, mailHref, matches, fmtDate, fmtSize, money } from './ui.jsx';
import { OrderLines, OrderStatus } from './Shop.jsx';

const FILTERS = ['pending', 'confirmed', 'shipped', 'delivered', 'cancelled', 'all'];
const NEXT = {
  pending: [['confirmed', 'confirm', 'check']],
  confirmed: [['shipped', 'ship', 'truck']],
  shipped: [['delivered', 'deliver', 'check']],
  delivered: [],
  cancelled: [['pending', 'reopen', 'orders']],
};

// How a confirmed order reaches the customer: the business address on file, another address,
// or email, where we upload the files and the customer downloads them from the portal.
function Delivery({ order: o, busy, setBusy, setError, onDone }) {
  const { t } = useTranslation();
  const saved = o.delivery_method === 'email' ? 'email'
    : o.delivery_method === 'address' ? (o.delivery_to === o.business_address ? 'business' : 'other') : '';
  const [choice, setChoice] = useState(saved);
  const [other, setOther] = useState(saved === 'other' ? o.delivery_to : '');
  const [uploading, setUploading] = useState('');
  const locked = !['confirmed', 'shipped'].includes(o.status);
  const changed = choice !== saved || (choice === 'other' && other.trim() !== (o.delivery_to || ''));

  async function run(fn, msg) {
    setBusy(true); setError('');
    try { await fn(); onDone(msg); } catch (e) { setError(e.message); }
    setBusy(false);
  }
  const save = () => run(() => (choice === 'email' ? api.setDelivery(o.id, 'email', '')
    : api.setDelivery(o.id, 'address', choice === 'business' ? o.business_address : other)), t('portal.staff.orders.delivery.savedOn', { ref: o.ref }));

  async function upload(e) {
    const files = [...e.target.files]; e.target.value = '';
    setError('');
    let added = 0;
    for (const f of files) {
      setUploading(f.name);
      try { await uploadOrderFile(o.id, f); added += 1; } catch (err) { setError(err.message); break; }
    }
    setUploading('');
    if (added) onDone(t('portal.staff.orders.delivery.filesAdded', { count: added, ref: o.ref }));
  }

  if (o.status === 'pending') return null; // chosen once the order is confirmed
  if (locked) {
    return o.delivery_method ? (
      <div className="pt-delivery">
        <span className="pt-delivery__label">{t('portal.staff.orders.delivery.label')}</span>
        <p>{o.delivery_method === 'email' ? t('portal.staff.orders.delivery.digitalTo', { email: o.delivery_to }) : o.delivery_to}</p>
        {o.files.length > 0 && <FileList order={o} />}
      </div>
    ) : null;
  }
  return (
    <div className="pt-delivery">
      <label className="pt-field">
        <span>{t('portal.staff.orders.delivery.deliverTo')}</span>
        <select value={choice} onChange={(e) => setChoice(e.target.value)}>
          <option value="" disabled>{t('portal.staff.orders.delivery.choose')}</option>
          {o.business_address && <option value="business">{t('portal.staff.orders.delivery.business', { address: o.business_address })}</option>}
          <option value="other">{t('portal.staff.orders.delivery.other')}</option>
          <option value="email">{t('portal.staff.orders.delivery.email', { email: o.email })}</option>
        </select>
      </label>
      {choice === 'other' && (
        <label className="pt-field">
          <span>{t('portal.staff.orders.delivery.postal')}</span>
          <textarea rows={3} maxLength={400} value={other} onChange={(e) => setOther(e.target.value)} placeholder={t('portal.staff.orders.delivery.postalPlaceholder')} />
        </label>
      )}
      {changed && choice && (
        <div className="pt-actions">
          <button className="btn btn--small" disabled={busy || (choice === 'other' && other.trim().length < 5)} onClick={save}><Icon name="check" /> {t('portal.staff.orders.delivery.save')}</button>
        </div>
      )}
      {saved === 'email' && !changed && (
        <>
          <p className="pt-hint">{t('portal.staff.orders.delivery.uploadHint')}
            {' '}{t('portal.staff.orders.delivery.uploadHint2')}</p>
          {o.files.length > 0 && <FileList order={o} onRemove={(f) => run(() => api.removeOrderFile(o.id, f.id), t('portal.staff.orders.delivery.removed', { name: f.filename }))} busy={busy} />}
          <div className="pt-actions">
            <label className={`btn btn--small btn--ghost ${uploading || busy ? 'is-disabled' : ''}`}>
              <Icon name="upload" /> {uploading ? t('portal.staff.orders.delivery.uploading', { name: uploading }) : t('portal.staff.orders.delivery.addFiles')}
              <input type="file" multiple hidden disabled={!!uploading || busy} onChange={upload}
                accept=".pdf,.csv,.txt,.zip,.xlsx,.xls,.docx,.png,.jpg,.jpeg" />
            </label>
            {o.files.length > 0 && (
              <button className="btn btn--small" disabled={busy || !!uploading}
                onClick={() => run(() => api.sendOrderFiles(o.id), t('portal.staff.orders.delivery.filesSent', { ref: o.ref }))}>
                <Icon name="check" /> {o.files_sent_at ? t('portal.staff.orders.delivery.sendAgain') : t('portal.staff.orders.delivery.send', { count: o.files.length })}
              </button>
            )}
          </div>
          <small className="pt-hint">{t('portal.staff.orders.delivery.types')}</small>
        </>
      )}
    </div>
  );
}

function FileList({ order: o, onRemove, busy }) {
  const { t } = useTranslation();
  return (
    <ul className="pt-files">
      {o.files.map((f) => (
        <li key={f.id}>
          <a href={docUrl.orderFile(f.id)}><Icon name="download" /> {f.filename}</a>
          <small>{fmtSize(f.size)} · {f.first_downloaded_at ? t('portal.staff.orders.files.downloaded', { date: fmtDate(f.first_downloaded_at) }) : o.files_sent_at ? t('portal.staff.orders.files.notDownloaded') : t('portal.staff.orders.files.notSent')}</small>
          {onRemove && !f.first_downloaded_at && (
            <button type="button" className="pt-iconbtn" disabled={busy} aria-label={t('portal.staff.orders.files.removeNamed', { name: f.filename })} title={t('portal.staff.orders.files.remove')} onClick={() => onRemove(f)}><Icon name="x" /></button>
          )}
        </li>
      ))}
    </ul>
  );
}

const cost = (o) => (o.items.some((i) => i.cost_pence == null) ? null : o.items.reduce((s, i) => s + i.cost_pence * i.qty, 0));

export default function AdminOrders({ onCount }) {
  const { t, i18n } = useTranslation();
  const loc = i18n.resolvedLanguage === 'it' ? 'it-IT' : 'en-GB';
  const filters = FILTERS.map((k) => [k, t(`portal.staff.orders.filters.${k}`)]);
  const [filter, setFilter] = useState('pending');
  const [q, setQ] = useState('');
  const [newOrder, setNewOrder] = useState(false);
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');
  const [treatment, setTreatment] = useState('standard');
  const [supply, setSupply] = useState('');

  const load = (f = filter) => api.adminOrders(f).then(setRows).catch((e) => { setRows([]); setError(e.message); });
  useEffect(() => { setRows(null); setOpen(null); load(filter); }, [filter]); // eslint-disable-line react-hooks/exhaustive-deps

  async function move(o, status) {
    setBusy(true); setError('');
    try {
      await api.updateOrder(o.id, status, note);
      setFlash(`${t('portal.staff.orders.flash.moved', { ref: o.ref, status: t(`portal.staff.orders.statusWord.${status}`) })} ${status === 'pending' ? '' : t('portal.staff.orders.flash.emailed')}`);
      setOpen(null); load(); onCount?.();
    } catch (e) { setError(e.message); }
    setBusy(false);
  }

  async function invoice(o) {
    setBusy(true); setError('');
    try {
      const inv = await api.issueInvoice(o.id, treatment, supply);
      setFlash(t('portal.staff.orders.flash.invoiced', { number: inv.number }));
      load();
    } catch (e) { setError(e.message); }
    setBusy(false);
  }

  async function saveNote(o) {
    setBusy(true); setError('');
    try { await api.updateOrder(o.id, o.status, note); setFlash(t('portal.staff.orders.flash.noteSaved', { ref: o.ref })); load(); }
    catch (e) { setError(e.message); }
    setBusy(false);
  }

  const shown = (rows || []).filter((o) => matches(o, q));
  const units = (n) => t('portal.staff.orders.units', { count: n, n: n.toLocaleString(loc, { useGrouping: 'always' }) });

  const placed = (msg) => { setNewOrder(false); setFlash(msg); onCount?.(); if (filter === 'pending') { setRows(null); load(); } else setFilter('pending'); };

  return (
    <>
    {newOrder && (
      <section className="pt-panel pt-panel--edit">
        <header><h3>{t('portal.staff.orders.newPreorder')}</h3></header>
        <StaffOrderForm onDone={placed} onCancel={() => setNewOrder(false)} />
      </section>
    )}
    <section className="pt-panel">
      <ListToolbar q={q} onQ={setQ} placeholder={t('portal.staff.orders.search')} filters={filters} filter={filter} onFilter={setFilter}>
        <button className="btn btn--small" onClick={() => { setNewOrder(true); setFlash(''); }} aria-label={t('portal.staff.orders.newPreorder')} title={t('portal.staff.orders.newPreorder')}><Icon name="plus" /><span className="pt-btnlabel">{t('portal.staff.orders.newPreorder')}</span></button>
      </ListToolbar>
      {flash && <p className="pt-flash" role="status"><Icon name="check" /> {flash}</p>}
      {error && <p className="pt-error">{error}</p>}
      {!rows ? <Empty icon="shipments" title={t('portal.staff.common.loading')} text="" /> : !rows.length ? (
        <Empty icon="shipments" title={filter === 'pending' ? t('portal.staff.orders.emptyPendingTitle') : t('portal.staff.orders.emptyTitle')}
          text={filter === 'pending' ? t('portal.staff.orders.emptyPendingText') : t('portal.staff.orders.emptyText')} />
      ) : !shown.length ? (
        <Empty icon="shipments" title={t('portal.staff.common.nothingMatches')} text={t('portal.staff.orders.noMatchText')} />
      ) : (
        <div className="pt-apps">
          {shown.map((o) => {
            const c = cost(o);
            return (
              <article key={o.id} className={`pt-app-row ${open === o.id ? 'is-open' : ''}`}>
                <button className="pt-app-row__head" onClick={() => { setOpen(open === o.id ? null : o.id); setNote(o.staff_note || ''); setTreatment(o.default_treatment || 'standard'); }} aria-expanded={open === o.id}>
                  <div>
                    <strong>{o.ref} · {o.company || o.email}</strong>
                    <span>{[t('portal.staff.orders.products', { count: o.items.length }), units(o.items.reduce((s, i) => s + i.qty, 0)), o.contact].filter(Boolean).join(' · ')}</span>
                  </div>
                  <span className="pt-app-row__meta"><span>{money(o.total_pence)}</span><span>{fmtDate(o.created_at)}</span></span>
                  <OrderStatus status={o.status} />
                </button>
                {open === o.id && (
                  <div className="pt-app-row__body">
                    <dl className="pt-summary pt-summary--3">
                      <div><dt>{t('portal.staff.orders.customer')}</dt><dd>{o.company || t('portal.staff.orders.noCompany')}<br />{o.contact}</dd></div>
                      <div><dt>{t('portal.staff.orders.email')}</dt><dd><a href={mailHref(o.email, `subject=${encodeURIComponent(t('portal.staff.orders.mailSubject', { ref: o.ref }))}`)}>{o.email}</a></dd></div>
                      <div><dt>{t('portal.staff.orders.phone')}</dt><dd>{o.phone ? <a href={`tel:${o.phone}`}>{o.phone}</a> : t('portal.staff.orders.notGiven')}</dd></div>
                      <div><dt>{t('portal.staff.orders.total')}</dt><dd>{money(o.total_pence)}</dd></div>
                      <div><dt>{t('portal.staff.orders.cost')}</dt><dd>{c == null ? t('portal.staff.orders.costMissing') : money(c)}</dd></div>
                      <div><dt>{t('portal.staff.orders.margin')}</dt><dd className={c != null && o.total_pence - c < 0 ? 'pt-neg' : ''}>{c == null ? t('portal.staff.orders.unknown') : `${money(o.total_pence - c)} · ${o.total_pence ? Math.round(((o.total_pence - c) / o.total_pence) * 100) : 0}%`}</dd></div>
                      {o.note && <div className="is-full"><dt>{t('portal.staff.orders.customerNote')}</dt><dd className="pt-msg__body">{o.note}</dd></div>}
                      <div className="is-full"><dt>{t('portal.staff.orders.history')}</dt><dd>{t('portal.staff.orders.placed', { date: fmtDate(o.created_at) })}{o.updated_by ? t('portal.staff.orders.lastUpdated', { date: fmtDate(o.updated_at), by: o.updated_by }) : ''}</dd></div>
                    </dl>
                    <OrderLines order={o} staff />
                    <Delivery key={`${o.id}-${o.updated_at}`} order={o} busy={busy} setBusy={setBusy} setError={setError}
                      onDone={(msg) => { setFlash(msg); load(); onCount?.(); }} />
                    <div className="pt-docs">
                      <a className="btn btn--small btn--ghost" href={docUrl.proforma(o.ref)} target="_blank" rel="noreferrer"><Icon name="invoices" /> {t('portal.staff.orders.proforma')}</a>
                      {o.invoice ? (
                        <a className="btn btn--small btn--ghost" href={docUrl.invoice(o.invoice.number)} target="_blank" rel="noreferrer">
                          <Icon name="check" /> {t('portal.staff.orders.invoice', { number: o.invoice.number, status: o.invoice.status === 'paid' ? t('portal.staff.orders.paid') : t('portal.staff.orders.unpaid') })}
                        </a>
                      ) : ['confirmed', 'shipped', 'delivered'].includes(o.status) ? (
                        <span className="pt-inline">
                          <select value={treatment} onChange={(e) => setTreatment(e.target.value)} aria-label={t('portal.staff.orders.treatmentLabel')}>
                            <option value="standard">{t('portal.staff.orders.treatment.standard')}</option>
                            <option value="zero">{t('portal.staff.orders.treatment.zero')}</option>
                            <option value="reverse">{t('portal.staff.orders.treatment.reverse')}</option>
                            {treatment === 'none' && <option value="none">{t('portal.staff.orders.treatment.none')}</option>}
                          </select>
                          <input type="date" value={supply} onChange={(e) => setSupply(e.target.value)} aria-label={t('portal.staff.orders.supplyDate')} title={t('portal.staff.orders.supplyDateTitle')} />
                          <button className="btn btn--small" disabled={busy} onClick={() => invoice(o)}><Icon name="invoices" /> {t('portal.staff.orders.issueInvoice')}</button>
                        </span>
                      ) : <small className="pt-hint">{t('portal.staff.orders.confirmFirst')}</small>}
                    </div>
                    <label className="pt-field">
                      <span>{t('portal.staff.orders.internalNote')} <small>{t('portal.staff.orders.internalNoteHint')}</small></span>
                      <input value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder={t('portal.staff.orders.notePlaceholder')} />
                    </label>
                    <div className="pt-actions">
                      {NEXT[o.status].filter(([s]) => !(s === 'shipped' && o.delivery_method === 'email')).map(([s, label, icon]) => (
                        <button key={s} className="btn btn--small" disabled={busy} onClick={() => move(o, s)}><Icon name={icon} /> {t(`portal.staff.orders.next.${label}`)}</button>
                      ))}
                      {note !== (o.staff_note || '') && <button className="btn btn--small btn--ghost" disabled={busy} onClick={() => saveNote(o)}>{t('portal.staff.orders.saveNote')}</button>}
                      {!['delivered', 'cancelled'].includes(o.status) && (
                        <button className="btn btn--small btn--ghost pt-danger" disabled={busy} onClick={() => move(o, 'cancelled')}><Icon name="x" /> {t('portal.staff.orders.cancelOrder')}</button>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
    </>
  );
}
