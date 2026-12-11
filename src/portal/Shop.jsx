// Customer side: catalogue at SRP, cart, pre-orders and order history.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, docUrl } from './api.js';
import { Empty, Icon, ListToolbar, Stat, fmtDate, fmtSize, matches, money, unitsLabel } from './ui.jsx';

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

const MAX_QTY = 5000; // same cap per product as the server (MAX_LINE_QTY)
const clampQty = (n) => Math.max(1, Math.min(MAX_QTY, Math.floor(Number(n) || 1)));

// Cart lives in this browser only, per account. Prices are always re-read from the server.
// The cart state sits in the dashboard so the sidebar, the catalogue and the cart panel share it.
// Keys are 'p<id>', not bare ids: JS orders integer-like keys numerically, and the cart should list
// products in the order they were added. Carts saved with bare ids are read and converted.
const keyOf = (id) => `p${id}`;
const idOf = (k) => Number(k.slice(1));
const readCart = (key) => {
  if (!key) return {};
  let raw;
  try { raw = JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; }
  if (typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [k, n] of Object.entries(raw)) {
    const id = /^p?(\d+)$/.exec(k)?.[1];
    if (id && Number.isInteger(n) && n > 0) out[keyOf(id)] = n;
  }
  return out;
};
export function useCart(owner) {
  const key = owner ? `y4-cart:${owner}` : null;
  const [state, setState] = useState(() => ({ key, cart: readCart(key) }));
  if (state.key !== key) setState({ key, cart: readCart(key) });
  useEffect(() => {
    if (state.key) try { localStorage.setItem(state.key, JSON.stringify(state.cart)); } catch { /* private mode */ }
  }, [state]);
  const setCart = useCallback((next) => setState((st) => ({ ...st, cart: typeof next === 'function' ? next(st.cart) : next })), []);
  return [state.cart, setCart];
}
export const cartUnits = (cart) => Object.values(cart).reduce((s, n) => s + n, 0);
export const inCart = (cart, id) => cart[keyOf(id)] || 0;

// The price list, shared by the catalogue and the cart panel. Loaded once per page, refreshed on use.
let catalogCache = null;
export function useCatalog(active = true) {
  const [items, setItems] = useState(catalogCache);
  useEffect(() => {
    if (!active) return;
    api.catalog().then((x) => { catalogCache = x; setItems(x); }).catch(() => setItems((cur) => cur || []));
  }, [active]);
  return items;
}

const cartLines = (cart, byId) => Object.entries(cart).filter(([k]) => byId[idOf(k)]).map(([k, n]) => ({ p: byId[idOf(k)], n }));

// Drop cart lines for products that were removed or hidden, wherever the customer is in the portal,
// so the sidebar, the burger badge and the cart panel all count the same lines. Only once the price
// list has actually loaded: a failed request must not empty the cart.
export function usePruneCart(active, cart, setCart) {
  const items = useCatalog(active);
  useEffect(() => {
    if (!active || !items || !catalogCache) return;
    const live = new Set(items.map((p) => keyOf(p.id)));
    if (Object.keys(cart).every((k) => live.has(k))) return;
    setCart((c) => Object.fromEntries(Object.entries(c).filter(([k]) => live.has(k))));
  }, [active, items, cart, setCart]);
}

// barCart: what the phone cart bar shows. While the "added" toast is on its way down to the bar it is
// the cart from before the add, so the bar changes when the toast lands, like the sidebar count.
export function Catalogue({ cart, barCart, setCart, onAdded, onOpenCart, cartOpen = false }) {
  const items = useCatalog();
  const [q, setQ] = useState('');
  const [plat, setPlat] = useState('');
  const [qty, setQty] = useState({});

  const byId = useMemo(() => Object.fromEntries((items || []).map((p) => [p.id, p])), [items]);

  const plats = [...new Set((items || []).map((p) => p.platform).filter(Boolean))].sort();
  const shown = (items || [])
    .filter((p) => !plat || p.platform === plat)
    .filter((p) => `${p.name} ${p.sku} ${p.platform} ${p.region}`.toLowerCase().includes(q.trim().toLowerCase()));
  const lines = cartLines(cart, byId);
  const held = barCart ? cartLines(barCart, byId) : [];
  const barLines = held.length ? held : lines;
  const total = barLines.reduce((s, l) => s + l.p.price_pence * l.n, 0);
  const units = barLines.reduce((s, l) => s + l.n, 0);

  const add = (p) => {
    const n = clampQty(qty[p.id] ?? 1);
    setCart((c) => ({ ...c, [keyOf(p.id)]: clampQty((c[keyOf(p.id)] || 0) + n) }));
    setQty((x) => ({ ...x, [p.id]: '1' }));
    onAdded?.({ n, name: p.name, meta: [p.platform, p.region].filter(Boolean).join(' · ') });
  };

  return (
    <div className={`pt-shop ${lines.length ? 'has-cartbar' : ''}`}>
      <section className="pt-panel">
        <ListToolbar q={q} onQ={setQ} placeholder="Search product, platform, region, SKU"
          filters={plats.length > 1 ? [['', 'All'], ...plats.map((c) => [c, c])] : undefined} filter={plat} onFilter={setPlat} />
        {!items ? <Empty icon="products" title="Loading…" text="" /> : !items.length ? (
          <Empty icon="products" title="Your price list is being prepared"
            text="Trade prices will appear here. In the meantime, email b2b@yott4.com for a quote." />
        ) : !shown.length ? (
          <Empty icon="products" title="Nothing matches" text="Try another search or platform." />
        ) : (
          <div className="pt-table pt-table--stack" role="table">
            <div className="pt-tr pt-tr--shop pt-th" role="row"><span>Product</span><span>Delivery</span><span>Price</span><span>Quantity</span></div>
            {shown.map((p) => (
              <div className="pt-tr pt-tr--shop" role="row" key={p.id}>
                <span className="pt-td-main pt-wrap" title={p.name}>{p.name}<small>{[p.platform, p.region, p.sku].filter(Boolean).join(' · ')}</small></span>
                <span className="pt-wrap" data-label="Delivery">{p.lead_time || 'Ask us'}<small>{p.stock > 0 ? `${p.stock.toLocaleString('it-IT', { useGrouping: 'always' })} available` : 'Pre-order'}</small></span>
                <span className="pt-td-main pt-shopprice" data-label="Price">{money(p.price_pence)}</span>
                <span className="pt-addcell">
                  <input className="pt-qty" inputMode="numeric" pattern="[0-9]*" enterKeyHint="done" aria-label={`Quantity of ${p.name}`} value={qty[p.id] ?? '1'}
                    onChange={(e) => setQty((x) => ({ ...x, [p.id]: e.target.value.replace(/\D/g, '').slice(0, 6) }))}
                    onKeyDown={(e) => { if (e.key === 'Enter') add(p); }} />
                  <button className="pt-addbtn" onClick={() => add(p)} aria-label={`Add ${p.name} to cart`}><Icon name="plus" /> Add</button>
                  {inCart(cart, p.id) ? <small className="pt-incart">{inCart(cart, p.id).toLocaleString('it-IT', { useGrouping: 'always' })} in cart</small> : null}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Phones: a bar at the bottom with the cart total that opens the cart panel. In <body>: the
          portal content area is transformed, which would pin a fixed bar to it instead of the screen. */}
      {lines.length > 0 && createPortal(
        <div className={`pt-cartbar ${cartOpen ? 'is-hidden' : ''}`} aria-hidden={cartOpen || undefined} lang="en">
          <div className="pt-cartbar__sum">
            <strong>{money(total)}</strong>
            <span>{units.toLocaleString('it-IT', { useGrouping: 'always' })} unit{units === 1 ? '' : 's'} in your cart</span>
          </div>
          <button type="button" className="btn pt-cartbar__btn" tabIndex={cartOpen ? -1 : undefined} onClick={onOpenCart}
            aria-haspopup="dialog">
            View cart <span className="btn__arrow">→</span>
          </button>
        </div>,
        document.body,
      )}
    </div>
  );
}

// Quantity field in the cart. It may be empty while the customer types: every valid number updates
// the cart straight away, and leaving it empty or at 0 puts back the quantity already in the cart.
function CartQty({ p, n, setLine }) {
  const [draft, setDraft] = useState(null);
  return (
    <input inputMode="numeric" pattern="[0-9]*" enterKeyHint="done" value={draft ?? String(n)} aria-label={`Quantity of ${p.name} in cart`}
      onChange={(e) => {
        const d = e.target.value.replace(/\D/g, '').slice(0, 6);
        setDraft(d);
        if (Number(d) > 0) setLine(p.id, clampQty(d));
      }}
      onBlur={() => setDraft(null)}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
  );
}

// Below this width the cart panel is a bottom sheet, above it a panel that slides in from the right.
const SHEET_QUERY = '(max-width: 640px)';
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// The cart panel. Closes on the scrim, Escape, the close button, or a swipe: down on the sheet's
// grab bar and header on phones, to the right anywhere on the side panel. It follows the finger
// and closes past a third of its size or on a fast flick, otherwise it springs back.
export function CartDrawer({ open, onClose, cart, setCart, onOrdered, onBrowse, returnFocus }) {
  const items = useCatalog(open);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [said, setSaid] = useState('');
  const panelRef = useRef(null);
  const scrimRef = useRef(null);
  const drag = useRef(null);

  // While open: Escape closes, Tab stays inside, focus goes back where it came from.
  useEffect(() => {
    if (!open) return undefined;
    const panel = panelRef.current;
    const opener = returnFocus?.current;
    const t = setTimeout(() => panel?.querySelector('.pt-cartsheet__close')?.focus({ preventScroll: true }), 30);
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
      if (e.key !== 'Tab' || !panel) return;
      const els = [...panel.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (!els.length) return;
      const first = els[0], last = els[els.length - 1];
      if (!panel.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      document.removeEventListener('keydown', onKey);
      // Back to the button that opened it, or the nearest visible way back in (burger on phones, sidebar cart).
      if (panel?.contains(document.activeElement) || !document.activeElement || document.activeElement === document.body) {
        const usable = (el) => el && document.contains(el) && !el.closest('[inert]') && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
        const back = [opener, document.querySelector('.pt-burger'), document.querySelector('.pt-sidecart')].find(usable);
        back?.focus({ preventScroll: true });
      }
    };
  }, [open, onClose, returnFocus]);

  const byId = useMemo(() => Object.fromEntries((items || []).map((p) => [p.id, p])), [items]);
  const lines = cartLines(cart, byId);
  const total = lines.reduce((s, l) => s + l.p.price_pence * l.n, 0);
  const units = lines.reduce((s, l) => s + l.n, 0);
  const setLine = (id, n) => setCart((c) => {
    const next = { ...c };
    if (n <= 0) delete next[keyOf(id)]; else next[keyOf(id)] = clampQty(n);
    return next;
  });
  // Removing a line unmounts the focused button: move focus to the next line's remove button (else the
  // previous one, else Close) and say what happened, so keyboard and screen-reader users keep their place.
  const removeLine = (id) => {
    const i = lines.findIndex((l) => l.p.id === id);
    if (i < 0) return;
    const to = (lines[i + 1] || lines[i - 1])?.p.id;
    const left = units - lines[i].n;
    setLine(id, 0);
    setSaid(`Removed ${lines[i].p.name}. ${left ? `${left.toLocaleString('it-IT', { useGrouping: 'always' })} unit${left === 1 ? '' : 's'} in the cart.` : 'Your cart is empty.'}`);
    requestAnimationFrame(() => {
      const panel = panelRef.current;
      (to != null && panel?.querySelector(`[data-remove="${to}"]`) || panel?.querySelector('.pt-cartsheet__close'))?.focus();
    });
  };

  async function placeOrder() {
    setBusy(true); setError('');
    try {
      const order = await api.placeOrder(lines.map((l) => ({ product_id: l.p.id, qty: l.n })), note);
      setCart({}); setNote('');
      onOrdered?.(order);
    } catch (e) { setError(e.message); }
    setBusy(false);
  }

  // Swipe to close.
  const sheet = () => window.matchMedia(SHEET_QUERY).matches;
  const paint = (d, offset) => {
    const panel = panelRef.current, scrim = scrimRef.current;
    if (!panel) return;
    const size = (d.axis === 'y' ? panel.offsetHeight : panel.offsetWidth) || 1;
    panel.style.transform = d.axis === 'y' ? `translate3d(0, ${offset}px, 0)` : `translate3d(${offset}px, 0, 0)`;
    if (scrim) scrim.style.opacity = String(Math.max(0, 1 - offset / size));
  };
  const settle = (close) => {
    const panel = panelRef.current, scrim = scrimRef.current;
    panel?.classList.remove('is-dragging'); scrim?.classList.remove('is-dragging');
    if (panel) panel.style.transform = '';
    if (scrim) scrim.style.opacity = '';
    if (close) onClose();
  };
  const onPointerDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.target.closest('input, textarea, select')) return;
    const axis = sheet() ? 'y' : 'x';
    // On the sheet only the grab bar and header drag it; the list below scrolls. A mouse drags the side
    // panel only by its header, so selecting text in it doesn't close it.
    if ((axis === 'y' || e.pointerType === 'mouse') && !e.target.closest('.pt-cartsheet__head')) return;
    drag.current = { id: e.pointerId, axis, x: e.clientX, y: e.clientY, off: 0, on: false, el: e.currentTarget, pts: [[e.timeStamp, 0]] };
  };
  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    const main = d.axis === 'y' ? dy : dx, cross = d.axis === 'y' ? dx : dy;
    if (!d.on) {
      if (Math.abs(cross) > 10 && Math.abs(cross) > Math.abs(main)) { drag.current = null; return; }
      if (main < 10 || Math.abs(main) < Math.abs(cross)) return;
      d.on = true;
      try { d.el.setPointerCapture(e.pointerId); } catch { /* synthetic or already released pointer */ }
      panelRef.current?.classList.add('is-dragging');
      scrimRef.current?.classList.add('is-dragging');
    }
    d.off = Math.max(0, main);
    d.pts.push([e.timeStamp, d.off]);
    if (d.pts.length > 6) d.pts.shift();
    paint(d, d.off);
  };
  const onPointerEnd = (e) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    if (!d.on) return;
    if (e.type !== 'pointerup') { settle(false); return; }
    const recent = d.pts.filter(([t]) => e.timeStamp - t < 120);
    const [t0, o0] = recent[0] || d.pts[0];
    const v = (d.off - o0) / Math.max(1, e.timeStamp - t0);
    const panel = panelRef.current;
    const size = (d.axis === 'y' ? panel?.offsetHeight : panel?.offsetWidth) || 1;
    settle(d.off > size * 0.33 || (v > 0.4 && d.off > 24));
  };
  const gesture = { onPointerDown, onPointerMove, onPointerUp: onPointerEnd, onPointerCancel: onPointerEnd, onLostPointerCapture: onPointerEnd };

  return createPortal(
    <div className={`pt-cartsheet ${open ? 'is-open' : ''}`} inert={!open} lang="en">
      <div className="pt-cartsheet__scrim" ref={scrimRef} aria-hidden="true" onClick={onClose} />
      <aside className="pt-cartsheet__panel pt-cart" ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="pt-cart-title" {...gesture}>
        <header className="pt-cartsheet__head">
          <span className="pt-cartsheet__grab" aria-hidden="true" />
          <h3 id="pt-cart-title">Your cart</h3>
          <span className="pt-chip">{units.toLocaleString('it-IT', { useGrouping: 'always' })} unit{units === 1 ? '' : 's'}</span>
          <button type="button" className="pt-iconbtn pt-cartsheet__close" onClick={onClose} aria-label="Close cart" title="Close"><Icon name="x" /></button>
        </header>
        <p className="pt-sr" aria-live="polite" aria-atomic="true">{said}</p>
        <div className="pt-cartsheet__body">
          {!items && Object.keys(cart).length ? <Empty icon="cart" title="Loading…" text="" /> : !lines.length ? (
            <Empty icon="cart" title="Your cart is empty" text="Add products from the price list, then send them to us as a pre-order."
              action={onBrowse && <button type="button" className="btn btn--small" onClick={onBrowse}>Browse products <span className="btn__arrow">→</span></button>} />
          ) : (
            <>
              <ul className="pt-cartlist">
                {lines.map(({ p, n }) => (
                  <li key={p.id}>
                    <div className="pt-cartname"><strong title={p.name}>{p.name}</strong><small>{[p.platform, p.region].filter(Boolean).join(' · ')}{p.platform || p.region ? ' · ' : ''}{money(p.price_pence)} each</small></div>
                    <div className="pt-stepper">
                      <button type="button" onClick={() => (n > 1 ? setLine(p.id, n - 1) : removeLine(p.id))} aria-label={`One less ${p.name}`}><Icon name="minus" /></button>
                      <CartQty p={p} n={n} setLine={setLine} />
                      <button type="button" onClick={() => setLine(p.id, n + 1)} aria-label={`One more ${p.name}`}><Icon name="plus" /></button>
                    </div>
                    <span className="pt-cartline">{money(p.price_pence * n)}</span>
                    <button type="button" className="pt-iconbtn" data-remove={p.id} onClick={() => removeLine(p.id)} aria-label={`Remove ${p.name}`} title="Remove"><Icon name="x" /></button>
                  </li>
                ))}
              </ul>
              <div className="pt-cartsheet__extra">
                <p className="pt-cartfine">Excluding IVA and delivery unless agreed. We confirm stock, delivery dates and the invoice before anything is charged.</p>
                <label className="pt-field">
                  <span>Note for our team <small>(optional)</small></span>
                  <textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Delivery address, deadlines, anything we should know" />
                </label>
              </div>
            </>
          )}
        </div>
        {/* Total and the order button stay in view below the scrolling list. */}
        {items && lines.length > 0 && (
          <div className="pt-cartsheet__foot">
            <div className="pt-carttotal"><span>Total</span><strong>{money(total)}</strong></div>
            {error && <p className="pt-error">{error}</p>}
            <button type="button" className="btn pt-cartbtn" disabled={busy} onClick={placeOrder}>{busy ? 'Sending…' : 'Place pre-order'} <span className="btn__arrow">→</span></button>
          </div>
        )}
      </aside>
    </div>,
    document.body,
  );
}

function OrderLines({ order, staff = false }) {
  return (
    <div className="pt-table pt-table--lines pt-table--stack" role="table">
      <div className={`pt-tr pt-tr--lines ${staff ? 'is-staff' : ''} pt-th`} role="row">
        <span>Product</span><span>Qty</span>{staff && <span>WSP</span>}<span>Price</span><span>Line total</span>
      </div>
      {order.items.map((i) => (
        <div className={`pt-tr pt-tr--lines ${staff ? 'is-staff' : ''}`} role="row" key={`${i.sku}-${i.product_id}`}>
          <span className="pt-td-main" title={i.name}>{i.name}<small>{[i.sku, i.platform, i.region, i.lead_time].filter(Boolean).join(' · ')}</small></span>
          <span data-label="Qty">{i.qty.toLocaleString('it-IT', { useGrouping: 'always' })}</span>
          {staff && <span className="pt-staffcell" data-label="WSP">{i.cost_pence == null ? 'Not set' : money(i.cost_pence)}</span>}
          <span data-label="Price">{money(i.unit_pence)}</span>
          <span className="pt-td-main" data-label="Line total">{money(i.unit_pence * i.qty)}</span>
        </div>
      ))}
    </div>
  );
}
export { OrderLines };

const ORDER_VIEWS = [['all', 'All'], ['open', 'Open'], ['delivered', 'Delivered'], ['cancelled', 'Cancelled']];
const ORDER_VIEW = {
  all: () => true,
  open: (o) => ['pending', 'confirmed', 'shipped'].includes(o.status),
  delivered: (o) => o.status === 'delivered',
  cancelled: (o) => o.status === 'cancelled',
};
const INV_VIEWS = [['all', 'All'], ['due', 'To pay'], ['overdue', 'Overdue'], ['paid', 'Paid'], ['credit', 'Credit notes']];
const INV_VIEW = {
  all: () => true,
  due: (i) => i.kind === 'invoice' && i.status === 'issued',
  overdue: (i, today) => i.kind === 'invoice' && i.status === 'issued' && i.due_date < today,
  paid: (i) => i.kind === 'invoice' && i.status === 'paid',
  credit: (i) => i.kind === 'credit',
};

export function MyOrders({ justPlaced }) {
  const [orders, setOrders] = useState(null);
  const [open, setOpen] = useState(justPlaced?.id ?? null);
  const [q, setQ] = useState('');
  const [view, setView] = useState('all');
  const shown = (orders || []).filter((o) => ORDER_VIEW[view](o) && matches(o, q));
  useEffect(() => { api.myOrders().then(setOrders).catch(() => setOrders([])); }, []);
  // A download can complete the order, so look again once it has started.
  const refresh = useRef(0);
  useEffect(() => () => clearTimeout(refresh.current), []);
  const refreshSoon = () => {
    clearTimeout(refresh.current);
    refresh.current = setTimeout(() => api.myOrders().then(setOrders).catch(() => {}), 1500);
  };
  return (
    <section className="pt-panel">
      <ListToolbar q={q} onQ={setQ} placeholder="Search order or product" filters={ORDER_VIEWS} filter={view} onFilter={setView} />
      {justPlaced && <p className="pt-flash" role="status"><Icon name="check" /> Thanks! Pre-order {justPlaced.ref} is with our team. We've emailed you a copy.</p>}
      {!orders ? <Empty icon="orders" title="Loading…" text="" /> : !orders.length ? (
        <Empty icon="orders" title="No orders yet" text="Add products to your cart from the Products page and place a pre-order." />
      ) : !shown.length ? (
        <Empty icon="orders" title="Nothing matches" text="Try another search or filter." />
      ) : (
        <div className="pt-apps">
          {shown.map((o) => (
            <article key={o.id} className={`pt-app-row ${open === o.id ? 'is-open' : ''}`}>
              <button className="pt-app-row__head" onClick={() => setOpen(open === o.id ? null : o.id)} aria-expanded={open === o.id}>
                <div><strong>{o.ref}</strong><span>{o.items.length} product{o.items.length === 1 ? '' : 's'} · {unitsLabel(o.items.reduce((s, i) => s + i.qty, 0))}</span></div>
                <span className="pt-app-row__meta">{money(o.total_pence)}<br />{fmtDate(o.created_at)}</span>
                <OrderStatus status={o.status} />
              </button>
              {open === o.id && (
                <div className="pt-app-row__body">
                  <OrderLines order={o} />
                  {o.note && <p className="pt-note"><b>Your note:</b> {o.note}</p>}
                  {o.files.length > 0 && (
                    <div className="pt-delivery pt-delivery--ready">
                      <span className="pt-delivery__label">Your files</span>
                      <ul className="pt-files">
                        {o.files.map((f) => (
                          <li key={f.id}>
                            <a href={docUrl.orderFile(f.id)} onClick={refreshSoon}><Icon name="download" /> {f.filename}</a>
                            <small>{fmtSize(f.size)}{f.first_downloaded_at ? ` · downloaded ${fmtDate(f.first_downloaded_at)}` : ''}</small>
                          </li>
                        ))}
                      </ul>
                      {o.files.length > 1 && (
                        <div className="pt-actions">
                          <a className="btn btn--small" href={docUrl.orderFiles(o.id)} onClick={refreshSoon}><Icon name="download" /> Download all ({o.files.length} files, .zip)</a>
                        </div>
                      )}
                    </div>
                  )}
                  {o.delivery_method === 'address' && ['shipped', 'delivered'].includes(o.status) && (
                    <p className="pt-note"><b>Delivering to:</b> {o.delivery_to.replace(/\n/g, ', ')}</p>
                  )}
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
            <div className="pt-table pt-table--stack" role="table">
              {recent.map((o) => (
                <div className="pt-tr pt-tr--recent" role="row" key={o.id}>
                  <span className="pt-td-main">{o.ref}<small>{o.items.length} product{o.items.length === 1 ? '' : 's'}</small></span>
                  <span data-label="Placed">{fmtDate(o.created_at)}</span>
                  <span className="pt-td-main" data-label="Total">{money(o.total_pence)}</span>
                  <span data-label="Status"><OrderStatus status={o.status} /></span>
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
  const [q, setQ] = useState('');
  const [view, setView] = useState('all');
  useEffect(() => { api.myInvoices().then(setRows).catch(() => setRows([])); }, []);
  const today = new Date().toISOString().slice(0, 10);
  const nice = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const due = (rows || []).filter((i) => i.kind === 'invoice' && i.status === 'issued');
  const shown = (rows || []).filter((i) => INV_VIEW[view](i, today) && matches(i, q));
  return (
    <>
      <div className="pt-stats">
        <Stat label="To pay" value={rows ? money(due.reduce((t, i) => t + i.gross_pence, 0)) : null} note={rows ? `${due.length} open invoice${due.length === 1 ? '' : 's'}` : ''} />
        <Stat label="Overdue" value={rows ? due.filter((i) => i.due_date < today).length : null} note="Past the due date" />
      </div>
      <section className="pt-panel">
        <ListToolbar q={q} onQ={setQ} placeholder="Search number or order" filters={INV_VIEWS} filter={view} onFilter={setView} />
        {!rows ? <Empty icon="invoices" title="Loading…" text="" /> : !rows.length ? (
          <Empty icon="invoices" title="No invoices yet" text="We issue your invoice (fattura) once your order is confirmed. You'll get an email when it's ready." />
        ) : !shown.length ? (
          <Empty icon="invoices" title="Nothing matches" text="Try another search or filter." />
        ) : (
          <div className="pt-table pt-table--stack" role="table">
            <div className="pt-tr pt-tr--inv pt-th" role="row"><span>Document</span><span>Date</span><span>Due</span><span>Amount</span><span>Status</span></div>
            {shown.map((i) => (
              <div className="pt-tr pt-tr--inv" role="row" key={i.id}>
                <a className="pt-td-main pt-linkcell" href={docUrl.invoice(i.number)} target="_blank" rel="noreferrer">{i.number}<small>{i.kind === 'credit' ? `Credit for ${i.credits_number}` : i.order_ref}</small></a>
                <span data-label="Date">{nice(i.issue_date)}</span>
                {i.kind === 'invoice' ? <span data-label="Due">{nice(i.due_date)}</span> : <span className="pt-stack-blank" />}
                <span className="pt-td-main" data-label="Amount">{money(i.gross_pence)}</span>
                <span data-label="Status"><i className={`pt-role pt-role--${i.kind === 'credit' ? 'new' : i.status === 'paid' ? 'approved' : i.status === 'credited' ? 'new' : i.due_date < today ? 'rejected' : 'pending'}`}>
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
