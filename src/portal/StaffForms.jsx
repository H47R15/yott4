// Staff-only forms opened from the list toolbars: invite a customer, add one directly, take a pre-order for one.
import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Icon, money } from './ui.jsx';

const EU_COUNTRIES = ['Italy', 'Austria', 'Belgium', 'Bulgaria', 'Croatia', 'Cyprus', 'Czechia', 'Denmark', 'Estonia', 'Finland', 'France', 'Germany',
  'Greece', 'Hungary', 'Ireland', 'Latvia', 'Lithuania', 'Luxembourg', 'Malta', 'Netherlands', 'Poland', 'Portugal', 'Romania', 'Slovakia', 'Slovenia', 'Spain', 'Sweden'];
const BUSINESS_TYPES = ['Independent retailer', 'Online retailer', 'Retail chain', 'Distributor or wholesaler', 'Marketplace seller', 'Other'];

function Field({ label, req, hint, children, wide }) {
  return (
    <label className={`pt-field${wide ? ' pt-pform__name' : ''}`}>
      <span>{label} {req ? <i>*</i> : <small>{hint || '(optional)'}</small>}</span>
      {children}
    </label>
  );
}

function Toggle({ checked, onChange, title, text }) {
  return (
    <label className="pt-toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span><strong>{title}</strong><small>{text}</small></span>
    </label>
  );
}

function useSubmit(run, onDone) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try { onDone(await run()); } catch (err) { setError(err.message); setBusy(false); }
  };
  return { busy, error, setError, submit };
}

export function InviteForm({ onDone, onCancel }) {
  const [f, setF] = useState({ email: '', name: '', company: '' });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const { busy, error, submit } = useSubmit(() => api.inviteCustomer(f), () => onDone(`Invitation sent to ${f.email.trim()}`));
  return (
    <form className="pt-pform" onSubmit={submit}>
      <p className="pt-muted">We email them a link to sign in and apply. You review the application as usual under Pending.</p>
      <div className="pt-pform__grid">
        <Field label="Email" req wide><input type="email" required autoComplete="off" value={f.email} onChange={set('email')} placeholder="buyer@company.it" /></Field>
        <Field label="Their name"><input value={f.name} onChange={set('name')} maxLength={80} /></Field>
        <Field label="Company"><input value={f.company} onChange={set('company')} maxLength={120} /></Field>
      </div>
      {error && <p className="pt-error">{error}</p>}
      <div className="pt-actions">
        <button className="btn btn--small" disabled={busy}><Icon name="mail" /> Send invitation</button>
        <button type="button" className="btn btn--small btn--ghost" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

const BLANK_CUSTOMER = { email: '', company_name: '', contact_name: '', phone: '', business_type: 'Independent retailer', country: 'Italy',
  vat_number: '', company_number: '', sdi_code: '', address: '', city: '', postcode: '', notify: true };

export function CustomerForm({ onDone, onCancel }) {
  const [f, setF] = useState(BLANK_CUSTOMER);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const { busy, error, submit } = useSubmit(() => api.addCustomer(f), () => onDone(`${f.company_name.trim()} added and approved`));
  return (
    <form className="pt-pform" onSubmit={submit}>
      <p className="pt-muted">For a business you already know. The account is approved straight away; they sign the terms of trade the first time they sign in.</p>
      <div className="pt-pform__grid">
        <Field label="Company name" req wide><input required minLength={2} maxLength={120} value={f.company_name} onChange={set('company_name')} /></Field>
        <Field label="Business type" req>
          <select value={f.business_type} onChange={set('business_type')}>{BUSINESS_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
        </Field>
        <Field label="Contact name" req><input required minLength={2} maxLength={80} value={f.contact_name} onChange={set('contact_name')} /></Field>
        <Field label="Email" req><input type="email" required autoComplete="off" value={f.email} onChange={set('email')} /></Field>
        <Field label="Phone"><input type="tel" maxLength={30} value={f.phone} onChange={set('phone')} /></Field>
        <Field label="Partita IVA or VAT number"><input maxLength={20} value={f.vat_number} onChange={set('vat_number')} /></Field>
        <Field label="Codice fiscale or company number"><input maxLength={20} value={f.company_number} onChange={set('company_number')} /></Field>
        <Field label="SDI code or PEC"><input maxLength={120} value={f.sdi_code} onChange={set('sdi_code')} /></Field>
        <Field label="Address" wide><input maxLength={200} value={f.address} onChange={set('address')} /></Field>
        <Field label="City"><input maxLength={80} value={f.city} onChange={set('city')} /></Field>
        <Field label="Postcode"><input maxLength={12} value={f.postcode} onChange={set('postcode')} /></Field>
        <Field label="Country" req><input required minLength={2} maxLength={60} list="pt-countries" value={f.country} onChange={set('country')} /></Field>
        <datalist id="pt-countries">{EU_COUNTRIES.map((c) => <option key={c} value={c} />)}</datalist>
        <Toggle checked={f.notify} onChange={(v) => setF((x) => ({ ...x, notify: v }))}
          title="Email them that their account is ready" text="They get a sign-in link and are asked to sign the terms of trade" />
      </div>
      {error && <p className="pt-error">{error}</p>}
      <div className="pt-actions">
        <button className="btn btn--small" disabled={busy}><Icon name="check" /> Add customer</button>
        <button type="button" className="btn btn--small btn--ghost" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

export function StaffOrderForm({ onDone, onCancel }) {
  const [customers, setCustomers] = useState(null);
  const [products, setProducts] = useState(null);
  const [userId, setUserId] = useState('');
  const [lines, setLines] = useState([{ product_id: '', qty: '1' }]);
  const [note, setNote] = useState('');
  const [notify, setNotify] = useState(true);
  useEffect(() => {
    api.applications('approved').then(setCustomers).catch(() => setCustomers([]));
    api.products().then(setProducts).catch(() => setProducts([]));
  }, []);
  const byId = Object.fromEntries((products || []).map((p) => [String(p.id), p]));
  const items = lines.filter((l) => l.product_id && Number(l.qty) > 0).map((l) => ({ product_id: Number(l.product_id), qty: Math.floor(Number(l.qty)) }));
  const total = items.reduce((t, l) => t + byId[l.product_id].price_pence * l.qty, 0);
  const setLine = (i, k, v) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const { busy, error, setError, submit } = useSubmit(async () => {
    if (!userId) throw new Error('Choose the customer');
    if (!items.length) throw new Error('Add at least one product with a quantity');
    return api.staffOrder({ user_id: Number(userId), items, note, notify });
  }, (o) => onDone(`Pre-order ${o.ref} placed`));
  const cust = customers?.find((c) => String(c.user_id) === userId);
  return (
    <form className="pt-pform" onSubmit={submit} noValidate>
      <div className="pt-pform__grid">
        <Field label="Customer" req wide>
          <select value={userId} onChange={(e) => { setUserId(e.target.value); setError(''); }} disabled={!customers}>
            <option value="">{customers ? (customers.length ? 'Choose an approved customer' : 'No approved customers yet') : 'Loading…'}</option>
            {(customers || []).map((c) => <option key={c.user_id} value={c.user_id}>{c.company_name} · {c.email}</option>)}
          </select>
        </Field>
      </div>
      {cust && !cust.terms_signed && <p className="pt-note">This customer hasn't signed the terms of trade yet. They'll be asked to when they next sign in.</p>}
      <div className="pt-olines">
        {lines.map((l, i) => {
          const p = byId[l.product_id];
          return (
            <div className="pt-oline" key={i}>
              <Field label={i ? `Product ${i + 1}` : 'Product'} req={!i}>
                <select value={l.product_id} onChange={(e) => setLine(i, 'product_id', e.target.value)} disabled={!products}>
                  <option value="">{products ? 'Choose a product' : 'Loading…'}</option>
                  {(products || []).map((x) => (
                    <option key={x.id} value={x.id}>{x.name}{x.platform ? ` · ${x.platform}` : ''} · {money(x.price_pence)}{x.active ? '' : ' (hidden)'}</option>
                  ))}
                </select>
              </Field>
              <Field label="Quantity" req={!i} hint={p ? `(${p.stock > 0 ? `${p.stock} free` : 'pre-order'})` : ''}>
                <input inputMode="numeric" pattern="[0-9]*" value={l.qty} onChange={(e) => setLine(i, 'qty', e.target.value.replace(/\D/g, '').slice(0, 6) && String(Math.min(100000, Number(e.target.value.replace(/\D/g, '').slice(0, 6)))))} />
              </Field>
              {lines.length > 1 && (
                <button type="button" className="pt-iconbtn" aria-label="Remove this line" title="Remove this line"
                  onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Icon name="x" /></button>
              )}
            </div>
          );
        })}
        <button type="button" className="btn btn--small btn--ghost" onClick={() => setLines((ls) => [...ls, { product_id: '', qty: '1' }])}>
          <Icon name="plus" /> Add another product
        </button>
      </div>
      <div className="pt-pform__grid">
        <Field label="Note on the order" wide hint="(the customer sees this)"><input maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <div className="pt-margin"><span>Total ex IVA</span><strong>{money(total)}</strong></div>
        <Toggle checked={notify} onChange={setNotify} title="Email the customer a copy" text="Same confirmation they get when they order themselves" />
      </div>
      {error && <p className="pt-error">{error}</p>}
      <div className="pt-actions">
        <button className="btn btn--small" disabled={busy}><Icon name="check" /> Place pre-order</button>
        <button type="button" className="btn btn--small btn--ghost" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
