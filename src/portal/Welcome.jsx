import { useEffect, useState } from 'react';
import FilamentFlow from '../horizonx/FilamentFlow.jsx';
import LogoMark from '../LogoMark.jsx';
import { api, panelFor } from './api.js';
import { useTurnstile } from './turnstile.js';
import './portal.css';

const BUSINESS_TYPES = ['Independent retailer', 'Online retailer', 'Retail chain', 'Distributor or wholesaler', 'Marketplace seller', 'Other'];
const VOLUMES = ['Under £1,000 a month', '£1,000 to £5,000 a month', '£5,000 to £20,000 a month', 'Over £20,000 a month'];
const INTERESTS = ['Video games', 'Consoles', 'Accessories', 'Merchandise', 'Collectibles', 'Logistics only'];

const EMPTY = {
  company_name: '', business_type: '', company_number: '', vat_number: '', website: '',
  contact_name: '', phone: '', address: '', city: '', postcode: '',
  monthly_volume: '', interests: '', message: '',
};

const fmtDate = (ts) => new Date(ts * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

function Field({ label, name, form, set, required, wide, ...rest }) {
  return (
    <label className={`pt-field ${wide ? 'pt-field--wide' : ''}`}>
      <span>{label}{required && <i aria-hidden="true"> *</i>}</span>
      <input name={name} required={required} value={form[name]} onChange={(e) => set(name, e.target.value)} {...rest} />
    </label>
  );
}

function Select({ label, name, form, set, options, required, placeholder }) {
  return (
    <label className="pt-field">
      <span>{label}{required && <i aria-hidden="true"> *</i>}</span>
      <select name={name} required={required} value={form[name]} onChange={(e) => set(name, e.target.value)}>
        <option value="" disabled>{placeholder}</option>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  );
}

function ApplicationForm({ initial, email, siteKey, onDone }) {
  const human = useTurnstile(siteKey, 'application');
  const [form, setForm] = useState({ ...EMPTY, ...initial });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k, v) => { setForm((f) => ({ ...f, [k]: v })); setError(''); };
  const picked = form.interests ? form.interests.split(', ') : [];
  const toggle = (i) => set('interests', (picked.includes(i) ? picked.filter((x) => x !== i) : [...picked, i]).join(', '));

  async function submit(e) {
    e.preventDefault();
    if (!e.currentTarget.checkValidity()) { e.currentTarget.reportValidity(); return; }
    setBusy(true);
    try { await api.submitApplication({ ...form, turnstile: await human.getToken() }); onDone(); }
    catch (err) { setError(err.message); setBusy(false); }
  }

  return (
    <form className="pt-apply" onSubmit={submit} noValidate>
      <fieldset>
        <legend>Your company</legend>
        <Field label="Company name" name="company_name" form={form} set={set} required wide autoComplete="organization" minLength={2} />
        <Select label="Business type" name="business_type" form={form} set={set} options={BUSINESS_TYPES} required placeholder="Choose one" />
        <Field label="Companies House number" name="company_number" form={form} set={set} placeholder="Optional" />
        <Field label="VAT number" name="vat_number" form={form} set={set} placeholder="Optional" />
        <Field label="Website or shop link" name="website" form={form} set={set} placeholder="Optional" inputMode="url" />
      </fieldset>

      <fieldset>
        <legend>Contact</legend>
        <Field label="Your name" name="contact_name" form={form} set={set} required autoComplete="name" minLength={2} />
        <Field label="Phone" name="phone" form={form} set={set} required type="tel" autoComplete="tel" minLength={6} />
        <label className="pt-field pt-field--wide">
          <span>Email</span>
          <input value={email} disabled />
        </label>
      </fieldset>

      <fieldset>
        <legend>Business address</legend>
        <Field label="Address" name="address" form={form} set={set} required wide autoComplete="street-address" minLength={3} />
        <Field label="Town or city" name="city" form={form} set={set} required autoComplete="address-level2" />
        <Field label="Postcode" name="postcode" form={form} set={set} required autoComplete="postal-code" minLength={4} maxLength={10} />
      </fieldset>

      <fieldset>
        <legend>What you'd like to buy</legend>
        <div className="pt-chips pt-field--wide" role="group" aria-label="Product interests">
          {INTERESTS.map((i) => (
            <button type="button" key={i} className={picked.includes(i) ? 'is-on' : ''} aria-pressed={picked.includes(i)} onClick={() => toggle(i)}>{i}</button>
          ))}
        </div>
        <Select label="Expected order volume" name="monthly_volume" form={form} set={set} options={VOLUMES} placeholder="Optional" />
        <label className="pt-field pt-field--wide">
          <span>Anything else we should know?</span>
          <textarea rows={3} value={form.message} maxLength={1000} onChange={(e) => set('message', e.target.value)} placeholder="Optional" />
        </label>
      </fieldset>

      <div className="pt-ts" ref={human.box} />
      {error && <p className="pt-error" role="alert">{error}</p>}
      <button className="btn pt-btn" type="submit" disabled={busy}>
        {busy ? <span className="pt-spin" /> : <>Submit application <span className="btn__arrow">→</span></>}
      </button>
    </form>
  );
}

export default function Welcome() {
  const [me, setMe] = useState(null);
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(false);
  const [ready, setReady] = useState(false);
  const [siteKey, setSiteKey] = useState(null);

  const load = () => api.application().then((d) => {
    if (d.status === 'approved') { location.replace('/account'); return; }
    setData(d);
    setEditing(d.status === 'new');
  });

  useEffect(() => {
    document.title = 'Welcome · Green Links client portal';
    api.config().then((c) => setSiteKey(c.turnstileSiteKey)).catch(() => {});
    api.me()
      .then((user) => {
        if (user.role !== 'customer' || user.status === 'approved') { location.replace(user.home || panelFor(user.role, user.status)); return; }
        setMe(user);
        return load();
      })
      .catch(() => location.replace('/login'));
    const t = setTimeout(() => setReady(true), 60);
    return () => clearTimeout(t);
  }, []);

  const signOut = async () => { try { await api.logout(); } finally { location.assign('/login'); } };

  const status = data?.status;
  const app = data?.application;
  const step = status === 'new' || editing ? 1 : 2;

  return (
    <div className={`pt-welcome ${ready && data ? 'is-in' : ''}`}>
      <div className="pt-welcome__bg" aria-hidden="true"><FilamentFlow /></div>
      <div className="pt-welcome__veil" aria-hidden="true" />
      <div className="grain" aria-hidden="true" />

      <header className="pt-login__top pt-welcome__top">
        <a className="logo" href="/" aria-label="Green Links home">
          <LogoMark />
          <span className="logo__text">Green Links<small>Client portal</small></span>
        </a>
        {me && (
          <div className="pt-welcome__me">
            <span>{me.email}</span>
            <button className="pt-link" onClick={signOut}>Sign out</button>
          </div>
        )}
      </header>

      {data && (
        <main className="pt-welcome__main">
          <section className="pt-welcome__intro">
            <p className="eyebrow"><span className="dot" /> Trade account</p>
            <h1 className="pt-welcome__title">Welcome to <em>Green Links</em><b>.</b></h1>
            <p className="pt-login__lede">
              We supply approved trade customers only. Tell us about your business and we'll open
              your account, usually within one working day.
            </p>
            <ol className="pt-steps">
              <li className={step === 1 ? 'is-now' : 'is-done'}><b>1</b><div><strong>Company details</strong><span>A few facts about your business</span></div></li>
              <li className={step === 2 ? 'is-now' : ''}><b>2</b><div><strong>We review</strong><span>Usually within one working day</span></div></li>
              <li><b>3</b><div><strong>Start ordering</strong><span>Your product and price list unlock</span></div></li>
            </ol>
          </section>

          <section className="pt-card pt-welcome__card">
            <div className="pt-card__glow" aria-hidden="true" />
            {(status === 'new' || editing) && (
              <div className="pt-step">
                <h2>{status === 'new' ? 'Tell us about your company' : 'Update your application'}</h2>
                <p className="pt-card__sub">Fields marked * are required. We only use this to set up your trade account.</p>
                <ApplicationForm
                  initial={app ? Object.fromEntries(Object.keys(EMPTY).map((k) => [k, app[k] ?? ''])) : { contact_name: me?.name || '' }}
                  email={me?.email}
                  siteKey={siteKey}
                  onDone={() => load()}
                />
              </div>
            )}

            {status === 'pending' && !editing && app && (
              <div className="pt-step pt-review">
                <span className="pt-review__icon" aria-hidden="true"><i /></span>
                <h2>Application received</h2>
                <p className="pt-card__sub">
                  Thanks, {app.contact_name.split(' ')[0]}. We're reviewing <b>{app.company_name}</b> and will email{' '}
                  <b>{me.email}</b> as soon as your account is open.
                </p>
                <dl className="pt-summary">
                  <div><dt>Company</dt><dd>{app.company_name}</dd></div>
                  <div><dt>Business type</dt><dd>{app.business_type}</dd></div>
                  <div><dt>Location</dt><dd>{app.city}, {app.postcode}</dd></div>
                  <div><dt>Submitted</dt><dd>{fmtDate(app.submitted_at)}</dd></div>
                </dl>
                <div className="pt-row">
                  <button className="pt-link" onClick={() => setEditing(true)}>Edit details</button>
                  <a className="pt-link" href="mailto:wholesale@greenlinksltd.co.uk">Questions? Email us</a>
                </div>
              </div>
            )}

            {status === 'rejected' && !editing && (
              <div className="pt-step pt-review">
                <h2>We couldn't approve this yet</h2>
                <p className="pt-card__sub">
                  {app?.review_note || "We weren't able to open a trade account from the details provided."}
                </p>
                <button className="btn pt-btn" onClick={() => setEditing(true)}>Update and resubmit <span className="btn__arrow">→</span></button>
                <a className="pt-link pt-back" href="mailto:wholesale@greenlinksltd.co.uk">Talk to us: wholesale@greenlinksltd.co.uk</a>
              </div>
            )}
          </section>
        </main>
      )}
    </div>
  );
}
