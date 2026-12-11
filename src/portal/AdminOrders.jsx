// Staff: customer pre-orders, from pending through to delivered.
import { useEffect, useState } from 'react';
import { StaffOrderForm } from './StaffForms.jsx';
import { api, docUrl, uploadOrderFile } from './api.js';
import { Empty, Icon, ListToolbar, mailHref, matches, fmtDate, fmtSize, money, unitsLabel } from './ui.jsx';
import { OrderLines, OrderStatus } from './Shop.jsx';

const FILTERS = [['pending', 'Pending'], ['confirmed', 'Confirmed'], ['shipped', 'Shipped'], ['delivered', 'Delivered'], ['cancelled', 'Cancelled'], ['all', 'All']];
const NEXT = {
  pending: [['confirmed', 'Confirm order', 'check']],
  confirmed: [['shipped', 'Mark as shipped', 'truck']],
  shipped: [['delivered', 'Mark as delivered', 'check']],
  delivered: [],
  cancelled: [['pending', 'Reopen as pending', 'orders']],
};

// How a confirmed order reaches the customer: the business address on file, another address,
// or email, where we upload the files and the customer downloads them from the portal.
function Delivery({ order: o, busy, setBusy, setError, onDone }) {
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
    : api.setDelivery(o.id, 'address', choice === 'business' ? o.business_address : other)), `Delivery saved on ${o.ref}`);

  async function upload(e) {
    const files = [...e.target.files]; e.target.value = '';
    setError('');
    let added = 0;
    for (const f of files) {
      setUploading(f.name);
      try { await uploadOrderFile(o.id, f); added += 1; } catch (err) { setError(err.message); break; }
    }
    setUploading('');
    if (added) onDone(`${added === 1 ? 'File' : `${added} files`} added to ${o.ref}`);
  }

  if (o.status === 'pending') return null; // chosen once the order is confirmed
  if (locked) {
    return o.delivery_method ? (
      <div className="pt-delivery">
        <span className="pt-delivery__label">Delivery</span>
        <p>{o.delivery_method === 'email' ? `Digital, by email to ${o.delivery_to}` : o.delivery_to}</p>
        {o.files.length > 0 && <FileList order={o} />}
      </div>
    ) : null;
  }
  return (
    <div className="pt-delivery">
      <label className="pt-field">
        <span>Deliver to</span>
        <select value={choice} onChange={(e) => setChoice(e.target.value)}>
          <option value="" disabled>Choose a delivery address…</option>
          {o.business_address && <option value="business">Business address: {o.business_address}</option>}
          <option value="other">Another postal address</option>
          <option value="email">Email: {o.email} (digital delivery)</option>
        </select>
      </label>
      {choice === 'other' && (
        <label className="pt-field">
          <span>Postal address</span>
          <textarea rows={3} maxLength={400} value={other} onChange={(e) => setOther(e.target.value)} placeholder={'Azienda, via e numero civico\nCAP Città (Prov.)\nPaese, se non è l\'Italia'} />
        </label>
      )}
      {changed && choice && (
        <div className="pt-actions">
          <button className="btn btn--small" disabled={busy || (choice === 'other' && other.trim().length < 5)} onClick={save}><Icon name="check" /> Save delivery</button>
        </div>
      )}
      {saved === 'email' && !changed && (
        <>
          <p className="pt-hint">Upload the codes or files for this order. The customer gets an email and downloads them from Orders in the portal.
            {' '}Once they've downloaded every file, the order is marked as delivered.</p>
          {o.files.length > 0 && <FileList order={o} onRemove={(f) => run(() => api.removeOrderFile(o.id, f.id), `${f.filename} removed`)} busy={busy} />}
          <div className="pt-actions">
            <label className={`btn btn--small btn--ghost ${uploading || busy ? 'is-disabled' : ''}`}>
              <Icon name="upload" /> {uploading ? `Uploading ${uploading}…` : 'Add files'}
              <input type="file" multiple hidden disabled={!!uploading || busy} onChange={upload}
                accept=".pdf,.csv,.txt,.zip,.xlsx,.xls,.docx,.png,.jpg,.jpeg" />
            </label>
            {o.files.length > 0 && (
              <button className="btn btn--small" disabled={busy || !!uploading}
                onClick={() => run(() => api.sendOrderFiles(o.id), `Files sent. ${o.ref} is now shipped and the customer was emailed.`)}>
                <Icon name="check" /> {o.files_sent_at ? 'Send again' : `Send ${o.files.length === 1 ? 'file' : `${o.files.length} files`} to customer`}
              </button>
            )}
          </div>
          <small className="pt-hint">PDF, CSV, TXT, Excel, Word, ZIP, PNG or JPG, up to 10 MB each.</small>
        </>
      )}
    </div>
  );
}

function FileList({ order: o, onRemove, busy }) {
  return (
    <ul className="pt-files">
      {o.files.map((f) => (
        <li key={f.id}>
          <a href={docUrl.orderFile(f.id)}><Icon name="download" /> {f.filename}</a>
          <small>{fmtSize(f.size)} · {f.first_downloaded_at ? `downloaded ${fmtDate(f.first_downloaded_at)}` : o.files_sent_at ? 'not downloaded yet' : 'not sent yet'}</small>
          {onRemove && !f.first_downloaded_at && (
            <button type="button" className="pt-iconbtn" disabled={busy} aria-label={`Remove ${f.filename}`} title="Remove" onClick={() => onRemove(f)}><Icon name="x" /></button>
          )}
        </li>
      ))}
    </ul>
  );
}

const cost = (o) => (o.items.some((i) => i.cost_pence == null) ? null : o.items.reduce((s, i) => s + i.cost_pence * i.qty, 0));

export default function AdminOrders({ onCount }) {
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

  const shown = (rows || []).filter((o) => matches(o, q));

  const placed = (msg) => { setNewOrder(false); setFlash(msg); onCount?.(); if (filter === 'pending') { setRows(null); load(); } else setFilter('pending'); };

  return (
    <>
    {newOrder && (
      <section className="pt-panel pt-panel--edit">
        <header><h3>New pre-order</h3></header>
        <StaffOrderForm onDone={placed} onCancel={() => setNewOrder(false)} />
      </section>
    )}
    <section className="pt-panel">
      <ListToolbar q={q} onQ={setQ} placeholder="Search order, customer, product" filters={FILTERS} filter={filter} onFilter={setFilter}>
        <button className="btn btn--small" onClick={() => { setNewOrder(true); setFlash(''); }} aria-label="New pre-order" title="New pre-order"><Icon name="plus" /><span className="pt-btnlabel">New pre-order</span></button>
      </ListToolbar>
      {flash && <p className="pt-flash" role="status"><Icon name="check" /> {flash}</p>}
      {error && <p className="pt-error">{error}</p>}
      {!rows ? <Empty icon="shipments" title="Loading…" text="" /> : !rows.length ? (
        <Empty icon="shipments" title={filter === 'pending' ? 'No pending orders' : 'Nothing here'}
          text={filter === 'pending' ? 'Pre-orders from approved customers land here, and we email b2b@ when one arrives.' : 'No orders with this status yet.'} />
      ) : !shown.length ? (
        <Empty icon="shipments" title="Nothing matches" text="Try another search or status." />
      ) : (
        <div className="pt-apps">
          {shown.map((o) => {
            const c = cost(o);
            return (
              <article key={o.id} className={`pt-app-row ${open === o.id ? 'is-open' : ''}`}>
                <button className="pt-app-row__head" onClick={() => { setOpen(open === o.id ? null : o.id); setNote(o.staff_note || ''); setTreatment(o.default_treatment || 'standard'); }} aria-expanded={open === o.id}>
                  <div>
                    <strong>{o.ref} · {o.company || o.email}</strong>
                    <span>{[`${o.items.length} product${o.items.length === 1 ? '' : 's'}`, unitsLabel(o.items.reduce((s, i) => s + i.qty, 0)), o.contact].filter(Boolean).join(' · ')}</span>
                  </div>
                  <span className="pt-app-row__meta"><span>{money(o.total_pence)}</span><span>{fmtDate(o.created_at)}</span></span>
                  <OrderStatus status={o.status} />
                </button>
                {open === o.id && (
                  <div className="pt-app-row__body">
                    <dl className="pt-summary pt-summary--3">
                      <div><dt>Customer</dt><dd>{o.company || 'No company'}<br />{o.contact}</dd></div>
                      <div><dt>Email</dt><dd><a href={mailHref(o.email, `subject=${encodeURIComponent(`Your Yotta order ${o.ref}`)}`)}>{o.email}</a></dd></div>
                      <div><dt>Phone</dt><dd>{o.phone ? <a href={`tel:${o.phone}`}>{o.phone}</a> : 'Not given'}</dd></div>
                      <div><dt>Order total (SRP)</dt><dd>{money(o.total_pence)}</dd></div>
                      <div><dt>Cost at WSP</dt><dd>{c == null ? 'WSP missing on some lines' : money(c)}</dd></div>
                      <div><dt>Margin</dt><dd className={c != null && o.total_pence - c < 0 ? 'pt-neg' : ''}>{c == null ? 'Unknown' : `${money(o.total_pence - c)} · ${o.total_pence ? Math.round(((o.total_pence - c) / o.total_pence) * 100) : 0}%`}</dd></div>
                      {o.note && <div className="is-full"><dt>Customer note</dt><dd className="pt-msg__body">{o.note}</dd></div>}
                      <div className="is-full"><dt>History</dt><dd>Placed {fmtDate(o.created_at)}{o.updated_by ? ` · last updated ${fmtDate(o.updated_at)} by ${o.updated_by}` : ''}</dd></div>
                    </dl>
                    <OrderLines order={o} staff />
                    <Delivery key={`${o.id}-${o.updated_at}`} order={o} busy={busy} setBusy={setBusy} setError={setError}
                      onDone={(msg) => { setFlash(msg); load(); onCount?.(); }} />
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
                      {NEXT[o.status].filter(([s]) => !(s === 'shipped' && o.delivery_method === 'email')).map(([s, label, icon]) => (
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
    </>
  );
}
