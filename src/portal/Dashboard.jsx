import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import LogoMark from '../LogoMark.jsx';
import { api, docUrl, panelFor } from './api.js';
import { Empty, Icon, ListToolbar, Stat, csvDate, fmtDate, mailHref, matches, saveCsv, useScrollableTabs } from './ui.jsx';
import { CustomerForm, InviteForm } from './StaffForms.jsx';
import Wholesale from './Wholesale.jsx';
import AdminOrders from './AdminOrders.jsx';
import { CustomerOverview, Catalogue, CartDrawer, MyOrders, MyInvoices, useCart, usePruneCart, cartUnits } from './Shop.jsx';
import AdminInvoices from './AdminInvoices.jsx';
import AdminSettings from './AdminSettings.jsx';
import Outreach from './Outreach.jsx';
import './portal.css';

const NAV = {
  admin: [
    ['overview', 'Overview'],
    ['messages', 'Messages'],
    ['customers', 'Customers'],
    ['wholesale', 'Wholesale'],
    ['shipments', 'Shipments'],
    ['invoices', 'Invoices'],
    ['todo', 'To do'],
    ['settings', 'Settings'],
  ],
  customer: [
    ['overview', 'Overview'],
    ['products', 'Products'],
    ['shipments', 'Shipments'],
    ['orders', 'Orders'],
    ['invoices', 'Invoices'],
    ['settings', 'Account'],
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

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
};

function AdminOverview() {
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState(null);
  useEffect(() => {
    api.adminStats().then(setStats).catch(() => setStats({}));
    api.adminUsers().then(setUsers).catch(() => setUsers([]));
  }, []);
  return (
    <>
      <div className="pt-stats">
        <Stat label="Customers" value={stats?.customers} note={stats ? `${stats.newThisWeek} new this week` : ''} />
        <Stat label="Active this week" value={stats?.activeThisWeek} note="Signed in, last 7 days" />
        <Stat label="Staff accounts" value={stats?.staff} note="Verified via Google" />
        <Stat label="Waiting for approval" value={stats?.pending} note={stats ? `${stats.approved} approved trade accounts` : ''} />
        <Stat label="Unread messages" value={stats?.newMessages} note="Quote requests from the website" />
        <Stat label="Pending orders" value={stats?.pendingOrders} note="Pre-orders waiting in Shipments" />
      </div>
      <div className="pt-grid">
        <section className="pt-panel pt-panel--wide">
          <header><h3>Recent sign-ins</h3><span className="pt-chip">{users ? users.length : '…'} people</span></header>
          {users && users.length ? (
            <div className="pt-table pt-table--stack" role="table">
              <div className="pt-tr pt-th" role="row"><span>Email</span><span>Role</span><span>Joined</span><span>Last sign-in</span></div>
              {users.map((u) => (
                <div className="pt-tr" role="row" key={u.id}>
                  <span className="pt-td-main">{u.email}</span>
                  <span data-label="Role"><i className={`pt-role pt-role--${u.role === 'admin' ? 'admin' : u.status}`}>{u.role === 'admin' ? 'Staff' : STATUS_LABEL[u.status]}</i></span>
                  <span data-label="Joined">{fmtDate(u.created_at)}</span>
                  <span data-label="Last sign-in">{fmtDate(u.last_login_at)}</span>
                </div>
              ))}
            </div>
          ) : (
            <Empty icon="customers" title={users ? 'No one yet' : 'Loading…'} text="Customers appear here after their first sign-in." />
          )}
        </section>
        <section className="pt-panel">
          <header><h3>Wholesale pipeline</h3><span className="pt-chip pt-chip--soon">Next up</span></header>
          <Empty icon="wholesale" title="Track suppliers here" text="Distributor contacts, trade account status and follow-ups will live in this panel." />
        </section>
      </div>
    </>
  );
}

const STATUS_LABEL = { new: 'No details yet', pending: 'Pending', approved: 'Approved', rejected: 'Declined' };

const DOC_LABEL = {
  photo_id: 'Photo ID', passport: 'Passport or ID card', registration: 'Company register extract (Visura)',
  address_proof: 'Proof of address', vat_certificate: 'VAT or tax certificate',
};

// ───────────── customer: account and signed terms ─────────────
function MyAccount({ me }) {
  const [t, setT] = useState(null);
  useEffect(() => { api.terms().then(setT).catch(() => setT({ agreements: [] })); }, []);
  return (
    <section className="pt-panel">
      <header><h3>Your account</h3></header>
      <dl className="pt-summary">
        <div><dt>Company</dt><dd>{t?.company || '…'}</dd></div>
        <div><dt>Signed in as</dt><dd>{me.email}</dd></div>
      </dl>
      <div className="pt-kyc">
        <h4>Wholesale terms</h4>
        {!t ? <p className="pt-muted">Loading…</p> : t.agreements.length ? (
          <ul>
            {t.agreements.map((g) => (
              <li key={g.id}><b>Version {g.terms_version}</b>
                <span>Signed by {g.signer_name} on {fmtDate(g.signed_at)}</span>
                <a href={docUrl.agreement(g.id)} target="_blank" rel="noreferrer">View or save as PDF ↗</a></li>
            ))}
          </ul>
        ) : <p className="pt-muted">No signed terms on file.</p>}
        <p className="pt-muted">To change your company details or bank details, email b2b@yott4.com.</p>
      </div>
    </section>
  );
}

function Applications() {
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
  const exportCsv = () => saveCsv('customers', [
    ['Company', (a) => a.company_name], ['Contact', (a) => a.contact_name], ['Email', (a) => a.email], ['Phone', (a) => a.phone],
    ['Business type', (a) => a.business_type], ['Partita IVA / VAT', (a) => a.vat_number], ['Codice fiscale / company no.', (a) => a.company_number],
    ['SDI / PEC', (a) => a.sdi_code], ['Address', (a) => a.address], ['Postcode', (a) => a.postcode], ['City', (a) => a.city],
    ['Country', (a) => a.country], ['Status', (a) => STATUS_LABEL[a.status] || a.status], ['Applied', (a) => csvDate(a.submitted_at)],
    ['Reviewed by', (a) => a.reviewed_by], ['Terms signed', (a) => (a.terms_version ? 'yes' : 'no')],
  ], shownApps);

  return (
    <>
    {panel && (
      <section className="pt-panel pt-panel--edit">
        <header><h3>{panel === 'add' ? 'Add a customer' : 'Invite a customer'}</h3></header>
        {panel === 'add' ? <CustomerForm onDone={done} onCancel={() => setPanel(null)} /> : <InviteForm onDone={done} onCancel={() => setPanel(null)} />}
      </section>
    )}
    <section className="pt-panel">
      <ListToolbar q={q} onQ={setQ} placeholder="Search company, name, email, VAT number" filter={filter} onFilter={setFilter}
        filters={['pending', 'approved', 'rejected', 'all'].map((f) => [f, f === 'all' ? 'All' : STATUS_LABEL[f]])}>
        <button className="btn btn--small" onClick={() => { setPanel('add'); setFlash(''); }} aria-label="Add customer" title="Add customer"><Icon name="userplus" /><span className="pt-btnlabel">Add customer</span></button>
        <button className="btn btn--small btn--ghost" onClick={() => { setPanel('invite'); setFlash(''); }} aria-label="Invite customer" title="Invite customer"><Icon name="mail" /><span className="pt-btnlabel">Invite</span></button>
        <button className="btn btn--small btn--ghost" disabled={!shownApps.length} onClick={exportCsv} aria-label="Export to CSV" title="Export to CSV"><Icon name="download" /><span className="pt-btnlabel">Export</span></button>
      </ListToolbar>
      {flash && <p className="pt-flash" role="status"><Icon name="check" /> {flash}</p>}
      {error && <p className="pt-error">{error}</p>}
      {!rows ? <Empty icon="customers" title="Loading…" text="" /> : !rows.length ? (
        <Empty icon="customers" title={filter === 'pending' ? 'Nothing waiting' : 'None here'}
          text={filter === 'pending' ? 'New applications appear here, and we email b2b@ when one arrives.' : 'No applications with this status yet.'} />
      ) : !shownApps.length ? (
        <Empty icon="customers" title="Nothing matches" text="Try another search or status." />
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
                <i className={`pt-role pt-role--${a.status}`}>{STATUS_LABEL[a.status]}</i>
              </button>
              {open === a.user_id && (
                <div className="pt-app-row__body">
                  <dl className="pt-summary pt-summary--3">
                    <div><dt>Phone</dt><dd><a href={`tel:${a.phone}`}>{a.phone}</a></dd></div>
                    <div><dt>Email</dt><dd><a href={mailHref(a.email)}>{a.email}</a></dd></div>
                    <div><dt>Signed in with</dt><dd>{{ google: 'Google', email: 'Email code', dev: 'Dev sign-in' }[a.auth_provider] || 'Unknown'}</dd></div>
                    <div><dt>Registered as</dt><dd>{a.form_label}{a.country && a.country !== 'Italy' ? ` (${a.country})` : ''}</dd></div>
                    <div><dt>Person ordering</dt><dd>{a.contact_name}{a.job_title ? `, ${a.job_title}` : ''}</dd></div>
                    {a.company_number && <div><dt>Registration no.</dt><dd>{a.company_number}</dd></div>}
                    <div><dt>{a.country === 'Italy' ? 'Partita IVA' : 'VAT'}</dt><dd>{a.vat_number ? (a.business_form === 'overseas' ? a.vat_number
                      : <a href="https://ec.europa.eu/taxation_customs/vies/" target="_blank" rel="noreferrer" title="Check it on EU VIES">{a.vat_number} ↗</a>) : 'Not given'}</dd></div>
                    {a.sdi_code && <div><dt>{a.sdi_code.includes('@') ? 'PEC (e-invoices)' : 'SDI code'}</dt><dd>{a.sdi_code}</dd></div>}
                    <div><dt>Website</dt><dd>{a.website || 'Not given'}</dd></div>
                    <div className="is-wide"><dt>Address</dt><dd>{a.address}, {a.city}, {a.postcode}</dd></div>
                    <div><dt>Volume</dt><dd>{a.monthly_volume || 'Not given'}</dd></div>
                    <div className="is-full"><dt>Interested in</dt><dd>{a.interests || 'Not given'}</dd></div>
                    {a.message && <div className="is-full"><dt>Message</dt><dd>{a.message}</dd></div>}
                    <div className="is-full"><dt>Submitted</dt><dd>{fmtDate(a.submitted_at)}{a.declared_at ? ' · declaration confirmed' : ''}{a.reviewed_at ? ` · reviewed ${fmtDate(a.reviewed_at)} by ${a.reviewed_by}` : ''}</dd></div>
                  </dl>
                  <div className="pt-kyc">
                    {a.business_form !== 'overseas' && <>
                      <h4>EU VIES check</h4>
                      {a.register?.vies === false ? (
                        <ul>
                          <li><b>{a.register.number}</b>
                            <span className="is-missing">Not on VIES: check the Partita IVA on the <a href="https://telematici.agenziaentrate.gov.it/VerificaPIVA/Scegli.do?parameter=verificaPiva" target="_blank" rel="noreferrer">Agenzia delle Entrate service ↗</a></span></li>
                          <li><b>Company name</b><span>{a.company_name} (as typed by the customer)</span></li>
                          <li><b>Person ordering</b>
                            <span className="is-missing">{a.contact_name}, {a.job_title}: check their authority on the Visura camerale.</span></li>
                          <li><b>Checked</b><small>{fmtDate(a.register.checked_at)} · {a.register.source}</small></li>
                        </ul>
                      ) : a.register ? (
                        <ul>
                          <li><b>{a.register.name || a.register.number}</b><span>VAT number {a.register.number} valid for EU trade</span></li>
                          {(a.register.address?.line1 || a.register.address?.city) && <li><b>Registered address</b><span>{[a.register.address.line1, a.register.address.line2, a.register.address.postcode, a.register.address.city, a.register.address.province].filter(Boolean).join(', ')}</span></li>}
                          <li><b>Person ordering</b>
                            <span className="is-missing">{a.contact_name}, {a.job_title}: VIES doesn't list directors. Check their authority on the Visura camerale.</span></li>
                          <li><b>Checked</b><small>{fmtDate(a.register.checked_at)} · {a.register.source}</small></li>
                        </ul>
                      ) : <p className="is-missing">Not checked automatically (VIES was down). Open the VIES link above to check the number.</p>}
                    </>}
                    <h4>Documents</h4>
                    {a.documents.length ? (
                      <ul>
                        {a.documents.map((d) => (
                          <li key={d.id}><b>{DOC_LABEL[d.kind] || d.kind}</b>
                            <a href={docUrl.kyc(d.id)} target="_blank" rel="noreferrer">{d.filename} ↗</a>
                            <small>{fmtDate(d.uploaded_at)}</small></li>
                        ))}
                      </ul>
                    ) : <p className="pt-muted">No documents uploaded.</p>}
                    {a.missing.length > 0 && <p className="is-missing">Missing: {a.missing.join(', ')}</p>}
                    <h4>Wholesale terms</h4>
                    {a.agreement
                      ? <p>Signed by {a.agreement.signer_name}, {a.agreement.signer_title} on {fmtDate(a.agreement.signed_at)} (version {a.agreement.terms_version}).{' '}
                          <a href={docUrl.agreement(a.agreement.id)} target="_blank" rel="noreferrer">View signed copy ↗</a></p>
                      : <p className="pt-muted">{a.status === 'approved' ? 'Not signed yet. They are asked to sign when they next sign in.' : 'Signed after approval.'}</p>}
                  </div>
                  <label className="pt-field">
                    <span>Note to customer (shown if declined)</span>
                    <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
                  </label>
                  <div className="pt-actions">
                    {a.status !== 'approved' && (
                      <button className="btn btn--small" disabled={busy} onClick={() => decide(a.user_id, 'approved')}><Icon name="check" /> Approve</button>
                    )}
                    {a.status !== 'rejected' && (
                      <button className="btn btn--small btn--ghost" disabled={busy} onClick={() => decide(a.user_id, 'rejected')}><Icon name="x" /> Decline</button>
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
      setFlash(`${r.count} message${r.count === 1 ? '' : 's'} marked as read`);
      setRows(null); await load(); onCount?.();
    } catch (e) { setError(e.message); }
  }
  const exportCsv = () => saveCsv('messages', [
    ['Received', (m) => csvDate(m.created_at)], ['Name', (m) => m.name], ['Company', (m) => m.company], ['Email', (m) => m.email],
    ['Need', (m) => m.need], ['Message', (m) => m.body], ['Status', (m) => m.status],
  ], (rows || []).filter((m) => matches(m, q)));

  function toggle(m) {
    const next = open === m.id ? null : m.id;
    setOpen(next);
    if (next && m.status === 'new') setStatus(m, 'read');
  }

  const replyLink = (m) => mailHref(m.email, `subject=${encodeURIComponent(`Re: your ${m.need.toLowerCase()} enquiry with Yotta`)}`
    + `&body=${encodeURIComponent(`Hi ${m.name.split(' ')[0]},\n\nThanks for getting in touch with Yotta.\n\n\n\n> ${m.body.split('\n').join('\n> ')}`)}`);

  return (
    <section className="pt-panel">
      <ListToolbar q={q} onQ={setQ} placeholder="Search name, company, email, message" filter={filter} onFilter={setFilter}
        filters={[['inbox', 'Inbox'], ['new', 'Unread'], ['archived', 'Archived'], ['all', 'All']]}>
        <button className="btn btn--small btn--ghost" onClick={readAll} disabled={!rows?.some((m) => m.status === 'new')} aria-label="Mark all as read" title="Mark all as read"><Icon name="checks" /><span className="pt-btnlabel">Mark all read</span></button>
        <button className="btn btn--small btn--ghost" disabled={!rows?.some((m) => matches(m, q))} onClick={exportCsv} aria-label="Export to CSV" title="Export to CSV"><Icon name="download" /><span className="pt-btnlabel">Export</span></button>
      </ListToolbar>
      {flash && <p className="pt-flash" role="status"><Icon name="check" /> {flash}</p>}
      {error && <p className="pt-error">{error}</p>}
      {!rows ? <Empty icon="messages" title="Loading…" text="" /> : !rows.length ? (
        <Empty icon="messages" title={filter === 'archived' ? 'Nothing archived' : 'No messages'}
          text="Requests sent from the contact form on the website appear here, and we email b2b@ when one arrives." />
      ) : !rows.some((m) => matches(m, q)) ? (
        <Empty icon="messages" title="Nothing matches" text="Try another search or folder." />
      ) : (
        <div className="pt-apps">
          {rows.filter((m) => matches(m, q)).map((m) => (
            <article key={m.id} className={`pt-app-row pt-msg ${open === m.id ? 'is-open' : ''} ${m.status === 'new' ? 'is-new' : ''}`}>
              <button className="pt-app-row__head" onClick={() => toggle(m)} aria-expanded={open === m.id}>
                <div>
                  <strong>{m.status === 'new' && <i className="pt-dot" aria-label="Unread" />}{m.name}{m.company ? ` · ${m.company}` : ''}</strong>
                  <span>{m.body ? m.body.slice(0, 120) : 'No message'}</span>
                </div>
                <span className="pt-app-row__meta"><span>{m.need}</span><span>{fmtDate(m.created_at)}</span></span>
                <i className={`pt-role pt-role--${m.status === 'new' ? 'pending' : m.status === 'archived' ? 'new' : 'approved'}`}>
                  {{ new: 'Unread', read: 'Read', archived: 'Archived' }[m.status]}
                </i>
              </button>
              {open === m.id && (
                <div className="pt-app-row__body">
                  <dl className="pt-summary pt-summary--3">
                    <div><dt>Email</dt><dd><a href={mailHref(m.email)}>{m.email}</a></dd></div>
                    <div><dt>Company</dt><dd>{m.company || 'Not given'}</dd></div>
                    <div><dt>Needs</dt><dd>{m.need}</dd></div>
                    <div className="is-full"><dt>Message</dt><dd className="pt-msg__body">{m.body || 'No message'}</dd></div>
                    <div className="is-full"><dt>Received</dt><dd>{fmtDate(m.created_at)}{m.handled_by ? ` · last updated by ${m.handled_by}` : ''}</dd></div>
                  </dl>
                  <div className="pt-actions">
                    <a className="btn btn--small" href={replyLink(m)}><Icon name="messages" /> Reply by email</a>
                    {m.status !== 'archived'
                      ? <button className="btn btn--small btn--ghost" onClick={() => setStatus(m, 'archived')}><Icon name="check" /> Archive</button>
                      : <button className="btn btn--small btn--ghost" onClick={() => setStatus(m, 'read')}>Move to inbox</button>}
                    {m.status !== 'new' && <button className="btn btn--small btn--ghost" onClick={() => setStatus(m, 'new')}>Mark as unread</button>}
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
    <div className={`pt-toast is-${phase}`} lang="en" onMouseEnter={pause} onMouseLeave={start}
      onFocus={pause} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) start(); }}>
      <span className="pt-toast__tick" aria-hidden="true"><Icon name="check" /></span>
      <div className="pt-toast__text">
        <strong>Added to cart</strong>
        <span><b>{toast.n.toLocaleString('it-IT', { useGrouping: 'always' })} ×</b> {toast.name}{toast.meta ? ` · ${toast.meta}` : ''}</span>
      </div>
      <button type="button" className="pt-toast__btn" onClick={onOpen} aria-haspopup="dialog">View cart</button>
    </div>,
    document.body,
  );
}

function Placeholder({ title, icon }) {
  return (
    <section className="pt-panel">
      <Empty icon={icon} title={`${title} is coming next`} text="This section is part of the portal roadmap. The sign-in and accounts behind it are live." />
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
    setAnnounce(`Added ${item.n.toLocaleString('it-IT', { useGrouping: 'always' })} × ${item.name} to your cart. ${total.toLocaleString('it-IT', { useGrouping: 'always' })} unit${total === 1 ? '' : 's'} in the cart.`);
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
    document.title = `${role === 'admin' ? 'Admin' : 'Your account'} · Yotta`;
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
    <div className={`pt-app ${menuOpen ? 'menu-open' : ''}`} lang="en">
      <aside id="pt-drawer" className="pt-side" ref={sideRef} aria-label="Menu"
        inert={(mobile && !menuOpen) || cartOpen}
        {...(menuOpen ? { role: 'dialog', 'aria-modal': true } : {})}
        {...gesture}>
        <div className="pt-side__head">
          <a className="logo" href="/" aria-label="Yotta home">
            <LogoMark />
            <span className="logo__text"><small>{role === 'admin' ? 'Admin' : 'Customer portal'}</small></span>
          </a>
          <button type="button" className="pt-iconbtn pt-side__close" onClick={() => setDrawer(false)} aria-label="Close menu"><Icon name="x" /></button>
        </div>
        <nav className="pt-nav" aria-label={role === 'admin' ? 'Admin sections' : 'Account sections'}>
          {items.map(([key, label]) => (
            <button key={key} className={key === tab ? 'is-active' : ''} aria-current={key === tab ? 'page' : undefined} onClick={() => go(key)}>
              <Icon name={key} /> {label}
              {key === 'messages' && unread > 0 && <b className="pt-badge" aria-label={`${unread} unread`}>{unread}</b>}
              {key === 'shipments' && role === 'admin' && pending > 0 && <b className="pt-badge" aria-label={`${pending} pending orders`}>{pending}</b>}
            </button>
          ))}
        </nav>
        {role === 'customer' && (
          <button type="button" className={`pt-sidecart ${shownUnits ? 'has-items' : ''}`} onClick={openCart} aria-haspopup="dialog"
            aria-label={`Cart, ${units ? `${units.toLocaleString('it-IT', { useGrouping: 'always' })} unit${units === 1 ? '' : 's'}` : 'empty'}`}>
            <span className="pt-sidecart__ico" key={`i${bump}`}><Icon name="cart" /></span>
            <span className="pt-sidecart__label">Cart<small>{shownUnits ? `${shownUnits.toLocaleString('it-IT', { useGrouping: 'always' })} unit${shownUnits === 1 ? '' : 's'}` : 'Empty'}</small></span>
            {shownUnits > 0 && <b className="pt-sidecart__count" key={`c${bump}`}>{shownUnits > 999 ? '999+' : shownUnits}</b>}
          </button>
        )}
        <div className="pt-me">
          <Avatar picture={me.picture} letter={firstName.slice(0, 1).toUpperCase()} />
          <div><strong>{me.name || firstName}</strong><small>{me.email}</small></div>
          <button className="pt-iconbtn" onClick={signOut} aria-label="Sign out" title="Sign out"><Icon name="logout" /></button>
        </div>
      </aside>
      <div className="pt-scrim" ref={scrimRef} aria-hidden="true" onClick={() => setDrawer(false)} {...gesture} />

      <main className="pt-main" inert={menuOpen || cartOpen}>
        <header className="pt-top">
          <button ref={burgerRef} type="button" className="pt-burger" onClick={() => setDrawer(true)}
            aria-label={role === 'customer' && units ? `Open menu, ${units.toLocaleString('it-IT', { useGrouping: 'always' })} unit${units === 1 ? '' : 's'} in cart` : 'Open menu'}
            aria-expanded={menuOpen} aria-controls="pt-drawer"><i /><i />
            {role === 'customer' && shownUnits > 0 && <b className="pt-burger__count" key={`b${bump}`} aria-hidden="true">{shownUnits > 99 ? '99+' : shownUnits}</b>}
          </button>
          <div>
            <p className="pt-top__eyebrow">{greeting()}, {firstName}</p>
            <h1>{current[1]}</h1>
          </div>
          <span className={`pt-role pt-role--${role === 'admin' ? 'admin' : 'approved'}`}>{role === 'admin' ? 'Staff' : 'Trade account'}</span>
          {foldsStats && (
            <button type="button" className={`pt-statsbtn${figures ? ' is-on' : ''}`} onClick={() => setFigures((f) => !f)} aria-pressed={figures}
              aria-label={figures ? 'Hide the figures' : 'Show the figures'} title={figures ? 'Hide the figures' : 'Show the figures'}><Icon name="stats" /></button>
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
            : <Placeholder title={current[1]} icon={current[0]} />}
        </div>
      </main>

      {role === 'customer' && (
        <>
          <p className="pt-sr" aria-live="polite" aria-atomic="true" lang="en">{announce}</p>
          {toast && <CartToast key={toast.id} toast={toast} onLand={landed} onOpen={openCart} />}
          <CartDrawer open={cartOpen} onClose={closeCart} cart={cart} setCart={setCart} returnFocus={cartOpener}
            onBrowse={tab === 'products' ? null : () => go('products')}
            onOrdered={(o) => { setPlaced(o); go('orders'); }} />
        </>
      )}
    </div>
  );
}
