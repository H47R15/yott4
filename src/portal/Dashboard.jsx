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
        <Stat label="Open shipments" value="—" note="Connects with shipments" />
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
                  <span><i className={`pt-role pt-role--${u.role}`}>{u.role === 'admin' ? 'Staff' : 'Customer'}</i></span>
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
      .then((user) => (user.role === role ? setMe(user) : location.replace(panelFor(user.role))))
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
          <span className={`pt-role pt-role--${role}`}>{role === 'admin' ? 'Staff · verified' : 'Customer'}</span>
        </header>
        <div className="pt-content" key={tab}>
          {tab === 'overview'
            ? (role === 'admin' ? <AdminOverview /> : <CustomerOverview />)
            : <Placeholder title={current[1]} icon={current[0]} />}
        </div>
      </main>
    </div>
  );
}
