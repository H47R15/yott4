// Customer side: catalogue at SRP, cart, pre-orders and order history.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { api, docUrl } from './api.js';
import { Empty, Icon, ListToolbar, Stat, fmtDate, fmtSize, matches, money } from './ui.jsx';

export const ORDER_STATUS = {
  pending: ['Pending', 'pending'],
  confirmed: ['Confirmed', 'approved'],
  shipped: ['Shipped', 'admin'],
  delivered: ['Delivered', 'approved'],
  cancelled: ['Cancelled', 'rejected'],
};

export function OrderStatus({ status }) {
  const { t } = useTranslation();
  const [label, tone] = ORDER_STATUS[status] || [status, 'new'];
  return <i className={`pt-role pt-role--${tone}`}>{ORDER_STATUS[status] ? t(`portal.shop.status.${status}`) : label}</i>;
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
  const { t, i18n } = useTranslation();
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
        <ListToolbar q={q} onQ={setQ} placeholder={t('portal.shop.catalogue.searchPlaceholder')}
          filters={plats.length > 1 ? [['', t('portal.shop.common.all')], ...plats.map((c) => [c, c])] : undefined} filter={plat} onFilter={setPlat} />
        {!items ? <Empty icon="products" title={t('portal.shop.common.loading')} text="" /> : !items.length ? (
          <Empty icon="products" title={t('portal.shop.catalogue.emptyTitle')}
            text={t('portal.shop.catalogue.emptyText')} />
        ) : !shown.length ? (
          <Empty icon="products" title={t('portal.shop.common.nothingMatches')} text={t('portal.shop.catalogue.noMatchText')} />
        ) : (
          <div className="pt-table pt-table--stack" role="table">
            <div className="pt-tr pt-tr--shop pt-th" role="row"><span>{t('portal.shop.catalogue.colProduct')}</span><span>{t('portal.shop.catalogue.colDelivery')}</span><span>{t('portal.shop.catalogue.colPrice')}</span><span>{t('portal.shop.catalogue.colQuantity')}</span></div>
            {shown.map((p) => (
              <div className="pt-tr pt-tr--shop" role="row" key={p.id}>
                <span className="pt-td-main pt-wrap" title={p.name}>{p.name}<small>{[p.platform, p.region, p.sku].filter(Boolean).join(' · ')}</small></span>
                <span className="pt-wrap" data-label={t('portal.shop.catalogue.colDelivery')}>{p.lead_time || t('portal.shop.catalogue.askUs')}<small>{p.stock > 0 ? t('portal.shop.catalogue.available', { n: p.stock.toLocaleString('it-IT', { useGrouping: 'always' }) }) : t('portal.shop.catalogue.preorder')}</small></span>
                <span className="pt-td-main pt-shopprice" data-label={t('portal.shop.catalogue.colPrice')}>{money(p.price_pence)}</span>
                <span className="pt-addcell">
                  <input className="pt-qty" inputMode="numeric" pattern="[0-9]*" enterKeyHint="done" aria-label={t('portal.shop.catalogue.qtyOf', { name: p.name })} value={qty[p.id] ?? '1'}
                    onChange={(e) => setQty((x) => ({ ...x, [p.id]: e.target.value.replace(/\D/g, '').slice(0, 6) }))}
                    onKeyDown={(e) => { if (e.key === 'Enter') add(p); }} />
                  <button className="pt-addbtn" onClick={() => add(p)} aria-label={t('portal.shop.catalogue.addTo', { name: p.name })}><Icon name="plus" /> {t('portal.shop.catalogue.add')}</button>
                  {inCart(cart, p.id) ? <small className="pt-incart">{t('portal.shop.catalogue.inCart', { n: inCart(cart, p.id).toLocaleString('it-IT', { useGrouping: 'always' }) })}</small> : null}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Phones: a bar at the bottom with the cart total that opens the cart panel. In <body>: the
          portal content area is transformed, which would pin a fixed bar to it instead of the screen. */}
      {lines.length > 0 && createPortal(
        <div className={`pt-cartbar ${cartOpen ? 'is-hidden' : ''}`} aria-hidden={cartOpen || undefined} lang={i18n.resolvedLanguage}>
          <div className="pt-cartbar__sum">
            <strong>{money(total)}</strong>
            <span>{t('portal.shop.catalogue.barUnits', { count: units, n: units.toLocaleString('it-IT', { useGrouping: 'always' }) })}</span>
          </div>
          <button type="button" className="btn pt-cartbar__btn" tabIndex={cartOpen ? -1 : undefined} onClick={onOpenCart}
            aria-haspopup="dialog">
            {t('portal.shop.catalogue.viewCart')} <span className="btn__arrow">→</span>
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
  const { t } = useTranslation();
  const [draft, setDraft] = useState(null);
  return (
    <input inputMode="numeric" pattern="[0-9]*" enterKeyHint="done" value={draft ?? String(n)} aria-label={t('portal.shop.cart.qtyInCart', { name: p.name })}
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
  const { t, i18n } = useTranslation();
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
    const timer = setTimeout(() => panel?.querySelector('.pt-cartsheet__close')?.focus({ preventScroll: true }), 30);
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
      clearTimeout(timer);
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
    setSaid(`${t('portal.shop.cart.removed', { name: lines[i].p.name })} ${left ? t('portal.shop.cart.left', { count: left, n: left.toLocaleString('it-IT', { useGrouping: 'always' }) }) : t('portal.shop.cart.nowEmpty')}`);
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
    <div className={`pt-cartsheet ${open ? 'is-open' : ''}`} inert={!open} lang={i18n.resolvedLanguage}>
      <div className="pt-cartsheet__scrim" ref={scrimRef} aria-hidden="true" onClick={onClose} />
      <aside className="pt-cartsheet__panel pt-cart" ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="pt-cart-title" {...gesture}>
        <header className="pt-cartsheet__head">
          <span className="pt-cartsheet__grab" aria-hidden="true" />
          <h3 id="pt-cart-title">{t('portal.shop.cart.title')}</h3>
          <span className="pt-chip">{t('portal.shop.common.units', { count: units, n: units.toLocaleString('it-IT', { useGrouping: 'always' }) })}</span>
          <button type="button" className="pt-iconbtn pt-cartsheet__close" onClick={onClose} aria-label={t('portal.shop.cart.closeCart')} title={t('portal.shop.cart.close')}><Icon name="x" /></button>
        </header>
        <p className="pt-sr" aria-live="polite" aria-atomic="true">{said}</p>
        <div className="pt-cartsheet__body">
          {!items && Object.keys(cart).length ? <Empty icon="cart" title={t('portal.shop.common.loading')} text="" /> : !lines.length ? (
            <Empty icon="cart" title={t('portal.shop.cart.emptyTitle')} text={t('portal.shop.cart.emptyText')}
              action={onBrowse && <button type="button" className="btn btn--small" onClick={onBrowse}>{t('portal.shop.cart.browse')} <span className="btn__arrow">→</span></button>} />
          ) : (
            <>
              <ul className="pt-cartlist">
                {lines.map(({ p, n }) => (
                  <li key={p.id}>
                    <div className="pt-cartname"><strong title={p.name}>{p.name}</strong><small>{[p.platform, p.region].filter(Boolean).join(' · ')}{p.platform || p.region ? ' · ' : ''}{t('portal.shop.cart.each', { price: money(p.price_pence) })}</small></div>
                    <div className="pt-stepper">
                      <button type="button" onClick={() => (n > 1 ? setLine(p.id, n - 1) : removeLine(p.id))} aria-label={t('portal.shop.cart.less', { name: p.name })}><Icon name="minus" /></button>
                      <CartQty p={p} n={n} setLine={setLine} />
                      <button type="button" onClick={() => setLine(p.id, n + 1)} aria-label={t('portal.shop.cart.more', { name: p.name })}><Icon name="plus" /></button>
                    </div>
                    <span className="pt-cartline">{money(p.price_pence * n)}</span>
                    <button type="button" className="pt-iconbtn" data-remove={p.id} onClick={() => removeLine(p.id)} aria-label={t('portal.shop.cart.removeName', { name: p.name })} title={t('portal.shop.cart.remove')}><Icon name="x" /></button>
                  </li>
                ))}
              </ul>
              <div className="pt-cartsheet__extra">
                <p className="pt-cartfine">{t('portal.shop.cart.fine')}</p>
                <label className="pt-field">
                  <span>{t('portal.shop.cart.noteLabel')} <small>{t('portal.shop.cart.optional')}</small></span>
                  <textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('portal.shop.cart.notePlaceholder')} />
                </label>
              </div>
            </>
          )}
        </div>
        {/* Total and the order button stay in view below the scrolling list. */}
        {items && lines.length > 0 && (
          <div className="pt-cartsheet__foot">
            <div className="pt-carttotal"><span>{t('portal.shop.common.total')}</span><strong>{money(total)}</strong></div>
            {error && <p className="pt-error">{error}</p>}
            <button type="button" className="btn pt-cartbtn" disabled={busy} onClick={placeOrder}>{busy ? t('portal.shop.cart.sending') : t('portal.shop.cart.place')} <span className="btn__arrow">→</span></button>
          </div>
        )}
      </aside>
    </div>,
    document.body,
  );
}

function OrderLines({ order, staff = false }) {
  const { t } = useTranslation();
  return (
    <div className="pt-table pt-table--lines pt-table--stack" role="table">
      <div className={`pt-tr pt-tr--lines ${staff ? 'is-staff' : ''} pt-th`} role="row">
        <span>{t('portal.shop.lines.product')}</span><span>{t('portal.shop.lines.qty')}</span>{staff && <span>{t('portal.shop.lines.wsp')}</span>}<span>{t('portal.shop.lines.price')}</span><span>{t('portal.shop.lines.lineTotal')}</span>
      </div>
      {order.items.map((i) => (
        <div className={`pt-tr pt-tr--lines ${staff ? 'is-staff' : ''}`} role="row" key={`${i.sku}-${i.product_id}`}>
          <span className="pt-td-main" title={i.name}>{i.name}<small>{[i.sku, i.platform, i.region, i.lead_time].filter(Boolean).join(' · ')}</small></span>
          <span data-label={t('portal.shop.lines.qty')}>{i.qty.toLocaleString('it-IT', { useGrouping: 'always' })}</span>
          {staff && <span className="pt-staffcell" data-label={t('portal.shop.lines.wsp')}>{i.cost_pence == null ? t('portal.shop.common.notSet') : money(i.cost_pence)}</span>}
          <span data-label={t('portal.shop.lines.price')}>{money(i.unit_pence)}</span>
          <span className="pt-td-main" data-label={t('portal.shop.lines.lineTotal')}>{money(i.unit_pence * i.qty)}</span>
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
  const { t } = useTranslation();
  const [orders, setOrders] = useState(null);
  const [open, setOpen] = useState(justPlaced?.ref ?? null);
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
      <ListToolbar q={q} onQ={setQ} placeholder={t('portal.shop.orders.searchPlaceholder')} filters={ORDER_VIEWS.map(([k]) => [k, t(`portal.shop.orders.views.${k}`)])} filter={view} onFilter={setView} />
      {justPlaced && <p className="pt-flash" role="status"><Icon name="check" /> {t('portal.shop.orders.thanks', { ref: justPlaced.ref })}</p>}
      {!orders ? <Empty icon="orders" title={t('portal.shop.common.loading')} text="" /> : !orders.length ? (
        <Empty icon="orders" title={t('portal.shop.orders.emptyTitle')} text={t('portal.shop.orders.emptyText')} />
      ) : !shown.length ? (
        <Empty icon="orders" title={t('portal.shop.common.nothingMatches')} text={t('portal.shop.common.tryAnother')} />
      ) : (
        <div className="pt-apps">
          {shown.map((o) => (
            <article key={o.ref} className={`pt-app-row ${open === o.ref ? 'is-open' : ''}`}>
              <button className="pt-app-row__head" onClick={() => setOpen(open === o.ref ? null : o.ref)} aria-expanded={open === o.ref}>
                <div><strong>{o.ref}</strong><span>{t('portal.shop.common.products', { count: o.items.length })} · {t('portal.shop.common.units', { count: o.items.reduce((s, i) => s + i.qty, 0), n: o.items.reduce((s, i) => s + i.qty, 0).toLocaleString('it-IT', { useGrouping: 'always' }) })}</span></div>
                <span className="pt-app-row__meta">{money(o.total_pence)}<br />{fmtDate(o.created_at)}</span>
                <OrderStatus status={o.status} />
              </button>
              {open === o.ref && (
                <div className="pt-app-row__body">
                  <OrderLines order={o} />
                  {o.note && <p className="pt-note"><b>{t('portal.shop.orders.yourNote')}</b> {o.note}</p>}
                  {o.files.length > 0 && (
                    <div className="pt-delivery pt-delivery--ready">
                      <span className="pt-delivery__label">{t('portal.shop.orders.yourFiles')}</span>
                      <ul className="pt-files">
                        {o.files.map((f) => (
                          <li key={f.id}>
                            <a href={docUrl.orderFile(f.id)} onClick={refreshSoon}><Icon name="download" /> {f.filename}</a>
                            <small>{fmtSize(f.size)}{f.first_downloaded_at ? ` · ${t('portal.shop.orders.downloaded', { date: fmtDate(f.first_downloaded_at) })}` : ''}</small>
                          </li>
                        ))}
                      </ul>
                      {o.files.length > 1 && (
                        <div className="pt-actions">
                          <a className="btn btn--small" href={docUrl.orderFiles(o.ref)} onClick={refreshSoon}><Icon name="download" /> {t('portal.shop.orders.downloadAll', { count: o.files.length })}</a>
                        </div>
                      )}
                    </div>
                  )}
                  {o.delivery_method === 'address' && ['shipped', 'delivered'].includes(o.status) && (
                    <p className="pt-note"><b>{t('portal.shop.orders.deliveringTo')}</b> {o.delivery_to.replace(/\n/g, ', ')}</p>
                  )}
                  <div className="pt-docs">
                    {o.status !== 'cancelled' && <a className="btn btn--small btn--ghost" href={docUrl.proforma(o.ref)} target="_blank" rel="noreferrer"><Icon name="invoices" /> {t('portal.shop.orders.proforma')}</a>}
                    {o.invoice && <a className="btn btn--small" href={docUrl.invoice(o.invoice.number)} target="_blank" rel="noreferrer"><Icon name="invoices" /> {t('portal.shop.orders.invoice', { number: o.invoice.number })}</a>}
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
  const { t } = useTranslation();
  const [orders, setOrders] = useState(null);
  useEffect(() => { api.myOrders().then(setOrders).catch(() => setOrders([])); }, []);
  const open = (orders || []).filter((o) => ['pending', 'confirmed', 'shipped'].includes(o.status));
  const recent = (orders || []).slice(0, 5);
  return (
    <>
      <div className="pt-stats">
        <Stat label={t('portal.shop.overview.openOrders')} value={orders ? open.length : null} note={t('portal.shop.overview.openNote')} />
        <Stat label={t('portal.shop.overview.onTheWay')} value={orders ? open.filter((o) => o.status === 'shipped').length : null} note={t('portal.shop.overview.onTheWayNote')} />
        <Stat label={t('portal.shop.overview.allOrders')} value={orders ? orders.length : null} note={orders?.length ? t('portal.shop.overview.lastOn', { date: fmtDate(orders[0].created_at) }) : t('portal.shop.overview.noneYet')} />
      </div>
      <div className="pt-grid">
        <section className="pt-panel pt-panel--wide">
          <header><h3>{t('portal.shop.overview.recent')}</h3>{orders?.length > 0 && <button className="pt-linkbtn" onClick={() => go('orders')}>{t('portal.shop.overview.seeAll')}</button>}</header>
          {!recent.length ? (
            <Empty icon="orders" title={orders ? t('portal.shop.orders.emptyTitle') : t('portal.shop.common.loading')} text={t('portal.shop.overview.emptyText')}
              action={<button className="btn btn--small" onClick={() => go('products')}>{t('portal.shop.cart.browse')} <span className="btn__arrow">→</span></button>} />
          ) : (
            <div className="pt-table pt-table--stack" role="table">
              {recent.map((o) => (
                <div className="pt-tr pt-tr--recent" role="row" key={o.ref}>
                  <span className="pt-td-main">{o.ref}<small>{t('portal.shop.common.products', { count: o.items.length })}</small></span>
                  <span data-label={t('portal.shop.overview.placed')}>{fmtDate(o.created_at)}</span>
                  <span className="pt-td-main" data-label={t('portal.shop.common.total')}>{money(o.total_pence)}</span>
                  <span data-label={t('portal.shop.common.status')}><OrderStatus status={o.status} /></span>
                </div>
              ))}
            </div>
          )}
        </section>
        <section className="pt-panel">
          <header><h3>{t('portal.shop.overview.help')}</h3></header>
          <div className="pt-help">
            <a href="mailto:b2b@yott4.com"><span>{t('portal.shop.overview.email')}</span>b2b@yott4.com</a>
          </div>
        </section>
      </div>
    </>
  );
}

export function MyInvoices() {
  const { t, i18n } = useTranslation();
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  const [view, setView] = useState('all');
  useEffect(() => { api.myInvoices().then(setRows).catch(() => setRows([])); }, []);
  const today = new Date().toISOString().slice(0, 10);
  const nice = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString(i18n.resolvedLanguage === 'it' ? 'it-IT' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const due = (rows || []).filter((i) => i.kind === 'invoice' && i.status === 'issued');
  const shown = (rows || []).filter((i) => INV_VIEW[view](i, today) && matches(i, q));
  return (
    <>
      <div className="pt-stats">
        <Stat label={t('portal.shop.invoices.toPay')} value={rows ? money(due.reduce((sum, i) => sum + i.gross_pence, 0)) : null} note={rows ? t('portal.shop.invoices.openInvoices', { count: due.length }) : ''} />
        <Stat label={t('portal.shop.invoices.overdue')} value={rows ? due.filter((i) => i.due_date < today).length : null} note={t('portal.shop.invoices.overdueNote')} />
      </div>
      <section className="pt-panel">
        <ListToolbar q={q} onQ={setQ} placeholder={t('portal.shop.invoices.searchPlaceholder')} filters={INV_VIEWS.map(([k]) => [k, t(`portal.shop.invoices.views.${k}`)])} filter={view} onFilter={setView} />
        {!rows ? <Empty icon="invoices" title={t('portal.shop.common.loading')} text="" /> : !rows.length ? (
          <Empty icon="invoices" title={t('portal.shop.invoices.emptyTitle')} text={t('portal.shop.invoices.emptyText')} />
        ) : !shown.length ? (
          <Empty icon="invoices" title={t('portal.shop.common.nothingMatches')} text={t('portal.shop.common.tryAnother')} />
        ) : (
          <div className="pt-table pt-table--stack" role="table">
            <div className="pt-tr pt-tr--inv pt-th" role="row"><span>{t('portal.shop.invoices.colDocument')}</span><span>{t('portal.shop.invoices.colDate')}</span><span>{t('portal.shop.invoices.colDue')}</span><span>{t('portal.shop.invoices.colAmount')}</span><span>{t('portal.shop.common.status')}</span></div>
            {shown.map((i) => (
              <div className="pt-tr pt-tr--inv" role="row" key={i.id}>
                <a className="pt-td-main pt-linkcell" href={docUrl.invoice(i.number)} target="_blank" rel="noreferrer">{i.number}<small>{i.kind === 'credit' ? t('portal.shop.invoices.creditFor', { number: i.credits_number }) : i.order_ref}</small></a>
                <span data-label={t('portal.shop.invoices.colDate')}>{nice(i.issue_date)}</span>
                {i.kind === 'invoice' ? <span data-label={t('portal.shop.invoices.colDue')}>{nice(i.due_date)}</span> : <span className="pt-stack-blank" />}
                <span className="pt-td-main" data-label={t('portal.shop.invoices.colAmount')}>{money(i.gross_pence)}</span>
                <span data-label={t('portal.shop.common.status')}><i className={`pt-role pt-role--${i.kind === 'credit' ? 'new' : i.status === 'paid' ? 'approved' : i.status === 'credited' ? 'new' : i.due_date < today ? 'rejected' : 'pending'}`}>
                  {t(`portal.shop.invoices.chip.${i.kind === 'credit' ? 'credit' : i.status === 'paid' ? 'paid' : i.status === 'credited' ? 'cancelled' : i.due_date < today ? 'overdue' : 'toPay'}`)}
                </i></span>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
