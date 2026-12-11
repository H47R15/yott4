// Staff-only forms opened from the list toolbars: invite a customer, add one directly, take a pre-order for one.
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from './api.js';
import { Icon, money } from './ui.jsx';

const EU_COUNTRIES = ['Italy', 'Austria', 'Belgium', 'Bulgaria', 'Croatia', 'Cyprus', 'Czechia', 'Denmark', 'Estonia', 'Finland', 'France', 'Germany',
  'Greece', 'Hungary', 'Ireland', 'Latvia', 'Lithuania', 'Luxembourg', 'Malta', 'Netherlands', 'Poland', 'Portugal', 'Romania', 'Slovakia', 'Slovenia', 'Spain', 'Sweden'];
const BUSINESS_TYPES = ['Independent retailer', 'Online retailer', 'Retail chain', 'Distributor or wholesaler', 'Marketplace seller', 'Other'];

function Field({ label, req, hint, children, wide }) {
  const { t } = useTranslation();
  return (
    <label className={`pt-field${wide ? ' pt-pform__name' : ''}`}>
      <span>{label} {req ? <i>*</i> : <small>{hint || t('portal.staff.common.optional')}</small>}</span>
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
  const { t } = useTranslation();
  const [f, setF] = useState({ email: '', name: '', company: '' });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const { busy, error, submit } = useSubmit(() => api.inviteCustomer(f), () => onDone(t('portal.staff.forms.invite.sent', { email: f.email.trim() })));
  return (
    <form className="pt-pform" onSubmit={submit}>
      <p className="pt-muted">{t('portal.staff.forms.invite.intro')}</p>
      <div className="pt-pform__grid">
        <Field label={t('portal.staff.forms.invite.email')} req wide><input type="email" required autoComplete="off" value={f.email} onChange={set('email')} placeholder="buyer@company.it" /></Field>
        <Field label={t('portal.staff.forms.invite.name')}><input value={f.name} onChange={set('name')} maxLength={80} /></Field>
        <Field label={t('portal.staff.forms.invite.company')}><input value={f.company} onChange={set('company')} maxLength={120} /></Field>
      </div>
      {error && <p className="pt-error">{error}</p>}
      <div className="pt-actions">
        <button className="btn btn--small" disabled={busy}><Icon name="mail" /> {t('portal.staff.forms.invite.send')}</button>
        <button type="button" className="btn btn--small btn--ghost" disabled={busy} onClick={onCancel}>{t('portal.staff.common.cancel')}</button>
      </div>
    </form>
  );
}

const BLANK_CUSTOMER = { email: '', company_name: '', contact_name: '', phone: '', business_type: 'Independent retailer', country: 'Italy',
  vat_number: '', company_number: '', sdi_code: '', address: '', city: '', postcode: '', notify: true };

export function CustomerForm({ onDone, onCancel }) {
  const { t } = useTranslation();
  const [f, setF] = useState(BLANK_CUSTOMER);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const { busy, error, submit } = useSubmit(() => api.addCustomer(f), () => onDone(t('portal.staff.forms.customer.added', { company: f.company_name.trim() })));
  return (
    <form className="pt-pform" onSubmit={submit}>
      <p className="pt-muted">{t('portal.staff.forms.customer.intro')}</p>
      <div className="pt-pform__grid">
        <Field label={t('portal.staff.forms.customer.company')} req wide><input required minLength={2} maxLength={120} value={f.company_name} onChange={set('company_name')} /></Field>
        <Field label={t('portal.staff.forms.customer.type')} req>
          <select value={f.business_type} onChange={set('business_type')}>{BUSINESS_TYPES.map((b) => <option key={b} value={b}>{t(`portal.staff.forms.businessTypes.${b}`)}</option>)}</select>
        </Field>
        <Field label={t('portal.staff.forms.customer.contact')} req><input required minLength={2} maxLength={80} value={f.contact_name} onChange={set('contact_name')} /></Field>
        <Field label={t('portal.staff.forms.customer.email')} req><input type="email" required autoComplete="off" value={f.email} onChange={set('email')} /></Field>
        <Field label={t('portal.staff.forms.customer.phone')}><input type="tel" maxLength={30} value={f.phone} onChange={set('phone')} /></Field>
        <Field label={t('portal.staff.forms.customer.vat')}><input maxLength={20} value={f.vat_number} onChange={set('vat_number')} /></Field>
        <Field label={t('portal.staff.forms.customer.companyNumber')}><input maxLength={20} value={f.company_number} onChange={set('company_number')} /></Field>
        <Field label={t('portal.staff.forms.customer.sdi')}><input maxLength={120} value={f.sdi_code} onChange={set('sdi_code')} /></Field>
        <Field label={t('portal.staff.forms.customer.address')} wide><input maxLength={200} value={f.address} onChange={set('address')} /></Field>
        <Field label={t('portal.staff.forms.customer.city')}><input maxLength={80} value={f.city} onChange={set('city')} /></Field>
        <Field label={t('portal.staff.forms.customer.postcode')}><input maxLength={12} value={f.postcode} onChange={set('postcode')} /></Field>
        <Field label={t('portal.staff.forms.customer.country')} req><input required minLength={2} maxLength={60} list="pt-countries" value={f.country} onChange={set('country')} /></Field>
        <datalist id="pt-countries">{EU_COUNTRIES.map((c) => <option key={c} value={c} />)}</datalist>
        <Toggle checked={f.notify} onChange={(v) => setF((x) => ({ ...x, notify: v }))}
          title={t('portal.staff.forms.customer.notifyTitle')} text={t('portal.staff.forms.customer.notifyText')} />
      </div>
      {error && <p className="pt-error">{error}</p>}
      <div className="pt-actions">
        <button className="btn btn--small" disabled={busy}><Icon name="check" /> {t('portal.staff.forms.customer.add')}</button>
        <button type="button" className="btn btn--small btn--ghost" disabled={busy} onClick={onCancel}>{t('portal.staff.common.cancel')}</button>
      </div>
    </form>
  );
}

export function StaffOrderForm({ onDone, onCancel }) {
  const { t } = useTranslation();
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
  const total = items.reduce((sum, l) => sum + byId[l.product_id].price_pence * l.qty, 0);
  const setLine = (i, k, v) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const { busy, error, setError, submit } = useSubmit(async () => {
    if (!userId) throw new Error(t('portal.staff.forms.order.chooseCustomer'));
    if (!items.length) throw new Error(t('portal.staff.forms.order.addProduct'));
    return api.staffOrder({ user_id: Number(userId), items, note, notify });
  }, (o) => onDone(t('portal.staff.forms.order.placed', { ref: o.ref })));
  const cust = customers?.find((c) => String(c.user_id) === userId);
  return (
    <form className="pt-pform" onSubmit={submit} noValidate>
      <div className="pt-pform__grid">
        <Field label={t('portal.staff.forms.order.customer')} req wide>
          <select value={userId} onChange={(e) => { setUserId(e.target.value); setError(''); }} disabled={!customers}>
            <option value="">{customers ? (customers.length ? t('portal.staff.forms.order.chooseApproved') : t('portal.staff.forms.order.noApproved')) : t('portal.staff.common.loading')}</option>
            {(customers || []).map((c) => <option key={c.user_id} value={c.user_id}>{c.company_name} · {c.email}</option>)}
          </select>
        </Field>
      </div>
      {cust && !cust.terms_signed && <p className="pt-note">{t('portal.staff.forms.order.unsigned')}</p>}
      <div className="pt-olines">
        {lines.map((l, i) => {
          const p = byId[l.product_id];
          return (
            <div className="pt-oline" key={i}>
              <Field label={i ? t('portal.staff.forms.order.productN', { n: i + 1 }) : t('portal.staff.forms.order.product')} req={!i}>
                <select value={l.product_id} onChange={(e) => setLine(i, 'product_id', e.target.value)} disabled={!products}>
                  <option value="">{products ? t('portal.staff.forms.order.chooseProduct') : t('portal.staff.common.loading')}</option>
                  {(products || []).map((x) => (
                    <option key={x.id} value={x.id}>{x.name}{x.platform ? ` · ${x.platform}` : ''} · {money(x.price_pence)}{x.active ? '' : t('portal.staff.forms.order.hidden')}</option>
                  ))}
                </select>
              </Field>
              <Field label={t('portal.staff.forms.order.quantity')} req={!i} hint={p ? (p.stock > 0 ? t('portal.staff.forms.order.free', { count: p.stock }) : t('portal.staff.forms.order.preorder')) : ''}>
                <input inputMode="numeric" pattern="[0-9]*" value={l.qty} onChange={(e) => setLine(i, 'qty', e.target.value.replace(/\D/g, '').slice(0, 6) && String(Math.min(5000, Number(e.target.value.replace(/\D/g, '').slice(0, 6)))))} />
              </Field>
              {lines.length > 1 && (
                <button type="button" className="pt-iconbtn" aria-label={t('portal.staff.forms.order.removeLine')} title={t('portal.staff.forms.order.removeLine')}
                  onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Icon name="x" /></button>
              )}
            </div>
          );
        })}
        <button type="button" className="btn btn--small btn--ghost" onClick={() => setLines((ls) => [...ls, { product_id: '', qty: '1' }])}>
          <Icon name="plus" /> {t('portal.staff.forms.order.addAnother')}
        </button>
      </div>
      <div className="pt-pform__grid">
        <Field label={t('portal.staff.forms.order.note')} wide hint={t('portal.staff.forms.order.noteHint')}><input maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <div className="pt-margin"><span>{t('portal.staff.forms.order.total')}</span><strong>{money(total)}</strong></div>
        <Toggle checked={notify} onChange={setNotify} title={t('portal.staff.forms.order.notifyTitle')} text={t('portal.staff.forms.order.notifyText')} />
      </div>
      {error && <p className="pt-error">{error}</p>}
      <div className="pt-actions">
        <button className="btn btn--small" disabled={busy}><Icon name="check" /> {t('portal.staff.forms.order.place')}</button>
        <button type="button" className="btn btn--small btn--ghost" disabled={busy} onClick={onCancel}>{t('portal.staff.common.cancel')}</button>
      </div>
    </form>
  );
}
