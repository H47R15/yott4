import { useEffect, useState } from 'react';
import LogoMark from '../LogoMark.jsx';
import { api, docUrl, panelFor } from './api.js';
import { Empty, Icon, Stat, fmtDate } from './ui.jsx';
import Wholesale from './Wholesale.jsx';
import AdminOrders from './AdminOrders.jsx';
import { CustomerOverview, Catalogue, MyOrders, MyInvoices } from './Shop.jsx';
import AdminInvoices from './AdminInvoices.jsx';
import AdminSettings from './AdminSettings.jsx';
import './portal.css';

const NAV = {
  admin: [
    ['overview', 'Overview'],
    ['messages', 'Messages'],
    ['customers', 'Customers'],
    ['wholesale', 'Wholesale'],
    ['shipments', 'Shipments'],
    ['invoices', 'Invoices'],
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

const STATUS_LABEL = { new: 'No details yet', pending: 'Pending', approved: 'Approved', rejected: 'Declined' };

const DOC_LABEL = {
  photo_id: 'Photo ID', passport: 'Passport', registration: 'Company registration',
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
          text={filter === 'pending' ? 'New applications appear here, and we email b2b@ when one arrives.' : 'No applications with this status yet.'} />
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
  );
}

// ───────────── staff: website quote requests ─────────────

function Messages({ onCount }) {
  const [filter, setFilter] = useState('inbox');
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

  function toggle(m) {
    const next = open === m.id ? null : m.id;
    setOpen(next);
    if (next && m.status === 'new') setStatus(m, 'read');
  }

  const replyLink = (m) => `mailto:${m.email}?subject=${encodeURIComponent(`Re: your ${m.need.toLowerCase()} enquiry with Yott4`)}`
    + `&body=${encodeURIComponent(`Hi ${m.name.split(' ')[0]},\n\nThanks for getting in touch with Yott4.\n\n\n\n> ${m.body.split('\n').join('\n> ')}`)}`;

  return (
    <section className="pt-panel">
      <header>
        <h3>Quote requests</h3>
        <div className="pt-tabs" role="tablist">
          {[['inbox', 'Inbox'], ['new', 'Unread'], ['archived', 'Archived'], ['all', 'All']].map(([k, label]) => (
            <button key={k} role="tab" aria-selected={filter === k} className={filter === k ? 'is-on' : ''} onClick={() => setFilter(k)}>{label}</button>
          ))}
        </div>
      </header>
      {error && <p className="pt-error">{error}</p>}
      {!rows ? <Empty icon="messages" title="Loading…" text="" /> : !rows.length ? (
        <Empty icon="messages" title={filter === 'archived' ? 'Nothing archived' : 'No messages'}
          text="Requests sent from the contact form on the website appear here, and we email b2b@ when one arrives." />
      ) : (
        <div className="pt-apps">
          {rows.map((m) => (
            <article key={m.id} className={`pt-app-row pt-msg ${open === m.id ? 'is-open' : ''} ${m.status === 'new' ? 'is-new' : ''}`}>
              <button className="pt-app-row__head" onClick={() => toggle(m)} aria-expanded={open === m.id}>
                <div>
                  <strong>{m.status === 'new' && <i className="pt-dot" aria-label="Unread" />}{m.name}{m.company ? ` · ${m.company}` : ''}</strong>
                  <span>{m.body ? m.body.slice(0, 120) : 'No message'}</span>
                </div>
                <span className="pt-app-row__meta">{m.need}<br />{fmtDate(m.created_at)}</span>
                <i className={`pt-role pt-role--${m.status === 'new' ? 'pending' : m.status === 'archived' ? 'new' : 'approved'}`}>
                  {{ new: 'Unread', read: 'Read', archived: 'Archived' }[m.status]}
                </i>
              </button>
              {open === m.id && (
                <div className="pt-app-row__body">
                  <dl className="pt-summary pt-summary--3">
                    <div><dt>Email</dt><dd><a href={`mailto:${m.email}`}>{m.email}</a></dd></div>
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
  const [unread, setUnread] = useState(0);
  const [pending, setPending] = useState(0);
  const [placed, setPlaced] = useState(null);
  const refreshCount = () => {
    if (role === 'admin') api.adminStats().then((s) => { setUnread(s.newMessages || 0); setPending(s.pendingOrders || 0); }).catch(() => {});
  };
  useEffect(refreshCount, [role]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    document.title = `${role === 'admin' ? 'Admin' : 'Your account'} · Yott4`;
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
        <a className="logo" href="/" aria-label="Yott4 home">
          <LogoMark />
          <span className="logo__text"><small>{role === 'admin' ? 'Admin' : 'Customer portal'}</small></span>
        </a>
        <nav className="pt-nav">
          {items.map(([key, label]) => (
            <button key={key} className={key === tab ? 'is-active' : ''} onClick={() => { setTab(key); setMenu(false); }}>
              <Icon name={key} /> {label}
              {key === 'messages' && unread > 0 && <b className="pt-badge" aria-label={`${unread} unread`}>{unread}</b>}
              {key === 'shipments' && role === 'admin' && pending > 0 && <b className="pt-badge" aria-label={`${pending} pending orders`}>{pending}</b>}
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
          {tab === 'overview' ? (role === 'admin' ? <AdminOverview /> : <CustomerOverview go={setTab} />)
            : tab === 'customers' ? <Applications />
            : tab === 'messages' ? <Messages onCount={refreshCount} />
            : tab === 'wholesale' ? <Wholesale />
            : tab === 'shipments' && role === 'admin' ? <AdminOrders onCount={refreshCount} />
            : tab === 'products' ? <Catalogue owner={me.email} onOrdered={(o) => { setPlaced(o); setTab('orders'); }} />
            : tab === 'orders' ? <MyOrders justPlaced={placed} />
            : tab === 'invoices' ? (role === 'admin' ? <AdminInvoices /> : <MyInvoices />)
            : tab === 'settings' && role === 'admin' ? <AdminSettings />
            : tab === 'settings' && role === 'customer' ? <MyAccount me={me} />
            : <Placeholder title={current[1]} icon={current[0]} />}
        </div>
      </main>
    </div>
  );
}
