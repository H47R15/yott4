// Shared building blocks for the portal screens.
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import i18n from '../i18n/index.js';
export const ICONS = {
  overview: 'M4 13h6V4H4v9Zm10 7h6V11h-6v9ZM4 20h6v-4H4v4Zm10-16v4h6V4h-6Z',
  shipments: 'M3 7l9-4 9 4-9 4-9-4Zm0 0v10l9 4 9-4V7M12 11v10',
  customers: 'M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM21 19v-1a4 4 0 0 0-3-3.9M15.5 4.1a3 3 0 0 1 0 5.8',
  wholesale: 'M4 7h16l-1.5 11a2 2 0 0 1-2 1.7h-9a2 2 0 0 1-2-1.7L4 7Zm4 0V5a4 4 0 0 1 8 0v2',
  orders: 'M6 3h12v18l-3-2-3 2-3-2-3 2V3Zm3 5h6M9 12h6',
  invoices: 'M7 3h7l5 5v13H7V3Zm7 0v5h5M10 13h6M10 17h4',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-2-1.2L14.5 3h-5l-.4 2.6a7.6 7.6 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 2 1.2l.4 2.6h5l.4-2.6a7.6 7.6 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z',
  logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
  products: 'M4 5h16v4H4V5Zm1 4v10h14V9M9 13h6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  todo: 'M4 4h6v6H4V4Zm0 10h6v6H4v-6Zm9-8h7M13 16h7M5.8 7l1.2 1.2L9 5.5',
  copy: 'M9 9h11v11H9V9Zm-4 6H4V4h11v1',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-10v6m0-9.5v.5',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1Z',
  x: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  filter: 'M4 6h16M7 12h10M10 18h4',
  stats: 'M4.5 19.5v-6h3.5v6h-3.5Zm5.75 0V9h3.5v10.5h-3.5Zm5.75 0V4.5h3.5v15h-3.5Z',
  calendar: 'M8 3v3M16 3v3M4 9h16M5.5 5h13A1.5 1.5 0 0 1 20 6.5v12a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-12A1.5 1.5 0 0 1 5.5 5Z',
  mail: 'M4 6h16v12H4V6Zm0 0 8 7 8-7',
  checks: 'M2 12.5l4.5 4.5L17 6.5M11.5 16.5l.5.5L22 6.5',
  userplus: 'M15 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm10-2v6m-3-3h6',
  chevron: 'M6 9l6 6 6-6',
  cart: 'M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h9.2a1 1 0 0 0 1-.8L20 8H6.2M9 20.5a.5.5 0 1 0 0-1 .5.5 0 0 0 0 1Zm9 0a.5.5 0 1 0 0-1 .5.5 0 0 0 0 1Z',
  minus: 'M5 12h14',
  truck: 'M3 6h11v10H3V6Zm11 4h4l3 3v3h-7v-6ZM7 18.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Zm10 0a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z',
  messages: 'M4 5h16v11H8l-4 4V5Zm4 5h8M8 8h5',
  upload: 'M12 16V4m0 0L7 9m5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3',
  download: 'M12 4v12m0 0-5-5m5 5 5-5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  eyeoff: 'M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6A17 17 0 0 0 2 12s3.6 7 10 7a9.9 9.9 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2',
};

export function Icon({ name }) {
  return (
    <svg className="pt-ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

// Locale for numbers and dates, following the portal language (EN / IT switch).
export const locale = () => (i18n.resolvedLanguage === 'it' ? 'it-IT' : 'en-GB');
// Whole numbers with grouping forced, so 4-digit amounts get the separator too: 1.200 (IT), 1,200 (EN).
export const fmtNum = (n) => n.toLocaleString(locale(), { useGrouping: 'always' });

// Euro amounts: 1.039,96 € in Italian, €1,039.96 in English.
export const money = (p) => (p == null ? '' : locale() === 'it-IT'
  ? `${(p / 100).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' })} €`
  : (p / 100).toLocaleString('en-GB', { style: 'currency', currency: 'EUR', useGrouping: 'always' }));

// "1 unit", "1.200 units" / "1 pezzo", "1.200 pezzi".
export const unitsLabel = (n) => i18n.t('portal.dashboard.common.units', { count: n, n: fmtNum(n) });
// File sizes: 840 KB, 2,4 MB (IT) or 2.4 MB (EN).
export const fmtSize = (n) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB`
  : `${(n / 1024 / 1024).toLocaleString(locale(), { maximumFractionDigits: 1 })} MB`);

export const fmtDate = (ts) =>
  ts ? new Date(ts * 1000).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : i18n.t('portal.dashboard.common.never');

export function Stat({ label, value, note }) {
  return (
    <div className="pt-stat">
      <span>{label}</span>
      <strong>{value ?? '…'}</strong>
      {note && <small>{note}</small>}
    </div>
  );
}

export function Empty({ icon, title, text, action }) {
  return (
    <div className="pt-empty">
      <span className="pt-empty__icon"><Icon name={icon} /></span>
      <strong>{title}</strong>
      <p>{text}</p>
      {action}
    </div>
  );
}


// Filter bars (.pt-tabs) that don't fit: drag them sideways with a mouse (fingers already swipe), fade the edge
// that hides more tabs, and keep the chosen tab in view. One listener set for the whole portal.
export function useScrollableTabs() {
  useEffect(() => {
    const mark = (el) => {
      const max = el.scrollWidth - el.clientWidth;
      el.classList.toggle('is-more-left', el.scrollLeft > 2);
      el.classList.toggle('is-more-right', max - el.scrollLeft > 2);
    };
    const markAll = () => document.querySelectorAll('.pt-tabs').forEach(mark);
    let drag = null;
    let swallow = false; // the click that ends a drag is not a click on the tab under the pointer
    const eat = (e) => { if (swallow) { e.preventDefault(); e.stopPropagation(); swallow = false; } };
    const down = (e) => {
      const el = e.target.closest?.('.pt-tabs');
      if (!el || e.pointerType !== 'mouse' || e.button !== 0 || el.scrollWidth <= el.clientWidth) return;
      drag = { el, x: e.clientX, left: el.scrollLeft, moved: false };
    };
    const move = (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      if (!drag.moved && Math.abs(dx) < 5) return;
      drag.moved = true;
      drag.el.classList.add('is-dragging');
      drag.el.scrollLeft = drag.left - dx;
    };
    const up = () => {
      if (!drag) return;
      const { el, moved } = drag;
      drag = null;
      el.classList.remove('is-dragging');
      if (moved) { swallow = true; setTimeout(() => { swallow = false; }, 0); }
    };
    const clicked = (e) => {
      const b = e.target.closest?.('.pt-tabs button');
      if (!b) return;
      // bring the chosen tab fully clear of the faded edges (40px), not just barely inside the bar
      const bar = b.parentElement, pad = 48;
      const br = b.getBoundingClientRect(), r = bar.getBoundingClientRect();
      const left = br.left - r.left, right = br.right - r.left;
      if (right > bar.clientWidth - pad) bar.scrollBy({ left: right - bar.clientWidth + pad, behavior: 'smooth' });
      else if (left < pad) bar.scrollBy({ left: left - pad, behavior: 'smooth' });
    };
    const scrolled = (e) => { if (e.target.classList?.contains('pt-tabs')) mark(e.target); };
    // new filter bars appear as sections change: re-mark after each DOM change, cheaply
    let raf = 0;
    const obs = new MutationObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(markAll); });
    obs.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('click', eat, true);
    document.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    document.addEventListener('click', clicked);
    document.addEventListener('scroll', scrolled, true);
    window.addEventListener('resize', markAll);
    markAll();
    return () => {
      obs.disconnect(); cancelAnimationFrame(raf);
      window.removeEventListener('click', eat, true);
      document.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.removeEventListener('click', clicked);
      document.removeEventListener('scroll', scrolled, true);
      window.removeEventListener('resize', markAll);
    };
  }, []);
}

// Phones only (CSS, inside .pt-phead--tools): a row of filter tabs folded into one button that opens a short list.
// options: [[key, label]]; label overrides the button text (e.g. "Custom dates"); end opens the list to the left.
export function FilterMenu({ options, value, onChange, label: forced, end = false, base = options[0][0] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const label = forced || options.find(([k]) => k === value)?.[1] || t('portal.dashboard.common.filter');
  return (
    <div className={`pt-filter${end ? ' pt-filter--end' : ''}`} ref={ref}>
      <button type="button" className={`btn btn--small btn--ghost${value !== base ? ' is-set' : ''}`} aria-haspopup="menu" aria-expanded={open}
        aria-label={t('portal.dashboard.common.filterAria', { label })} onClick={() => setOpen((o) => !o)}>
        <Icon name="filter" /><span>{label}</span><Icon name="chevron" />
      </button>
      {open && (
        <div className="pt-filter__menu" role="menu">
          {options.map(([k, l]) => (
            <button key={k} type="button" role="menuitemradio" aria-checked={value === k} className={value === k ? 'is-on' : ''}
              onClick={() => { onChange(k); setOpen(false); }}>
              {l}{value === k && <Icon name="check" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// mailto: link for an address someone typed (an applicant, the contact form). The address is encoded, so text
// like "x?bcc=someone@y.com" can't add recipients, a body or other fields in the staff member's mail app.
export function mailHref(email, query = '') {
  const to = encodeURIComponent(email || '').replace(/%40/g, '@');
  return `mailto:${to}${query ? `?${query}` : ''}`;
}

// Free-text search over a row: every word must appear somewhere in its text (nested items included).
const rowText = (v) => (v == null ? '' : typeof v === 'object' ? Object.values(v).map(rowText).join(' ') : String(v));
export const matches = (row, q) => {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = rowText(row).toLowerCase();
  return words.every((w) => hay.includes(w));
};

// The one list header used on every page: no title (the page header already names it).
// Computer: filter tabs, search, actions on one row. Phones: search on top, then the filter menu on the left and
// icon-only actions on the right. Actions are .btn buttons with an aria-label and their text in .pt-btnlabel.
export function ListToolbar({ q, onQ, placeholder: given, filters, filter, onFilter, base, children }) {
  const { t } = useTranslation();
  const placeholder = given || t('portal.dashboard.common.search');
  return (
    <header className="pt-phead pt-phead--tools">
      {filters && (
        <div className="pt-tabs" role="tablist">
          {filters.map(([k, label]) => (
            <button key={k || 'all'} role="tab" aria-selected={filter === k} className={filter === k ? 'is-on' : ''} onClick={() => onFilter(k)}>{label}</button>
          ))}
        </div>
      )}
      {onQ && <input className="pt-search" type="search" placeholder={placeholder} aria-label={placeholder} value={q} onChange={(e) => onQ(e.target.value)} />}
      {(filters || children) && (
        <div className="pt-actions">
          {filters && <FilterMenu options={filters} value={filter} onChange={onFilter} base={base} />}
          {children}
        </div>
      )}
    </header>
  );
}

// Spreadsheet export for Excel in Italy: ";" between columns, UTF-8 with a BOM so accents survive.
// Text from customers or the contact form could start with = + - @ and run as a formula in Excel: prefix it with '.
const csvCell = (v) => {
  if (v == null) return '';
  let t = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[";\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
export function saveCsv(name, cols, rows) {
  const lines = [cols.map(([h]) => h).join(';')].concat(rows.map((r) => cols.map(([, get]) => csvCell(get(r))).join(';')));
  const url = URL.createObjectURL(new Blob([`\ufeff${lines.join('\r\n')}\r\n`], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `yott4-${name}-${new Date().toISOString().slice(0, 10)}.csv` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const csvDate = (t) => (t ? new Date(t * 1000).toLocaleDateString(locale()) : '');

// A dialog over the page: centred on a computer, a sheet from the bottom on phones. Escape, the scrim or Close shut it.
export function Dialog({ title, onClose, className = '', children }) {
  const { t } = useTranslation();
  const close = useRef(null);
  const id = useId();
  const done = useRef(onClose);
  done.current = onClose;
  useEffect(() => {
    const back = document.activeElement;
    close.current?.focus();
    const esc = (e) => { if (e.key === 'Escape') done.current(); };
    document.addEventListener('keydown', esc);
    document.documentElement.classList.add('pt-modal-open');
    return () => {
      document.removeEventListener('keydown', esc);
      document.documentElement.classList.remove('pt-modal-open');
      back?.focus?.(); // focus returns to the button that opened it
    };
  }, []);
  return createPortal(
    <div className="pt-modal">
      <div className="pt-modal__scrim" onClick={onClose} />
      <section className={`pt-modal__panel ${className}`} role="dialog" aria-modal="true" aria-labelledby={id}>
        <header>
          <h3 id={id}>{title}</h3>
          <button ref={close} type="button" className="pt-iconbtn" onClick={onClose} aria-label={t('portal.dashboard.common.close')} title={t('portal.dashboard.common.close')}><Icon name="x" /></button>
        </header>
        {children}
      </section>
    </div>,
    document.body,
  );
}
