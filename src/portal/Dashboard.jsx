import { useEffect, useState } from 'react';
import LogoMark from '../LogoMark.jsx';
import { api, panelFor } from './api.js';
import './portal.css';

const ICONS = {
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
  x: 'M6 6l12 12M18 6L6 18',
};

function Icon({ name }) {
  return (
    <svg className="pt-ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

const NAV = {
  admin: [
    ['overview', 'Overview'],
    ['customers', 'Customers'],
    ['shipments', 'Shipments'],
    ['wholesale', 'Wholesale'],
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

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
};

const money = (p) => (p == null ? '' : `£${(p / 100).toLocaleString('en-GB', { minimumFractionDigits: 2 })}`);

const fmtDate = (ts) =>
  ts ? new Date(ts * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

function Stat({ label, value, note }) {
  return (
    <div className="pt-stat">
      <span>{label}</span>
      <strong>{value ?? '—'}</strong>
      {note && <small>{note}</small>}
    </div>
  );
}

function Empty({ icon, title, text, action }) {
  return (
    <div className="pt-empty">
      <span className="pt-empty__icon"><Icon name={icon} /></span>
      <strong>{title}</strong>
      <p>{text}</p>
      {action}
    </div>
  );
}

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
      </div>
      <div className="pt-grid">
        <section className="pt-panel pt-panel--wide">
          <header><h3>Recent sign-ins</h3><span className="pt-chip">{users ? users.length : '…'} people</span></header>
          {users && users.length ? (
            <div className="pt-table" role="table">
              <div className="pt-tr pt-th" role="row"><span>Email</span><span>Role</span><span>Joined</span><span>Last sign-in</span></div>
              {users.map((u) => (
                <div className="pt-tr" role="row" key={u.id}>
                  <span className="pt-td-main">{u.email}</span>
                  <span><i className={`pt-role pt-role--${u.role === 'admin' ? 'admin' : u.status}`}>{u.role === 'admin' ? 'Staff' : STATUS_LABEL[u.status]}</i></span>
                  <span>{fmtDate(u.created_at)}</span>
                  <span>{fmtDate(u.last_login_at)}</span>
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

function CustomerOverview() {
  return (
    <>
      <div className="pt-stats">
        <Stat label="Active shipments" value="0" note="In transit right now" />
        <Stat label="Orders" value="0" note="Last 90 days" />
        <Stat label="Invoices due" value="£0" note="Nothing outstanding" />
      </div>
      <div className="pt-grid">
        <section className="pt-panel pt-panel--wide">
          <header><h3>Your shipments</h3></header>
          <Empty
            icon="shipments"
            title="No shipments yet"
            text="When we move something for you, you'll see live status, ETAs and proof of delivery here."
            action={<a className="btn btn--small" href="/#contact">Request a quote <span className="btn__arrow">→</span></a>}
          />
        </section>
        <section className="pt-panel">
          <header><h3>Need a hand?</h3></header>
          <div className="pt-help">
            <a href="mailto:wholesale@greenlinksltd.co.uk"><span>Email</span>wholesale@greenlinksltd.co.uk</a>
            <a href="tel:+447456622547"><span>Phone</span>+44 7456 622547</a>
          </div>
        </section>
      </div>
    </>
  );
}

const STATUS_LABEL = { new: 'No details yet', pending: 'Pending', approved: 'Approved', rejected: 'Declined' };

function Applications() {
  const [filter, setFilter] = useState('pending');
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

  return (
    <section className="pt-panel">
      <header>
        <h3>Trade applications</h3>
        <div className="pt-tabs" role="tablist">
          {['pending', 'approved', 'rejected', 'all'].map((f) => (
            <button key={f} role="tab" aria-selected={filter === f} className={filter === f ? 'is-on' : ''} onClick={() => setFilter(f)}>
              {f === 'all' ? 'All' : STATUS_LABEL[f]}
            </button>
          ))}
        </div>
      </header>
      {error && <p className="pt-error">{error}</p>}
      {!rows ? <Empty icon="customers" title="Loading…" text="" /> : !rows.length ? (
        <Empty icon="customers" title={filter === 'pending' ? 'Nothing waiting' : 'None here'}
          text={filter === 'pending' ? 'New applications appear here, and we email wholesale@ when one arrives.' : 'No applications with this status yet.'} />
      ) : (
        <div className="pt-apps">
          {rows.map((a) => (
            <article key={a.user_id} className={`pt-app-row ${open === a.user_id ? 'is-open' : ''}`}>
              <button className="pt-app-row__head" onClick={() => { setOpen(open === a.user_id ? null : a.user_id); setNote(a.review_note || ''); }}>
                <div>
                  <strong>{a.company_name}</strong>
                  <span>{a.contact_name} · {a.email}</span>
                </div>
                <span className="pt-app-row__meta">{a.business_type}<br />{a.city}</span>
                <i className={`pt-role pt-role--${a.status}`}>{STATUS_LABEL[a.status]}</i>
              </button>
              {open === a.user_id && (
                <div className="pt-app-row__body">
                  <dl className="pt-summary pt-summary--3">
                    <div><dt>Phone</dt><dd><a href={`tel:${a.phone}`}>{a.phone}</a></dd></div>
                    <div><dt>Email</dt><dd><a href={`mailto:${a.email}`}>{a.email}</a></dd></div>
                    <div><dt>Signed in with</dt><dd>{{ google: 'Google', email: 'Email code', dev: 'Dev sign-in' }[a.auth_provider] || 'Unknown'}</dd></div>
                    <div><dt>Companies House</dt><dd>{a.company_number
                      ? <a href={`https://find-and-update.company-information.service.gov.uk/company/${encodeURIComponent(a.company_number)}`} target="_blank" rel="noreferrer">{a.company_number} ↗</a>
                      : 'Not given'}</dd></div>
                    <div><dt>VAT</dt><dd>{a.vat_number || 'Not given'}</dd></div>
                    <div><dt>Website</dt><dd>{a.website || 'Not given'}</dd></div>
                    <div className="is-wide"><dt>Address</dt><dd>{a.address}, {a.city}, {a.postcode}</dd></div>
                    <div><dt>Volume</dt><dd>{a.monthly_volume || 'Not given'}</dd></div>
                    <div className="is-full"><dt>Interested in</dt><dd>{a.interests || 'Not given'}</dd></div>
                    {a.message && <div className="is-full"><dt>Message</dt><dd>{a.message}</dd></div>}
                    <div className="is-full"><dt>Submitted</dt><dd>{fmtDate(a.submitted_at)}{a.reviewed_at ? ` · reviewed ${fmtDate(a.reviewed_at)} by ${a.reviewed_by}` : ''}</dd></div>
                  </dl>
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
  );
}

function Products() {
  const [items, setItems] = useState(null);
  const [q, setQ] = useState('');
  useEffect(() => { api.catalog().then(setItems).catch(() => setItems([])); }, []);
  const shown = (items || []).filter((p) => `${p.name} ${p.sku} ${p.platform} ${p.category}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <section className="pt-panel">
      <header>
        <h3>Product and price list</h3>
        {items?.length > 0 && <input className="pt-search" placeholder="Search products" value={q} onChange={(e) => setQ(e.target.value)} />}
      </header>
      {!items ? <Empty icon="products" title="Loading…" text="" /> : !items.length ? (
        <Empty icon="products" title="Your price list is being prepared"
          text="Trade prices will appear here. In the meantime, email wholesale@greenlinksltd.co.uk for a quote." />
      ) : (
        <div className="pt-table" role="table">
          <div className="pt-tr pt-tr--products pt-th" role="row"><span>Product</span><span>Platform</span><span>Trade price</span><span>Stock</span></div>
          {shown.map((p) => (
            <div className="pt-tr pt-tr--products" role="row" key={p.id}>
              <span className="pt-td-main">{p.name}<small>{p.sku}</small></span>
              <span>{p.platform || p.category}</span>
              <span className="pt-td-main">{money(p.price_pence)}{p.rrp_pence ? <small>RRP {money(p.rrp_pence)}</small> : null}</span>
              <span>{p.stock > 0 ? `${p.stock} in stock` : 'On order'}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Placeholder({ title, icon }) {
  return (
    <section className="pt-panel">
      <Empty icon={icon} title={`${title} is coming next`} text="This section is part of the portal roadmap. The sign-in and accounts behind it are live." />
    </section>
  );
}

export default function Dashboard({ role }) {
  const [me, setMe] = useState(null);
  const [tab, setTab] = useState('overview');
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    document.title = `${role === 'admin' ? 'Admin' : 'Your account'} · Green Links`;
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

  if (!me) return <div className="pt-boot"><LogoMark className="pt-boot__mark" /></div>;

  const items = NAV[role];
  const current = items.find(([k]) => k === tab) || items[0];
  const firstName = (me.name || me.email.split('@')[0]).split(/[ .]/)[0];

  return (
    <div className={`pt-app ${menu ? 'menu-open' : ''}`}>
      <aside className="pt-side">
        <a className="logo" href="/" aria-label="Green Links home">
          <LogoMark />
          <span className="logo__text">Green Links<small>{role === 'admin' ? 'Admin' : 'Customer portal'}</small></span>
        </a>
        <nav className="pt-nav">
          {items.map(([key, label]) => (
            <button key={key} className={key === tab ? 'is-active' : ''} onClick={() => { setTab(key); setMenu(false); }}>
              <Icon name={key} /> {label}
            </button>
          ))}
        </nav>
        <div className="pt-me">
          <span className="pt-avatar">{firstName.slice(0, 1).toUpperCase()}</span>
          <div><strong>{me.name || firstName}</strong><small>{me.email}</small></div>
          <button className="pt-iconbtn" onClick={signOut} aria-label="Sign out" title="Sign out"><Icon name="logout" /></button>
        </div>
      </aside>

      <main className="pt-main">
        <header className="pt-top">
          <button className="pt-burger" onClick={() => setMenu((m) => !m)} aria-label="Menu"><i /><i /></button>
          <div>
            <p className="pt-top__eyebrow">{greeting()}, {firstName}</p>
            <h1>{current[1]}</h1>
          </div>
          <span className={`pt-role pt-role--${role === 'admin' ? 'admin' : 'approved'}`}>{role === 'admin' ? 'Staff' : 'Trade account'}</span>
        </header>
        <div className="pt-content" key={tab}>
          {tab === 'overview' ? (role === 'admin' ? <AdminOverview /> : <CustomerOverview />)
            : tab === 'customers' ? <Applications />
            : tab === 'products' ? <Products />
            : <Placeholder title={current[1]} icon={current[0]} />}
        </div>
      </main>
    </div>
  );
}
