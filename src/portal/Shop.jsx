// Customer side: catalogue at SRP, cart, pre-orders and order history.
import { useEffect, useMemo, useState } from 'react';
import { api, docUrl } from './api.js';
import { Empty, Icon, Stat, fmtDate, money } from './ui.jsx';

export const ORDER_STATUS = {
  pending: ['Pending', 'pending'],
  confirmed: ['Confirmed', 'approved'],
  shipped: ['Shipped', 'admin'],
  delivered: ['Delivered', 'approved'],
  cancelled: ['Cancelled', 'rejected'],
};

export function OrderStatus({ status }) {
  const [label, tone] = ORDER_STATUS[status] || [status, 'new'];
  return <i className={`pt-role pt-role--${tone}`}>{label}</i>;
}

const MAX_QTY = 100000;
const clampQty = (n) => Math.max(1, Math.min(MAX_QTY, Math.floor(Number(n) || 1)));

// Cart lives in this browser only, per account. Prices are always re-read from the server.
function useCart(owner) {
  const key = `y4-cart:${owner}`;
  const [cart, setCart] = useState(() => {
    try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; }
  });
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(cart)); } catch { /* private mode */ } }, [key, cart]);
  return [cart, setCart];
}

export function Catalogue({ owner, onOrdered }) {
  const [items, setItems] = useState(null);
  const [q, setQ] = useState('');
  const [plat, setPlat] = useState('');
  const [qty, setQty] = useState({});
  const [cart, setCart] = useCart(owner);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');

  useEffect(() => { api.catalog().then(setItems).catch(() => setItems([])); }, []);
  useEffect(() => { if (!flash) return undefined; const t = setTimeout(() => setFlash(''), 3000); return () => clearTimeout(t); }, [flash]);

  const byId = useMemo(() => Object.fromEntries((items || []).map((p) => [p.id, p])), [items]);
  // Drop cart lines for products that were removed or hidden.
  useEffect(() => {
    if (!items) return;
    setCart((c) => Object.fromEntries(Object.entries(c).filter(([id]) => byId[id])));
  }, [items, byId, setCart]);

  const plats = [...new Set((items || []).map((p) => p.platform).filter(Boolean))].sort();
  const shown = (items || [])
    .filter((p) => !plat || p.platform === plat)
    .filter((p) => `${p.name} ${p.sku} ${p.platform} ${p.region}`.toLowerCase().includes(q.trim().toLowerCase()));
  const lines = Object.entries(cart).filter(([id]) => byId[id]).map(([id, n]) => ({ p: byId[id], n }));
  const total = lines.reduce((s, l) => s + l.p.price_pence * l.n, 0);
  const units = lines.reduce((s, l) => s + l.n, 0);

  const add = (p) => {
    const n = clampQty(qty[p.id] ?? 1);
    setCart((c) => ({ ...c, [p.id]: clampQty((c[p.id] || 0) + n) }));
    setQty((x) => ({ ...x, [p.id]: '1' }));
    setFlash(`Added ${n} × ${p.name}`);
  };
  const setLine = (id, n) => setCart((c) => {
    const next = { ...c };
    if (n <= 0) delete next[id]; else next[id] = clampQty(n);
    return next;
  });

  async function placeOrder() {
    setBusy(true); setError('');
    try {
      const order = await api.placeOrder(lines.map((l) => ({ product_id: l.p.id, qty: l.n })), note);
      setCart({}); setNote('');
      onOrdered?.(order);
    } catch (e) { setError(e.message); }
    setBusy(false);
  }

  return (
    <div className="pt-grid pt-grid--shop">
      <section className="pt-panel">
        <header className="pt-phead">
          <h3>Product and price list</h3>
          {items?.length > 0 && <input className="pt-search" placeholder="Search products" value={q} onChange={(e) => setQ(e.target.value)} />}
        </header>
        {plats.length > 1 && (
          <div className="pt-tabs pt-tabs--cats" role="tablist">
            {[['', 'All'], ...plats.map((c) => [c, c])].map(([k, label]) => (
              <button key={k || 'all'} role="tab" aria-selected={plat === k} className={plat === k ? 'is-on' : ''} onClick={() => setPlat(k)}>{label}</button>
            ))}
          </div>
        )}
        {flash && <p className="pt-flash" role="status"><Icon name="check" /> {flash}</p>}
        {!items ? <Empty icon="products" title="Loading…" text="" /> : !items.length ? (
          <Empty icon="products" title="Your price list is being prepared"
            text="Trade prices will appear here. In the meantime, email b2b@yott4.com for a quote." />
        ) : !shown.length ? (
          <Empty icon="products" title="Nothing matches" text="Try another search or platform." />
        ) : (
          <div className="pt-table" role="table">
            <div className="pt-tr pt-tr--shop pt-th" role="row"><span>Product</span><span>Delivery</span><span>Price</span><span>Quantity</span></div>
            {shown.map((p) => (
              <div className="pt-tr pt-tr--shop" role="row" key={p.id}>
                <span className="pt-td-main pt-wrap" title={p.name}>{p.name}<small>{[p.platform, p.region, p.sku].filter(Boolean).join(' · ')}</small></span>
                <span className="pt-wrap">{p.lead_time || 'Ask us'}<small>{p.stock > 0 ? `${p.stock.toLocaleString('en-GB')} available` : 'Pre-order'}</small></span>
                <span className="pt-td-main">{money(p.price_pence)}</span>
                <span className="pt-addcell">
                  <input className="pt-qty" inputMode="numeric" aria-label={`Quantity of ${p.name}`} value={qty[p.id] ?? '1'}
                    onChange={(e) => setQty((x) => ({ ...x, [p.id]: e.target.value.replace(/\D/g, '').slice(0, 6) }))}
                    onKeyDown={(e) => { if (e.key === 'Enter') add(p); }} />
                  <button className="pt-addbtn" onClick={() => add(p)} aria-label={`Add ${p.name} to cart`}><Icon name="plus" /> Add</button>
                  {cart[p.id] ? <small className="pt-incart">{cart[p.id]} in cart</small> : null}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <aside className="pt-panel pt-cart" aria-label="Cart">
        <header><h3>Your cart</h3><span className="pt-chip">{units} unit{units === 1 ? '' : 's'}</span></header>
        {!lines.length ? (
          <Empty icon="cart" title="Your cart is empty" text="Add products from the price list, then send them to us as a pre-order." />
        ) : (
          <>
            <ul className="pt-cartlist">
              {lines.map(({ p, n }) => (
                <li key={p.id}>
                  <div className="pt-cartname"><strong title={p.name}>{p.name}</strong><small>{[p.platform, p.region].filter(Boolean).join(' · ')}{p.platform || p.region ? ' · ' : ''}{money(p.price_pence)} each</small></div>
                  <div className="pt-stepper">
                    <button onClick={() => setLine(p.id, n - 1)} aria-label={`One less ${p.name}`}><Icon name="minus" /></button>
                    <input inputMode="numeric" value={n} aria-label={`Quantity of ${p.name} in cart`}
                      onChange={(e) => setLine(p.id, Number(e.target.value.replace(/\D/g, '').slice(0, 6)) || 1)} />
                    <button onClick={() => setLine(p.id, n + 1)} aria-label={`One more ${p.name}`}><Icon name="plus" /></button>
                  </div>
                  <span className="pt-cartline">{money(p.price_pence * n)}</span>
                  <button className="pt-iconbtn" onClick={() => setLine(p.id, 0)} aria-label={`Remove ${p.name}`} title="Remove"><Icon name="x" /></button>
                </li>
              ))}
            </ul>
            <div className="pt-carttotal"><span>Total</span><strong>{money(total)}</strong></div>
            <p className="pt-cartfine">Excluding VAT and delivery unless agreed. We confirm stock, delivery dates and the invoice before anything is charged.</p>
            <label className="pt-field">
              <span>Note for our team <small>(optional)</small></span>
              <textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Delivery address, deadlines, anything we should know" />
            </label>
            {error && <p className="pt-error">{error}</p>}
            <button className="btn pt-cartbtn" disabled={busy} onClick={placeOrder}>{busy ? 'Sending…' : 'Place pre-order'} <span className="btn__arrow">→</span></button>
          </>
        )}
      </aside>
    </div>
  );
}

function OrderLines({ order, staff = false }) {
  return (
    <div className="pt-table pt-table--lines" role="table">
      <div className={`pt-tr pt-tr--lines ${staff ? 'is-staff' : ''} pt-th`} role="row">
        <span>Product</span><span>Qty</span>{staff && <span>WSP</span>}<span>Price</span><span>Line total</span>
      </div>
      {order.items.map((i) => (
        <div className={`pt-tr pt-tr--lines ${staff ? 'is-staff' : ''}`} role="row" key={`${i.sku}-${i.product_id}`}>
          <span className="pt-td-main" title={i.name}>{i.name}<small>{[i.sku, i.platform, i.region, i.lead_time].filter(Boolean).join(' · ')}</small></span>
          <span>{i.qty.toLocaleString('en-GB')}</span>
          {staff && <span className="pt-staffcell">{i.cost_pence == null ? 'Not set' : money(i.cost_pence)}</span>}
          <span>{money(i.unit_pence)}</span>
          <span className="pt-td-main">{money(i.unit_pence * i.qty)}</span>
        </div>
      ))}
    </div>
  );
}
export { OrderLines };

export function MyOrders({ justPlaced }) {
  const [orders, setOrders] = useState(null);
  const [open, setOpen] = useState(justPlaced?.id ?? null);
  useEffect(() => { api.myOrders().then(setOrders).catch(() => setOrders([])); }, []);
  return (
    <section className="pt-panel">
      <header><h3>Your orders</h3>{orders && <span className="pt-chip">{orders.length} order{orders.length === 1 ? '' : 's'}</span>}</header>
      {justPlaced && <p className="pt-flash" role="status"><Icon name="check" /> Thanks! Pre-order {justPlaced.ref} is with our team. We've emailed you a copy.</p>}
      {!orders ? <Empty icon="orders" title="Loading…" text="" /> : !orders.length ? (
        <Empty icon="orders" title="No orders yet" text="Add products to your cart from the Products page and place a pre-order." />
      ) : (
        <div className="pt-apps">
          {orders.map((o) => (
            <article key={o.id} className={`pt-app-row ${open === o.id ? 'is-open' : ''}`}>
              <button className="pt-app-row__head" onClick={() => setOpen(open === o.id ? null : o.id)} aria-expanded={open === o.id}>
                <div><strong>{o.ref}</strong><span>{o.items.length} product{o.items.length === 1 ? '' : 's'} · {o.items.reduce((s, i) => s + i.qty, 0).toLocaleString('en-GB')} units</span></div>
                <span className="pt-app-row__meta">{money(o.total_pence)}<br />{fmtDate(o.created_at)}</span>
                <OrderStatus status={o.status} />
              </button>
              {open === o.id && (
                <div className="pt-app-row__body">
                  <OrderLines order={o} />
                  {o.note && <p className="pt-note"><b>Your note:</b> {o.note}</p>}
                  <div className="pt-docs">
                    {o.status !== 'cancelled' && <a className="btn btn--small btn--ghost" href={docUrl.proforma(o.id)} target="_blank" rel="noreferrer"><Icon name="invoices" /> Pro forma with bank details</a>}
                    {o.invoice && <a className="btn btn--small" href={docUrl.invoice(o.invoice.number)} target="_blank" rel="noreferrer"><Icon name="invoices" /> Invoice {o.invoice.number}</a>}
                  </div>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

export function CustomerOverview({ go }) {
  const [orders, setOrders] = useState(null);
  useEffect(() => { api.myOrders().then(setOrders).catch(() => setOrders([])); }, []);
  const open = (orders || []).filter((o) => ['pending', 'confirmed', 'shipped'].includes(o.status));
  const recent = (orders || []).slice(0, 5);
  return (
    <>
      <div className="pt-stats">
        <Stat label="Open orders" value={orders ? open.length : null} note="Pending, confirmed or shipped" />
        <Stat label="On the way" value={orders ? open.filter((o) => o.status === 'shipped').length : null} note="Shipped, not yet delivered" />
        <Stat label="All orders" value={orders ? orders.length : null} note={orders?.length ? `Last on ${fmtDate(orders[0].created_at)}` : 'None yet'} />
      </div>
      <div className="pt-grid">
        <section className="pt-panel pt-panel--wide">
          <header><h3>Recent orders</h3>{orders?.length > 0 && <button className="pt-linkbtn" onClick={() => go('orders')}>See all</button>}</header>
          {!recent.length ? (
            <Empty icon="orders" title={orders ? 'No orders yet' : 'Loading…'} text="Browse the price list, add products to your cart and place a pre-order."
              action={<button className="btn btn--small" onClick={() => go('products')}>Browse products <span className="btn__arrow">→</span></button>} />
          ) : (
            <div className="pt-table" role="table">
              {recent.map((o) => (
                <div className="pt-tr pt-tr--recent" role="row" key={o.id}>
                  <span className="pt-td-main">{o.ref}<small>{o.items.length} product{o.items.length === 1 ? '' : 's'}</small></span>
                  <span>{fmtDate(o.created_at)}</span>
                  <span className="pt-td-main">{money(o.total_pence)}</span>
                  <span><OrderStatus status={o.status} /></span>
                </div>
              ))}
            </div>
          )}
        </section>
        <section className="pt-panel">
          <header><h3>Need a hand?</h3></header>
          <div className="pt-help">
            <a href="mailto:b2b@yott4.com"><span>Email</span>b2b@yott4.com</a>
          </div>
        </section>
      </div>
    </>
  );
}

export function MyInvoices() {
  const [rows, setRows] = useState(null);
  useEffect(() => { api.myInvoices().then(setRows).catch(() => setRows([])); }, []);
  const today = new Date().toISOString().slice(0, 10);
  const nice = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const due = (rows || []).filter((i) => i.kind === 'invoice' && i.status === 'issued');
  return (
    <>
      <div className="pt-stats">
        <Stat label="To pay" value={rows ? money(due.reduce((t, i) => t + i.gross_pence, 0)) : null} note={rows ? `${due.length} open invoice${due.length === 1 ? '' : 's'}` : ''} />
        <Stat label="Overdue" value={rows ? due.filter((i) => i.due_date < today).length : null} note="Past the due date" />
      </div>
      <section className="pt-panel">
        <header><h3>Invoices and credit notes</h3></header>
        {!rows ? <Empty icon="invoices" title="Loading…" text="" /> : !rows.length ? (
          <Empty icon="invoices" title="No invoices yet" text="We issue a VAT invoice once your order is confirmed. You'll get an email when it's ready." />
        ) : (
          <div className="pt-table" role="table">
            <div className="pt-tr pt-tr--inv pt-th" role="row"><span>Document</span><span>Date</span><span>Due</span><span>Amount</span><span>Status</span></div>
            {rows.map((i) => (
              <div className="pt-tr pt-tr--inv" role="row" key={i.id}>
                <a className="pt-td-main pt-linkcell" href={docUrl.invoice(i.number)} target="_blank" rel="noreferrer">{i.number}<small>{i.kind === 'credit' ? `Credit for ${i.credits_number}` : i.order_ref}</small></a>
                <span>{nice(i.issue_date)}</span>
                <span>{i.kind === 'invoice' ? nice(i.due_date) : ''}</span>
                <span className="pt-td-main">{money(i.gross_pence)}</span>
                <span><i className={`pt-role pt-role--${i.kind === 'credit' ? 'new' : i.status === 'paid' ? 'approved' : i.status === 'credited' ? 'new' : i.due_date < today ? 'rejected' : 'pending'}`}>
                  {i.kind === 'credit' ? 'Credit' : i.status === 'paid' ? 'Paid' : i.status === 'credited' ? 'Cancelled' : i.due_date < today ? 'Overdue' : 'To pay'}
                </i></span>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
