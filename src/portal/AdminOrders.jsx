// Staff: customer pre-orders, from pending through to delivered.
import { useEffect, useState } from 'react';
import { api, docUrl } from './api.js';
import { Empty, Icon, fmtDate, money } from './ui.jsx';
import { OrderLines, OrderStatus } from './Shop.jsx';

const FILTERS = [['pending', 'Pending'], ['confirmed', 'Confirmed'], ['shipped', 'Shipped'], ['delivered', 'Delivered'], ['cancelled', 'Cancelled'], ['all', 'All']];
const NEXT = {
  pending: [['confirmed', 'Confirm order', 'check']],
  confirmed: [['shipped', 'Mark as shipped', 'truck']],
  shipped: [['delivered', 'Mark as delivered', 'check']],
  delivered: [],
  cancelled: [['pending', 'Reopen as pending', 'orders']],
};

const cost = (o) => (o.items.some((i) => i.cost_pence == null) ? null : o.items.reduce((s, i) => s + i.cost_pence * i.qty, 0));

export default function AdminOrders({ onCount }) {
  const [filter, setFilter] = useState('pending');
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
      setFlash(`${o.ref} is now ${status}. ${status === 'pending' ? '' : 'The customer was emailed.'}`);
      setOpen(null); load(); onCount?.();
    } catch (e) { setError(e.message); }
    setBusy(false);
  }

  async function invoice(o) {
    setBusy(true); setError('');
    try {
      const inv = await api.issueInvoice(o.id, treatment, supply);
      setFlash(`Invoice ${inv.number} issued and emailed to the customer`);
      load();
    } catch (e) { setError(e.message); }
    setBusy(false);
  }

  async function saveNote(o) {
    setBusy(true); setError('');
    try { await api.updateOrder(o.id, o.status, note); setFlash(`Note saved on ${o.ref}`); load(); }
    catch (e) { setError(e.message); }
    setBusy(false);
  }

  return (
    <section className="pt-panel">
      <header className="pt-phead">
        <h3>Orders and shipments</h3>
        <div className="pt-tabs" role="tablist">
          {FILTERS.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={filter === k} className={filter === k ? 'is-on' : ''} onClick={() => setFilter(k)}>{label}</button>
          ))}
        </div>
      </header>
      {flash && <p className="pt-flash" role="status"><Icon name="check" /> {flash}</p>}
      {error && <p className="pt-error">{error}</p>}
      {!rows ? <Empty icon="shipments" title="Loading…" text="" /> : !rows.length ? (
        <Empty icon="shipments" title={filter === 'pending' ? 'No pending orders' : 'Nothing here'}
          text={filter === 'pending' ? 'Pre-orders from approved customers land here, and we email b2b@ when one arrives.' : 'No orders with this status yet.'} />
      ) : (
        <div className="pt-apps">
          {rows.map((o) => {
            const c = cost(o);
            return (
              <article key={o.id} className={`pt-app-row ${open === o.id ? 'is-open' : ''}`}>
                <button className="pt-app-row__head" onClick={() => { setOpen(open === o.id ? null : o.id); setNote(o.staff_note || ''); setTreatment(o.default_treatment || 'standard'); }} aria-expanded={open === o.id}>
                  <div>
                    <strong>{o.ref} · {o.company || o.email}</strong>
                    <span>{[`${o.items.length} product${o.items.length === 1 ? '' : 's'}`, `${o.items.reduce((s, i) => s + i.qty, 0).toLocaleString('it-IT', { useGrouping: 'always' })} units`, o.contact].filter(Boolean).join(' · ')}</span>
                  </div>
                  <span className="pt-app-row__meta"><span>{money(o.total_pence)}</span><span>{fmtDate(o.created_at)}</span></span>
                  <OrderStatus status={o.status} />
                </button>
                {open === o.id && (
                  <div className="pt-app-row__body">
                    <dl className="pt-summary pt-summary--3">
                      <div><dt>Customer</dt><dd>{o.company || 'No company'}<br />{o.contact}</dd></div>
                      <div><dt>Email</dt><dd><a href={`mailto:${o.email}?subject=${encodeURIComponent(`Your Yotta order ${o.ref}`)}`}>{o.email}</a></dd></div>
                      <div><dt>Phone</dt><dd>{o.phone ? <a href={`tel:${o.phone}`}>{o.phone}</a> : 'Not given'}</dd></div>
                      <div><dt>Order total (SRP)</dt><dd>{money(o.total_pence)}</dd></div>
                      <div><dt>Cost at WSP</dt><dd>{c == null ? 'WSP missing on some lines' : money(c)}</dd></div>
                      <div><dt>Margin</dt><dd className={c != null && o.total_pence - c < 0 ? 'pt-neg' : ''}>{c == null ? 'Unknown' : `${money(o.total_pence - c)} · ${o.total_pence ? Math.round(((o.total_pence - c) / o.total_pence) * 100) : 0}%`}</dd></div>
                      {o.note && <div className="is-full"><dt>Customer note</dt><dd className="pt-msg__body">{o.note}</dd></div>}
                      <div className="is-full"><dt>History</dt><dd>Placed {fmtDate(o.created_at)}{o.updated_by ? ` · last updated ${fmtDate(o.updated_at)} by ${o.updated_by}` : ''}</dd></div>
                    </dl>
                    <OrderLines order={o} staff />
                    <div className="pt-docs">
                      <a className="btn btn--small btn--ghost" href={docUrl.proforma(o.id)} target="_blank" rel="noreferrer"><Icon name="invoices" /> Pro forma</a>
                      {o.invoice ? (
                        <a className="btn btn--small btn--ghost" href={docUrl.invoice(o.invoice.number)} target="_blank" rel="noreferrer">
                          <Icon name="check" /> Invoice {o.invoice.number} ({o.invoice.status === 'paid' ? 'paid' : 'unpaid'})
                        </a>
                      ) : ['confirmed', 'shipped', 'delivered'].includes(o.status) ? (
                        <span className="pt-inline">
                          <select value={treatment} onChange={(e) => setTreatment(e.target.value)} aria-label="IVA treatment">
                            <option value="standard">Italian customer: IVA 22%</option>
                            <option value="zero">EU (art. 41) or export (art. 8): no IVA</option>
                            <option value="reverse">Italian reseller, phones/consoles/PCs: reverse charge (art. 17 c.6)</option>
                            {treatment === 'none' && <option value="none">No Partita IVA set: no IVA</option>}
                          </select>
                          <input type="date" value={supply} onChange={(e) => setSupply(e.target.value)} aria-label="Date of supply" title="Date of supply. Leave empty for today" />
                          <button className="btn btn--small" disabled={busy} onClick={() => invoice(o)}><Icon name="invoices" /> Issue invoice</button>
                        </span>
                      ) : <small className="pt-hint">Confirm the order to issue an invoice.</small>}
                    </div>
                    <label className="pt-field">
                      <span>Internal note <small>(staff only, customers don't see it)</small></span>
                      <input value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="Supplier, tracking number, invoice number…" />
                    </label>
                    <div className="pt-actions">
                      {NEXT[o.status].map(([s, label, icon]) => (
                        <button key={s} className="btn btn--small" disabled={busy} onClick={() => move(o, s)}><Icon name={icon} /> {label}</button>
                      ))}
                      {note !== (o.staff_note || '') && <button className="btn btn--small btn--ghost" disabled={busy} onClick={() => saveNote(o)}>Save note</button>}
                      {!['delivered', 'cancelled'].includes(o.status) && (
                        <button className="btn btn--small btn--ghost pt-danger" disabled={busy} onClick={() => move(o, 'cancelled')}><Icon name="x" /> Cancel order</button>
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
  );
}
