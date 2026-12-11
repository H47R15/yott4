import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import LangSwitch from '../i18n/LangSwitch.jsx';
import LogoMark from '../LogoMark.jsx';
import { api, docUrl, panelFor } from './api.js';
import { Empty, Icon, ListToolbar, Stat, csvDate, fmtDate, fmtNum, mailHref, matches, saveCsv, unitsLabel, useScrollableTabs } from './ui.jsx';
import { CustomerForm, InviteForm } from './StaffForms.jsx';
import Wholesale from './Wholesale.jsx';
import AdminOrders from './AdminOrders.jsx';
import { CustomerOverview, Catalogue, CartDrawer, MyOrders, MyInvoices, useCart, usePruneCart, cartUnits } from './Shop.jsx';
import AdminInvoices from './AdminInvoices.jsx';
import AdminSettings from './AdminSettings.jsx';
import Outreach from './Outreach.jsx';
import './portal.css';

// [section, label key under portal.dashboard.nav]
const NAV = {
  admin: [
    ['overview', 'overview'],
    ['messages', 'messages'],
    ['customers', 'customers'],
    ['wholesale', 'wholesale'],
    ['shipments', 'shipments'],
    ['invoices', 'invoices'],
    ['todo', 'todo'],
    ['settings', 'settings'],
  ],
  customer: [
    ['overview', 'overview'],
    ['products', 'products'],
    ['shipments', 'shipments'],
    ['orders', 'orders'],
    ['invoices', 'invoices'],
    ['settings', 'account'],
  ],
};

// Below this width the sidebar becomes a drawer opened from the burger.
const MOBILE_QUERY = '(max-width: 820px)';
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Mobile drawer: tap the scrim, press Escape or swipe it left to close. The drawer follows the
// finger (pointer events, so a mouse drag works too) and closes past 35% of its width or on a
// fast flick, otherwise it springs back. No edge swipe to open: it fights Safari's back gesture.
function useDrawer(burgerRef) {
  const [mobile, setMobile] = useState(() => window.matchMedia(MOBILE_QUERY).matches);
  const [open, setOpen] = useState(false);
  const sideRef = useRef(null);
  const scrimRef = useRef(null);
  const drag = useRef(null);
  const dragged = useRef(false);
  const keyboard = useRef(false); // last input was a key: only then show focus rings when we move focus
  const isOpen = open && mobile;

  useEffect(() => {
    const onKey = () => { keyboard.current = true; };
    const onPointer = () => { keyboard.current = false; };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onPointer, true);
    return () => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('pointerdown', onPointer, true); };
  }, []);

  useEffect(() => {
    const mq = window.matchMedia(MOBILE_QUERY);
    const on = () => { setMobile(mq.matches); if (!mq.matches) setOpen(false); };
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  // While open: lock page scroll, trap focus, close on Escape or browser back. Opening adds a
  // history entry (same URL), so Android Back or the iOS back swipe closes the menu instead of
  // leaving the dashboard; closing any other way takes that entry off again.
  useEffect(() => {
    if (!isOpen) return undefined;
    const root = document.documentElement;
    const returnTo = burgerRef.current;
    root.classList.add('pt-scroll-lock');
    // The cart bar lives in <body>, outside .pt-main: keep it out of reach behind the modal too.
    const outside = [...document.querySelectorAll('body > .pt-cartbar, body > .pt-toast')];
    outside.forEach((el) => el.setAttribute('inert', ''));
    let entry = true;
    history.pushState({ ...(history.state || {}), ptDrawer: 1 }, '');
    const side = sideRef.current, scrim = scrimRef.current;
    (side.querySelector('.pt-nav .is-active') || side.querySelector(FOCUSABLE))?.focus({ preventScroll: true, focusVisible: keyboard.current });
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); setOpen(false); return; }
      if (e.key !== 'Tab') return;
      const els = [...side.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (!els.length) return;
      const first = els[0], last = els[els.length - 1];
      if (!side.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    const onBack = () => { entry = false; setOpen(false); };
    document.addEventListener('keydown', onKey);
    window.addEventListener('popstate', onBack);
    return () => {
      root.classList.remove('pt-scroll-lock');
      outside.forEach((el) => el.removeAttribute('inert'));
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('popstate', onBack);
      // A drag still in progress (say the screen turned past the breakpoint) must not leave the drawer half-way.
      if (drag.current?.on) {
        side.classList.remove('is-dragging'); side.style.transform = '';
        scrim?.classList.remove('is-dragging'); if (scrim) scrim.style.opacity = '';
      }
      drag.current = null;
      if (entry && history.state?.ptDrawer) {
        // Going back to the page's own entry must not restore that entry's old scroll position
        // (choosing a section scrolls to the top while the menu closes).
        const restore = history.scrollRestoration;
        history.scrollRestoration = 'manual';
        window.addEventListener('popstate', () => { history.scrollRestoration = restore; }, { once: true });
        history.back();
      }
      // Back to the burger, unless the user already moved focus somewhere else on purpose.
      if (!document.activeElement || document.activeElement === document.body || side.contains(document.activeElement)) {
        returnTo?.focus({ preventScroll: true, focusVisible: keyboard.current });
      }
    };
  }, [isOpen, burgerRef]);

  const settle = (dx, close) => {
    if (!sideRef.current) return;
    const side = sideRef.current, scrim = scrimRef.current;
    side.classList.remove('is-dragging');
    scrim?.classList.remove('is-dragging');
    // Clearing the inline values in the same frame as the class change lets CSS
    // transition from where the finger left the drawer, to closed or back to open.
    side.style.transform = '';
    if (scrim) scrim.style.opacity = '';
    if (close) setOpen(false);
    if (dx) { dragged.current = true; setTimeout(() => { dragged.current = false; }, 0); }
  };

  const onPointerDown = (e) => {
    if (!isOpen || (e.pointerType === 'mouse' && e.button !== 0)) return;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, on: false, el: e.currentTarget, pts: [[e.timeStamp, e.clientX]] };
  };
  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.on) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { drag.current = null; return; } // a scroll, not a swipe
      if (dx > -10 || Math.abs(dx) < Math.abs(dy)) return;
      d.on = true;
      try { d.el.setPointerCapture(e.pointerId); } catch { /* synthetic or already released pointer */ }
      sideRef.current.classList.add('is-dragging');
      scrimRef.current?.classList.add('is-dragging');
    }
    d.dx = Math.min(0, dx);
    d.pts.push([e.timeStamp, e.clientX]);
    if (d.pts.length > 6) d.pts.shift();
    const w = sideRef.current.offsetWidth || 1;
    sideRef.current.style.transform = `translate3d(${d.dx}px, 0, 0)`;
    if (scrimRef.current) scrimRef.current.style.opacity = String(Math.max(0, 1 + d.dx / w));
  };
  const onPointerEnd = (e) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    if (!d.on) return;
    if (e.type !== 'pointerup') { settle(d.dx, false); return; }
    const recent = d.pts.filter(([t]) => e.timeStamp - t < 120);
    const [t0, x0] = recent[0] || d.pts[0];
    const v = (e.clientX - x0) / Math.max(1, e.timeStamp - t0); // px per ms, negative is leftwards
    const w = sideRef.current.offsetWidth || 1;
    settle(d.dx, d.dx < -w * 0.35 || (v < -0.4 && d.dx < -24));
  };
  // A drag that ends over a menu item must not also choose it.
  const onClickCapture = (e) => { if (dragged.current) { e.preventDefault(); e.stopPropagation(); } };

  const gesture = {
    onPointerDown, onPointerMove, onPointerUp: onPointerEnd, onPointerCancel: onPointerEnd,
    onLostPointerCapture: onPointerEnd, onClickCapture,
  };
  return { mobile, isOpen, setOpen, sideRef, scrimRef, gesture };
}

const greeting = (t) => {
  const h = new Date().getHours();
  return t(`portal.dashboard.greeting.${h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}`);
};

function AdminOverview() {
  const { t } = useTranslation();
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState(null);
  useEffect(() => {
    api.adminStats().then(setStats).catch(() => setStats({}));
    api.adminUsers().then(setUsers).catch(() => setUsers([]));
  }, []);
  return (
    <>
      <div className="pt-stats">
        <Stat label={t('portal.dashboard.overview.customers')} value={stats?.customers} note={stats ? t('portal.dashboard.overview.newThisWeek', { count: stats.newThisWeek }) : ''} />
        <Stat label={t('portal.dashboard.overview.active')} value={stats?.activeThisWeek} note={t('portal.dashboard.overview.activeNote')} />
        <Stat label={t('portal.dashboard.overview.staff')} value={stats?.staff} note={t('portal.dashboard.overview.staffNote')} />
        <Stat label={t('portal.dashboard.overview.waiting')} value={stats?.pending} note={stats ? t('portal.dashboard.overview.approvedNote', { count: stats.approved }) : ''} />
        <Stat label={t('portal.dashboard.overview.unread')} value={stats?.newMessages} note={t('portal.dashboard.overview.unreadNote')} />
        <Stat label={t('portal.dashboard.overview.pendingOrders')} value={stats?.pendingOrders} note={t('portal.dashboard.overview.pendingOrdersNote')} />
      </div>
      <div className="pt-grid">
        <section className="pt-panel pt-panel--wide">
          <header><h3>{t('portal.dashboard.overview.recent')}</h3><span className="pt-chip">{t('portal.dashboard.overview.people', { count: users ? users.length : '…' })}</span></header>
          {users && users.length ? (
            <div className="pt-table pt-table--stack" role="table">
              <div className="pt-tr pt-th" role="row"><span>{t('portal.dashboard.overview.colEmail')}</span><span>{t('portal.dashboard.overview.colRole')}</span><span>{t('portal.dashboard.overview.colJoined')}</span><span>{t('portal.dashboard.overview.colLast')}</span></div>
              {users.map((u) => (
                <div className="pt-tr" role="row" key={u.id}>
                  <span className="pt-td-main">{u.email}</span>
                  <span data-label={t('portal.dashboard.overview.colRole')}><i className={`pt-role pt-role--${u.role === 'admin' ? 'admin' : u.status}`}>{u.role === 'admin' ? t('portal.dashboard.shell.roleStaff') : statusLabel(t, u.status)}</i></span>
                  <span data-label={t('portal.dashboard.overview.colJoined')}>{fmtDate(u.created_at)}</span>
                  <span data-label={t('portal.dashboard.overview.colLast')}>{fmtDate(u.last_login_at)}</span>
                </div>
              ))}
            </div>
          ) : (
            <Empty icon="customers" title={users ? t('portal.dashboard.overview.noOne') : t('portal.dashboard.common.loading')} text={t('portal.dashboard.overview.noOneText')} />
          )}
        </section>
        <section className="pt-panel">
          <header><h3>{t('portal.dashboard.overview.pipeline')}</h3><span className="pt-chip pt-chip--soon">{t('portal.dashboard.overview.nextUp')}</span></header>
          <Empty icon="wholesale" title={t('portal.dashboard.overview.trackTitle')} text={t('portal.dashboard.overview.trackText')} />
        </section>
      </div>
    </>
  );
}

// Account status (new, pending, approved, rejected) and KYC document kinds, as labels in the portal language.
const STATUS_KEYS = ['new', 'pending', 'approved', 'rejected'];
const statusLabel = (t, s) => (STATUS_KEYS.includes(s) ? t(`portal.dashboard.status.${s}`) : undefined);
const DOC_KEYS = ['photo_id', 'passport', 'registration', 'address_proof', 'vat_certificate'];
const docLabel = (t, k) => (DOC_KEYS.includes(k) ? t(`portal.dashboard.docs.${k}`) : undefined);

// ───────────── customer: account and signed terms ─────────────
function MyAccount({ me }) {
  const { t } = useTranslation();
  const [terms, setTerms] = useState(null);
  useEffect(() => { api.terms().then(setTerms).catch(() => setTerms({ agreements: [] })); }, []);
  return (
    <section className="pt-panel">
      <header><h3>{t('portal.dashboard.account.title')}</h3></header>
      <dl className="pt-summary">
        <div><dt>{t('portal.dashboard.account.company')}</dt><dd>{terms?.company || '…'}</dd></div>
        <div><dt>{t('portal.dashboard.account.signedInAs')}</dt><dd>{me.email}</dd></div>
      </dl>
      <div className="pt-kyc">
        <h4>{t('portal.dashboard.account.terms')}</h4>
        {!terms ? <p className="pt-muted">{t('portal.dashboard.common.loading')}</p> : terms.agreements.length ? (
          <ul>
            {terms.agreements.map((g) => (
              <li key={g.id}><b>{t('portal.dashboard.account.version', { v: g.terms_version })}</b>
                <span>{t('portal.dashboard.account.signedBy', { name: g.signer_name, date: fmtDate(g.signed_at) })}</span>
                <a href={docUrl.agreement(g.id)} target="_blank" rel="noreferrer">{t('portal.dashboard.account.viewPdf')}</a></li>
            ))}
          </ul>
        ) : <p className="pt-muted">{t('portal.dashboard.account.noTerms')}</p>}
        <p className="pt-muted">{t('portal.dashboard.account.change')}</p>
      </div>
    </section>
  );
}

function Applications() {
  const { t } = useTranslation();
  const [filter, setFilter] = useState('pending');
  const [q, setQ] = useState('');
  const [panel, setPanel] = useState(null); // 'add' | 'invite'
  const [flash, setFlash] = useState('');
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = (f = filter) => { setRows(null); api.applications(f).then(setRows).catch((e) => { setRows([]); setError(e.message); }); };
  useEffect(() => { load(filter); }, [filter]); // eslint-disable-line react-hooks/exhaustive-deps

  async function decide(id, decision) {
    setBusy(true); setError('');
    try { await api.review(id, decision, note); setOpen(null); setNote(''); load(); }
    catch (e) { setError(e.message); }
    setBusy(false);
  }

  const shownApps = (rows || []).filter((a) => matches(a, q));
  const done = (msg) => { setPanel(null); setFlash(msg); if (filter === 'approved') load(); else setFilter(panel === 'add' ? 'approved' : filter); };
  const c = (k) => t(`portal.dashboard.apps.csv.${k}`);
  const exportCsv = () => saveCsv('customers', [
    [c('company'), (a) => a.company_name], [c('contact'), (a) => a.contact_name], [c('email'), (a) => a.email], [c('phone'), (a) => a.phone],
    [c('businessType'), (a) => a.business_type], [c('vat'), (a) => a.vat_number], [c('companyNo'), (a) => a.company_number],
    [c('sdi'), (a) => a.sdi_code], [c('address'), (a) => a.address], [c('postcode'), (a) => a.postcode], [c('city'), (a) => a.city],
    [c('country'), (a) => a.country], [c('status'), (a) => statusLabel(t, a.status) || a.status], [c('applied'), (a) => csvDate(a.submitted_at)],
    [c('reviewedBy'), (a) => a.reviewed_by], [c('termsSigned'), (a) => (a.terms_version ? c('yes') : c('no'))],
  ], shownApps);

  return (
    <>
    {panel && (
      <section className="pt-panel pt-panel--edit">
        <header><h3>{panel === 'add' ? t('portal.dashboard.apps.addTitle') : t('portal.dashboard.apps.inviteTitle')}</h3></header>
        {panel === 'add' ? <CustomerForm onDone={done} onCancel={() => setPanel(null)} /> : <InviteForm onDone={done} onCancel={() => setPanel(null)} />}
      </section>
    )}
    <section className="pt-panel">
      <ListToolbar q={q} onQ={setQ} placeholder={t('portal.dashboard.apps.search')} filter={filter} onFilter={setFilter}
        filters={['pending', 'approved', 'rejected', 'all'].map((f) => [f, f === 'all' ? t('portal.dashboard.common.all') : statusLabel(t, f)])}>
        <button className="btn btn--small" onClick={() => { setPanel('add'); setFlash(''); }} aria-label={t('portal.dashboard.apps.add')} title={t('portal.dashboard.apps.add')}><Icon name="userplus" /><span className="pt-btnlabel">{t('portal.dashboard.apps.add')}</span></button>
        <button className="btn btn--small btn--ghost" onClick={() => { setPanel('invite'); setFlash(''); }} aria-label={t('portal.dashboard.apps.inviteAria')} title={t('portal.dashboard.apps.inviteAria')}><Icon name="mail" /><span className="pt-btnlabel">{t('portal.dashboard.apps.invite')}</span></button>
        <button className="btn btn--small btn--ghost" disabled={!shownApps.length} onClick={exportCsv} aria-label={t('portal.dashboard.common.exportCsv')} title={t('portal.dashboard.common.exportCsv')}><Icon name="download" /><span className="pt-btnlabel">{t('portal.dashboard.common.export')}</span></button>
      </ListToolbar>
      {flash && <p className="pt-flash" role="status"><Icon name="check" /> {flash}</p>}
      {error && <p className="pt-error">{error}</p>}
      {!rows ? <Empty icon="customers" title={t('portal.dashboard.common.loading')} text="" /> : !rows.length ? (
        <Empty icon="customers" title={filter === 'pending' ? t('portal.dashboard.apps.nothingWaiting') : t('portal.dashboard.apps.noneHere')}
          text={filter === 'pending' ? t('portal.dashboard.apps.pendingText') : t('portal.dashboard.apps.noneText')} />
      ) : !shownApps.length ? (
        <Empty icon="customers" title={t('portal.dashboard.common.nothingMatches')} text={t('portal.dashboard.apps.tryAgain')} />
      ) : (
        <div className="pt-apps">
          {shownApps.map((a) => (
            <article key={a.user_id} className={`pt-app-row ${open === a.user_id ? 'is-open' : ''}`}>
              <button className="pt-app-row__head" onClick={() => { setOpen(open === a.user_id ? null : a.user_id); setNote(a.review_note || ''); }}>
                <div>
                  <strong>{a.company_name}</strong>
                  <span>{a.contact_name} · {a.email}</span>
                </div>
                <span className="pt-app-row__meta"><span>{a.business_type}</span><span>{a.city}</span></span>
                <i className={`pt-role pt-role--${a.status}`}>{statusLabel(t, a.status)}</i>
              </button>
              {open === a.user_id && (
                <div className="pt-app-row__body">
                  <dl className="pt-summary pt-summary--3">
                    <div><dt>{t('portal.dashboard.apps.phone')}</dt><dd><a href={`tel:${a.phone}`}>{a.phone}</a></dd></div>
                    <div><dt>{t('portal.dashboard.common.email')}</dt><dd><a href={mailHref(a.email)}>{a.email}</a></dd></div>
                    <div><dt>{t('portal.dashboard.apps.signedInWith')}</dt><dd>{{ google: 'Google', email: t('portal.dashboard.apps.providerEmail'), dev: t('portal.dashboard.apps.providerDev') }[a.auth_provider] || t('portal.dashboard.apps.providerUnknown')}</dd></div>
                    <div><dt>{t('portal.dashboard.apps.registeredAs')}</dt><dd>{a.form_label}{a.country && a.country !== 'Italy' ? ` (${a.country})` : ''}</dd></div>
                    <div><dt>{t('portal.dashboard.apps.personOrdering')}</dt><dd>{a.contact_name}{a.job_title ? `, ${a.job_title}` : ''}</dd></div>
                    {a.company_number && <div><dt>{t('portal.dashboard.apps.registrationNo')}</dt><dd>{a.company_number}</dd></div>}
                    <div><dt>{a.country === 'Italy' ? t('portal.dashboard.apps.partitaIva') : t('portal.dashboard.apps.vat')}</dt><dd>{a.vat_number ? (a.business_form === 'overseas' ? a.vat_number
                      : <a href="https://ec.europa.eu/taxation_customs/vies/" target="_blank" rel="noreferrer" title={t('portal.dashboard.apps.checkVies')}>{a.vat_number} ↗</a>) : t('portal.dashboard.common.notGiven')}</dd></div>
                    {a.sdi_code && <div><dt>{a.sdi_code.includes('@') ? t('portal.dashboard.apps.pec') : t('portal.dashboard.apps.sdi')}</dt><dd>{a.sdi_code}</dd></div>}
                    <div><dt>{t('portal.dashboard.apps.website')}</dt><dd>{a.website || t('portal.dashboard.common.notGiven')}</dd></div>
                    <div className="is-wide"><dt>{t('portal.dashboard.apps.address')}</dt><dd>{a.address}, {a.city}, {a.postcode}</dd></div>
                    <div><dt>{t('portal.dashboard.apps.volume')}</dt><dd>{a.monthly_volume || t('portal.dashboard.common.notGiven')}</dd></div>
                    <div className="is-full"><dt>{t('portal.dashboard.apps.interests')}</dt><dd>{a.interests || t('portal.dashboard.common.notGiven')}</dd></div>
                    {a.message && <div className="is-full"><dt>{t('portal.dashboard.common.message')}</dt><dd>{a.message}</dd></div>}
                    <div className="is-full"><dt>{t('portal.dashboard.apps.submitted')}</dt><dd>{fmtDate(a.submitted_at)}{a.declared_at ? t('portal.dashboard.apps.declared') : ''}{a.reviewed_at ? t('portal.dashboard.apps.reviewed', { date: fmtDate(a.reviewed_at), by: a.reviewed_by }) : ''}</dd></div>
                  </dl>
                  <div className="pt-kyc">
                    {a.business_form !== 'overseas' && <>
                      <h4>{t('portal.dashboard.apps.viesTitle')}</h4>
                      {a.register?.vies === false ? (
                        <ul>
                          <li><b>{a.register.number}</b>
                            <span className="is-missing">{t('portal.dashboard.apps.notOnVies')}<a href="https://telematici.agenziaentrate.gov.it/VerificaPIVA/Scegli.do?parameter=verificaPiva" target="_blank" rel="noreferrer">{t('portal.dashboard.apps.notOnViesLink')}</a></span></li>
                          <li><b>{t('portal.dashboard.apps.companyName')}</b><span>{t('portal.dashboard.apps.asTyped', { name: a.company_name })}</span></li>
                          <li><b>{t('portal.dashboard.apps.personOrdering')}</b>
                            <span className="is-missing">{t('portal.dashboard.apps.checkAuthority', { name: a.contact_name, title: a.job_title })}</span></li>
                          <li><b>{t('portal.dashboard.apps.checked')}</b><small>{fmtDate(a.register.checked_at)} · {a.register.source}</small></li>
                        </ul>
                      ) : a.register ? (
                        <ul>
                          <li><b>{a.register.name || a.register.number}</b><span>{t('portal.dashboard.apps.vatValid', { number: a.register.number })}</span></li>
                          {(a.register.address?.line1 || a.register.address?.city) && <li><b>{t('portal.dashboard.apps.registeredAddress')}</b><span>{[a.register.address.line1, a.register.address.line2, a.register.address.postcode, a.register.address.city, a.register.address.province].filter(Boolean).join(', ')}</span></li>}
                          <li><b>{t('portal.dashboard.apps.personOrdering')}</b>
                            <span className="is-missing">{t('portal.dashboard.apps.noDirectors', { name: a.contact_name, title: a.job_title })}</span></li>
                          <li><b>{t('portal.dashboard.apps.checked')}</b><small>{fmtDate(a.register.checked_at)} · {a.register.source}</small></li>
                        </ul>
                      ) : <p className="is-missing">{t('portal.dashboard.apps.viesDown')}</p>}
                    </>}
                    <h4>{t('portal.dashboard.apps.documents')}</h4>
                    {a.documents.length ? (
                      <ul>
                        {a.documents.map((d) => (
                          <li key={d.id}><b>{docLabel(t, d.kind) || d.kind}</b>
                            <a href={docUrl.kyc(d.id)} target="_blank" rel="noreferrer">{d.filename} ↗</a>
                            <small>{fmtDate(d.uploaded_at)}</small></li>
                        ))}
                      </ul>
                    ) : <p className="pt-muted">{t('portal.dashboard.apps.noDocs')}</p>}
                    {a.missing.length > 0 && <p className="is-missing">{t('portal.dashboard.apps.missing', { list: a.missing.join(', ') })}</p>}
                    <h4>{t('portal.dashboard.apps.terms')}</h4>
                    {a.agreement
                      ? <p>{t('portal.dashboard.apps.termsSigned', { name: a.agreement.signer_name, title: a.agreement.signer_title, date: fmtDate(a.agreement.signed_at), v: a.agreement.terms_version })}{' '}
                          <a href={docUrl.agreement(a.agreement.id)} target="_blank" rel="noreferrer">{t('portal.dashboard.apps.viewSigned')}</a></p>
                      : <p className="pt-muted">{a.status === 'approved' ? t('portal.dashboard.apps.notSignedYet') : t('portal.dashboard.apps.signedAfter')}</p>}
                  </div>
                  <label className="pt-field">
                    <span>{t('portal.dashboard.apps.noteLabel')}</span>
                    <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder={t('portal.dashboard.apps.optional')} />
                  </label>
                  <div className="pt-actions">
                    {a.status !== 'approved' && (
                      <button className="btn btn--small" disabled={busy} onClick={() => decide(a.user_id, 'approved')}><Icon name="check" /> {t('portal.dashboard.apps.approve')}</button>
                    )}
                    {a.status !== 'rejected' && (
                      <button className="btn btn--small btn--ghost" disabled={busy} onClick={() => decide(a.user_id, 'rejected')}><Icon name="x" /> {t('portal.dashboard.apps.decline')}</button>
                    )}
                  </div>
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

// ───────────── staff: website quote requests ─────────────

function Messages({ onCount }) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState('inbox');
  const [q, setQ] = useState('');
  const [flash, setFlash] = useState('');
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState(null);
  const [error, setError] = useState('');

  const load = (f = filter) => api.messages(f).then(setRows).catch((e) => { setRows([]); setError(e.message); });
  useEffect(() => { setRows(null); setOpen(null); load(filter); }, [filter]); // eslint-disable-line react-hooks/exhaustive-deps

  async function setStatus(m, status) {
    setError('');
    try {
      await api.messageStatus(m.id, status);
      setRows((rs) => rs.map((r) => (r.id === m.id ? { ...r, status } : r))
        .filter((r) => (filter === 'archived' ? r.status === 'archived' : filter === 'new' ? r.status === 'new' || r.id === open : filter === 'inbox' ? r.status !== 'archived' : true)));
      onCount?.();
    } catch (e) { setError(e.message); }
  }

  async function readAll() {
    setError('');
    try {
      const r = await api.readAllMessages();
      setFlash(t('portal.dashboard.messages.markedRead', { count: r.count }));
      setRows(null); await load(); onCount?.();
    } catch (e) { setError(e.message); }
  }
  const exportCsv = () => saveCsv('messages', [
    [t('portal.dashboard.common.received'), (m) => csvDate(m.created_at)], [t('portal.dashboard.messages.name'), (m) => m.name],
    [t('portal.dashboard.common.company'), (m) => m.company], [t('portal.dashboard.common.email'), (m) => m.email],
    [t('portal.dashboard.messages.need'), (m) => m.need], [t('portal.dashboard.common.message'), (m) => m.body], [t('portal.dashboard.messages.status'), (m) => m.status],
  ], (rows || []).filter((m) => matches(m, q)));

  function toggle(m) {
    const next = open === m.id ? null : m.id;
    setOpen(next);
    if (next && m.status === 'new') setStatus(m, 'read');
  }

  const replyLink = (m) => mailHref(m.email, `subject=${encodeURIComponent(t('portal.dashboard.messages.replySubject', { need: m.need.toLowerCase() }))}`
    + `&body=${encodeURIComponent(`${t('portal.dashboard.messages.replyBody', { name: m.name.split(' ')[0] })}\n\n\n\n> ${m.body.split('\n').join('\n> ')}`)}`);

  return (
    <section className="pt-panel">
      <ListToolbar q={q} onQ={setQ} placeholder={t('portal.dashboard.messages.search')} filter={filter} onFilter={setFilter}
        filters={[['inbox', t('portal.dashboard.messages.inbox')], ['new', t('portal.dashboard.messages.unread')], ['archived', t('portal.dashboard.messages.archived')], ['all', t('portal.dashboard.common.all')]]}>
        <button className="btn btn--small btn--ghost" onClick={readAll} disabled={!rows?.some((m) => m.status === 'new')} aria-label={t('portal.dashboard.messages.markAllAria')} title={t('portal.dashboard.messages.markAllAria')}><Icon name="checks" /><span className="pt-btnlabel">{t('portal.dashboard.messages.markAll')}</span></button>
        <button className="btn btn--small btn--ghost" disabled={!rows?.some((m) => matches(m, q))} onClick={exportCsv} aria-label={t('portal.dashboard.common.exportCsv')} title={t('portal.dashboard.common.exportCsv')}><Icon name="download" /><span className="pt-btnlabel">{t('portal.dashboard.common.export')}</span></button>
      </ListToolbar>
      {flash && <p className="pt-flash" role="status"><Icon name="check" /> {flash}</p>}
      {error && <p className="pt-error">{error}</p>}
      {!rows ? <Empty icon="messages" title={t('portal.dashboard.common.loading')} text="" /> : !rows.length ? (
        <Empty icon="messages" title={filter === 'archived' ? t('portal.dashboard.messages.nothingArchived') : t('portal.dashboard.messages.none')}
          text={t('portal.dashboard.messages.emptyText')} />
      ) : !rows.some((m) => matches(m, q)) ? (
        <Empty icon="messages" title={t('portal.dashboard.common.nothingMatches')} text={t('portal.dashboard.messages.tryAgain')} />
      ) : (
        <div className="pt-apps">
          {rows.filter((m) => matches(m, q)).map((m) => (
            <article key={m.id} className={`pt-app-row pt-msg ${open === m.id ? 'is-open' : ''} ${m.status === 'new' ? 'is-new' : ''}`}>
              <button className="pt-app-row__head" onClick={() => toggle(m)} aria-expanded={open === m.id}>
                <div>
                  <strong>{m.status === 'new' && <i className="pt-dot" aria-label={t('portal.dashboard.messages.statusNew')} />}{m.name}{m.company ? ` · ${m.company}` : ''}</strong>
                  <span>{m.body ? m.body.slice(0, 120) : t('portal.dashboard.messages.noMessage')}</span>
                </div>
                <span className="pt-app-row__meta"><span>{m.need}</span><span>{fmtDate(m.created_at)}</span></span>
                <i className={`pt-role pt-role--${m.status === 'new' ? 'pending' : m.status === 'archived' ? 'new' : 'approved'}`}>
                  {{ new: t('portal.dashboard.messages.statusNew'), read: t('portal.dashboard.messages.statusRead'), archived: t('portal.dashboard.messages.statusArchived') }[m.status]}
                </i>
              </button>
              {open === m.id && (
                <div className="pt-app-row__body">
                  <dl className="pt-summary pt-summary--3">
                    <div><dt>{t('portal.dashboard.common.email')}</dt><dd><a href={mailHref(m.email)}>{m.email}</a></dd></div>
                    <div><dt>{t('portal.dashboard.common.company')}</dt><dd>{m.company || t('portal.dashboard.common.notGiven')}</dd></div>
                    <div><dt>{t('portal.dashboard.messages.needs')}</dt><dd>{m.need}</dd></div>
                    <div className="is-full"><dt>{t('portal.dashboard.common.message')}</dt><dd className="pt-msg__body">{m.body || t('portal.dashboard.messages.noMessage')}</dd></div>
                    <div className="is-full"><dt>{t('portal.dashboard.common.received')}</dt><dd>{fmtDate(m.created_at)}{m.handled_by ? t('portal.dashboard.messages.lastUpdated', { by: m.handled_by }) : ''}</dd></div>
                  </dl>
                  <div className="pt-actions">
                    <a className="btn btn--small" href={replyLink(m)}><Icon name="messages" /> {t('portal.dashboard.messages.reply')}</a>
                    {m.status !== 'archived'
                      ? <button className="btn btn--small btn--ghost" onClick={() => setStatus(m, 'archived')}><Icon name="check" /> {t('portal.dashboard.messages.archive')}</button>
                      : <button className="btn btn--small btn--ghost" onClick={() => setStatus(m, 'read')}>{t('portal.dashboard.messages.toInbox')}</button>}
                    {m.status !== 'new' && <button className="btn btn--small btn--ghost" onClick={() => setStatus(m, 'new')}>{t('portal.dashboard.messages.markUnread')}</button>}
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

// "Added to cart" toast. It rises in at the bottom, waits, then flies into the cart: behind the
// sidebar on wide screens, down into the cart bar on phones. Hovering or focusing it holds it.
// Screen readers hear the dashboard's own live region, not this (it remounts for each add, keyed by id).
const TOAST_HOLD = 3200;
const TOAST_FLY = 560;
const prefersReduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function CartToast({ toast, onLand, onOpen }) {
  const { t: tr, i18n } = useTranslation();
  const [phase, setPhase] = useState('in');
  const hold = useRef(0);
  const start = useCallback(() => {
    clearTimeout(hold.current);
    hold.current = setTimeout(() => setPhase('out'), TOAST_HOLD);
  }, []);
  const pause = () => clearTimeout(hold.current);
  useEffect(() => { start(); return () => clearTimeout(hold.current); }, [start]);
  useEffect(() => {
    if (phase !== 'out') return undefined;
    const t = setTimeout(onLand, prefersReduced() ? 250 : TOAST_FLY);
    return () => clearTimeout(t);
  }, [phase, onLand]);
  return createPortal(
    <div className={`pt-toast is-${phase}`} lang={i18n.resolvedLanguage} onMouseEnter={pause} onMouseLeave={start}
      onFocus={pause} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) start(); }}>
      <span className="pt-toast__tick" aria-hidden="true"><Icon name="check" /></span>
      <div className="pt-toast__text">
        <strong>{tr('portal.dashboard.shell.toastAdded')}</strong>
        <span><b>{fmtNum(toast.n)} ×</b> {toast.name}{toast.meta ? ` · ${toast.meta}` : ''}</span>
      </div>
      <button type="button" className="pt-toast__btn" onClick={onOpen} aria-haspopup="dialog">{tr('portal.dashboard.shell.toastView')}</button>
    </div>,
    document.body,
  );
}

function Placeholder({ title, icon }) {
  const { t } = useTranslation();
  return (
    <section className="pt-panel">
      <Empty icon={icon} title={t('portal.dashboard.shell.placeholderTitle', { title })} text={t('portal.dashboard.shell.placeholderText')} />
    </section>
  );
}

// Google profile photo when signed in with Google, else the first letter. Falls back if the photo fails to load.
function Avatar({ picture, letter }) {
  const [broken, setBroken] = useState(false);
  if (!picture || broken) return <span className="pt-avatar">{letter}</span>;
  return <img className="pt-avatar pt-avatar--img" src={picture} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
}

export default function Dashboard({ role }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;
  const [me, setMe] = useState(null);
  const [tab, setTab] = useState('overview');
  const burgerRef = useRef(null);
  useScrollableTabs();
  const { mobile, isOpen: menuOpen, setOpen: setDrawer, sideRef, scrimRef, gesture } = useDrawer(burgerRef);
  const [unread, setUnread] = useState(0);
  const [pending, setPending] = useState(0);
  const [placed, setPlaced] = useState(null);
  // Customer cart: shared by the sidebar button, the catalogue and the cart panel.
  const [cart, setCart] = useCart(role === 'customer' ? me?.email : null);
  const [cartOpen, setCartOpen] = useState(false);
  // phones: stats cards above a list fold away behind a button in the header; the choice carries between pages
  const [figures, setFigures] = useState(false);
  const [toast, setToast] = useState(null);
  const [announce, setAnnounce] = useState('');
  const [before, setBefore] = useState({});
  const [bump, setBump] = useState(0);
  usePruneCart(role === 'customer' && !!me, cart, setCart);
  const units = cartUnits(cart);
  // The sidebar, burger and phone cart bar follow the cart, except while a toast is on its way there.
  const shownUnits = toast ? cartUnits(before) : units;
  const added = (item) => {
    if (!toast) setBefore(cart);
    setToast({ ...item, id: Date.now() });
    const total = units + item.n;
    setAnnounce(t('portal.dashboard.shell.announce', { n: fmtNum(item.n), name: item.name, units: unitsLabel(total) }));
  };
  const landed = useCallback(() => { setToast(null); setBump((b) => b + 1); }, []);
  const closeCart = useCallback(() => setCartOpen(false), []);
  const cartOpener = useRef(null);
  const openCart = useCallback(() => { cartOpener.current = document.activeElement; setToast(null); setDrawer(false); setCartOpen(true); }, [setDrawer]);
  // The page behind the open cart doesn't scroll.
  useEffect(() => {
    if (!cartOpen) return undefined;
    document.documentElement.classList.add('pt-cart-lock');
    return () => document.documentElement.classList.remove('pt-cart-lock');
  }, [cartOpen]);
  const refreshCount = () => {
    if (role === 'admin') api.adminStats().then((s) => { setUnread(s.newMessages || 0); setPending(s.pendingOrders || 0); }).catch(() => {});
  };
  useEffect(refreshCount, [role]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    document.title = t(role === 'admin' ? 'portal.dashboard.shell.docTitleAdmin' : 'portal.dashboard.shell.docTitleCustomer');
  }, [role, lang, t]);
  useEffect(() => {
    api.me()
      .then((user) => {
        const home = user.home || panelFor(user.role, user.status);
        // Customers only reach /account once approved; everyone else goes to their own page.
        if (home !== (role === 'admin' ? '/admin' : '/account')) location.replace(home);
        else setMe(user);
      })
      .catch(() => location.replace('/login'));
  }, [role]);

  const signOut = async () => {
    try { await api.logout(); } finally { location.assign('/login'); }
  };

  // Choosing a section closes the menu and starts the new section at the top.
  const go = useCallback((key) => {
    setTab(key);
    setDrawer(false);
    setCartOpen(false);
    if (window.scrollY > 0) window.scrollTo({ top: 0 });
  }, [setDrawer]);

  if (!me) return <div className="pt-boot"><LogoMark className="pt-boot__mark" /></div>;

  const items = NAV[role];
  const current = items.find(([k]) => k === tab) || items[0];
  // pages with stats cards above a list (not the overviews, where the figures are the content)
  const foldsStats = tab === 'invoices' || (tab === 'wholesale' && role === 'admin');
  const firstName = (me.name || me.email.split('@')[0]).split(/[ .]/)[0];

  return (
    <div className={`pt-app ${menuOpen ? 'menu-open' : ''}`} lang={lang}>
      <aside id="pt-drawer" className="pt-side" ref={sideRef} aria-label={t('portal.dashboard.shell.menu')}
        inert={(mobile && !menuOpen) || cartOpen}
        {...(menuOpen ? { role: 'dialog', 'aria-modal': true } : {})}
        {...gesture}>
        <div className="pt-side__head">
          <a className="logo" href="/" aria-label={t('portal.dashboard.shell.home')}>
            <LogoMark />
            <span className="logo__text"><small>{role === 'admin' ? t('portal.dashboard.shell.logoAdmin') : t('portal.dashboard.shell.logoCustomer')}</small></span>
          </a>
          <button type="button" className="pt-iconbtn pt-side__close" onClick={() => setDrawer(false)} aria-label={t('portal.dashboard.shell.closeMenu')}><Icon name="x" /></button>
        </div>
        <nav className="pt-nav" aria-label={role === 'admin' ? t('portal.dashboard.shell.navAdmin') : t('portal.dashboard.shell.navCustomer')}>
          {items.map(([key, label]) => (
            <button key={key} className={key === tab ? 'is-active' : ''} aria-current={key === tab ? 'page' : undefined} onClick={() => go(key)}>
              <Icon name={key} /> {t(`portal.dashboard.nav.${label}`)}
              {key === 'messages' && unread > 0 && <b className="pt-badge" aria-label={t('portal.dashboard.shell.unreadBadge', { count: unread })}>{unread}</b>}
              {key === 'shipments' && role === 'admin' && pending > 0 && <b className="pt-badge" aria-label={t('portal.dashboard.shell.pendingBadge', { count: pending })}>{pending}</b>}
            </button>
          ))}
        </nav>
        {role === 'customer' && (
          <button type="button" className={`pt-sidecart ${shownUnits ? 'has-items' : ''}`} onClick={openCart} aria-haspopup="dialog"
            aria-label={units ? t('portal.dashboard.shell.cartAria', { units: unitsLabel(units) }) : t('portal.dashboard.shell.cartAriaEmpty')}>
            <span className="pt-sidecart__ico" key={`i${bump}`}><Icon name="cart" /></span>
            <span className="pt-sidecart__label">{t('portal.dashboard.shell.cart')}<small>{shownUnits ? unitsLabel(shownUnits) : t('portal.dashboard.shell.cartEmpty')}</small></span>
            {shownUnits > 0 && <b className="pt-sidecart__count" key={`c${bump}`}>{shownUnits > 999 ? '999+' : shownUnits}</b>}
          </button>
        )}
        <div className="pt-me">
          <Avatar picture={me.picture} letter={firstName.slice(0, 1).toUpperCase()} />
          <div><strong>{me.name || firstName}</strong><small>{me.email}</small></div>
          <button className="pt-iconbtn" onClick={signOut} aria-label={t('portal.dashboard.shell.signOut')} title={t('portal.dashboard.shell.signOut')}><Icon name="logout" /></button>
        </div>
      </aside>
      <div className="pt-scrim" ref={scrimRef} aria-hidden="true" onClick={() => setDrawer(false)} {...gesture} />

      <main className="pt-main" inert={menuOpen || cartOpen}>
        <header className="pt-top">
          <button ref={burgerRef} type="button" className="pt-burger" onClick={() => setDrawer(true)}
            aria-label={role === 'customer' && units ? t('portal.dashboard.shell.openMenuCart', { units: unitsLabel(units) }) : t('portal.dashboard.shell.openMenu')}
            aria-expanded={menuOpen} aria-controls="pt-drawer"><i /><i />
            {role === 'customer' && shownUnits > 0 && <b className="pt-burger__count" key={`b${bump}`} aria-hidden="true">{shownUnits > 99 ? '99+' : shownUnits}</b>}
          </button>
          <div>
            <p className="pt-top__eyebrow">{greeting(t)}, {firstName}</p>
            <h1>{t(`portal.dashboard.nav.${current[1]}`)}</h1>
          </div>
          <span className="pt-top__lang"><LangSwitch /></span>
          <span className={`pt-role pt-role--${role === 'admin' ? 'admin' : 'approved'}`}>{role === 'admin' ? t('portal.dashboard.shell.roleStaff') : t('portal.dashboard.shell.roleTrade')}</span>
          {foldsStats && (
            <button type="button" className={`pt-statsbtn${figures ? ' is-on' : ''}`} onClick={() => setFigures((f) => !f)} aria-pressed={figures}
              aria-label={figures ? t('portal.dashboard.shell.hideFigures') : t('portal.dashboard.shell.showFigures')} title={figures ? t('portal.dashboard.shell.hideFigures') : t('portal.dashboard.shell.showFigures')}><Icon name="stats" /></button>
          )}
        </header>
        <div className={`pt-content${foldsStats ? ' has-fold' : ''}${foldsStats && figures ? ' show-stats' : ''}`} key={tab}>
          {tab === 'overview' ? (role === 'admin' ? <AdminOverview /> : <CustomerOverview go={go} />)
            : tab === 'customers' ? <Applications />
            : tab === 'messages' ? <Messages onCount={refreshCount} />
            : tab === 'wholesale' ? <Wholesale />
            : tab === 'shipments' && role === 'admin' ? <AdminOrders onCount={refreshCount} />
            : tab === 'products' ? <Catalogue cart={cart} barCart={toast ? before : null} setCart={setCart} onAdded={added} onOpenCart={openCart} cartOpen={cartOpen} />
            : tab === 'orders' ? <MyOrders justPlaced={placed} />
            : tab === 'invoices' ? (role === 'admin' ? <AdminInvoices /> : <MyInvoices />)
            : tab === 'todo' && role === 'admin' ? <Outreach me={me} />
            : tab === 'settings' && role === 'admin' ? <AdminSettings />
            : tab === 'settings' && role === 'customer' ? <MyAccount me={me} />
            : <Placeholder title={t(`portal.dashboard.nav.${current[1]}`)} icon={current[0]} />}
        </div>
      </main>

      {role === 'customer' && (
        <>
          <p className="pt-sr" aria-live="polite" aria-atomic="true" lang={lang}>{announce}</p>
          {toast && <CartToast key={toast.id} toast={toast} onLand={landed} onOpen={openCart} />}
          <CartDrawer open={cartOpen} onClose={closeCart} cart={cart} setCart={setCart} returnFocus={cartOpener}
            onBrowse={tab === 'products' ? null : () => go('products')}
            onOrdered={(o) => { setPlaced(o); go('orders'); }} />
        </>
      )}
    </div>
  );
}
