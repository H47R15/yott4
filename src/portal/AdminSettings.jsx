// Staff: company, VAT and bank details printed on pro formas and invoices. Every change is audited.
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from './api.js';
import { Empty, Icon, fmtDate } from './ui.jsx';

// Labels, notes, placeholders and help come from portal.staff.settings (sections.<id>, fields.<key>, <key>_placeholder, <key>_help).
const SECTIONS = [
  {
    id: 'company',
    fields: [
      ['legal_name', { req: true, placeholder: true, help: true }],
      ['trading_name', { placeholder: 'Yotta', help: true }],
      ['company_number', { placeholder: 'NA-1234567' }],
      ['share_capital', { placeholder: true }],
      ['address', { area: true, req: true }],
      ['email'],
      ['pec', { placeholder: 'yott4@pec.it' }],
      ['phone'],
      ['website'],
    ],
  },
  {
    id: 'vat',
    fields: [
      ['vat_number', { placeholder: 'IT01234567890', mono: true }],
      ['tax_code', { placeholder: true, mono: true }],
    ],
  },
  {
    id: 'bank',
    bank: true,
    fields: [
      ['bank_account_name', { placeholder: true, help: true }],
      ['bank_name'],
      ['iban', { placeholder: 'IT60 X054 2811 1010 0000 0123 456', mono: true, wide: true }],
      ['bic', { mono: true }],
    ],
  },
  {
    id: 'invoicing',
    fields: [
      ['payment_terms_days', { placeholder: '30' }],
      ['invoice_note', { area: true, placeholder: true }],
    ],
  },
];

const KEYS = new Set(SECTIONS.flatMap((s) => s.fields.map(([k]) => k)));

export default function AdminSettings() {
  const { t } = useTranslation();
  const F = (k) => t(`portal.staff.settings.fields.${k}`);
  const ph = (k, v) => (v === true ? F(`${k}_placeholder`) : v);
  const [data, setData] = useState(null);
  const [form, setForm] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');

  const apply = (d) => { setData(d); setForm(d.values); };
  useEffect(() => { api.settings().then(apply).catch((e) => setError(e.message)); }, []);
  useEffect(() => { if (!flash) return undefined; const t = setTimeout(() => setFlash(''), 5000); return () => clearTimeout(t); }, [flash]);

  const dirty = data && Object.keys(form).filter((k) => form[k] !== data.values[k]);
  const bankDirty = dirty?.some((k) => SECTIONS[2].fields.some(([f]) => f === k));

  async function save(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      apply(await api.saveSettings(Object.fromEntries(dirty.map((k) => [k, form[k]]))));
      setFlash(bankDirty ? t('portal.staff.settings.savedBank') : t('portal.staff.common.saved'));
    } catch (err) { setError(err.message); }
    setBusy(false);
  }

  if (!data) return <section className="pt-panel">{error ? <p className="pt-error">{error}</p> : <Empty icon="settings" title={t('portal.staff.common.loading')} text="" />}</section>;

  return (
    <form onSubmit={save} className="pt-settings">
      <div className="pt-checks">
        <span className={data.bankReady ? 'is-ok' : 'is-todo'}><Icon name={data.bankReady ? 'check' : 'x'} /> {data.bankReady ? t('portal.staff.settings.bankReady') : t('portal.staff.settings.noBank')}</span>
        <span className="is-ok"><Icon name="check" /> {data.vatRegistered ? t('portal.staff.settings.vatSet', { vat: data.values.vat_number }) : t('portal.staff.settings.noVat')}</span>
        <span className="is-ok"><Icon name="check" /> {t('portal.staff.settings.locked')}</span>
      </div>

      {SECTIONS.map((sec) => (
        <section key={sec.id} className={`pt-panel ${sec.bank ? 'pt-panel--bank' : ''}`}>
          <header><h3>{t(`portal.staff.settings.sections.${sec.id}.title`)}</h3>{sec.bank && <span className="pt-chip">{t('portal.staff.settings.audited')}</span>}</header>
          <p className="pt-note pt-note--plain">{t(`portal.staff.settings.sections.${sec.id}.note`)}</p>
          <div className="pt-setgrid">
            {sec.fields.map(([k, o = {}]) => (
              <label key={k} className={`pt-field ${o.area ? 'pt-field--wide' : o.wide ? 'pt-field--2' : ''}`}>
                <span>{F(k)}{o.req && <i> *</i>}</span>
                {o.area
                  ? <textarea rows={o.req ? 5 : 2} value={form[k] ?? ''} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))} placeholder={ph(k, o.placeholder)}
                    aria-describedby={o.help ? `set-help-${k}` : undefined} />
                  : <input value={form[k] ?? ''} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))} placeholder={ph(k, o.placeholder)}
                    className={o.mono ? 'pt-mono' : ''} autoComplete="off" spellCheck={false} aria-describedby={o.help ? `set-help-${k}` : undefined} />}
                {o.help && <small id={`set-help-${k}`} className="pt-field__help">{F(`${k}_help`)}</small>}
              </label>
            ))}
          </div>
        </section>
      ))}

      <div className="pt-savebar">
        {error && <p className="pt-error">{error}</p>}
        {flash && <p className="pt-flash" role="status"><Icon name="check" /> {flash}</p>}
        <button className="btn" disabled={busy || !dirty.length}>{busy ? t('portal.staff.settings.saving') : dirty.length ? t('portal.staff.settings.saveChanges', { count: dirty.length }) : t('portal.staff.settings.allSaved')}</button>
      </div>

      <section className="pt-panel">
        <header><h3>{t('portal.staff.settings.log')}</h3><span className="pt-chip">{t('portal.staff.settings.last30')}</span></header>
        {!data.audit.length ? <p className="pt-note pt-note--plain">{t('portal.staff.settings.noChanges')}</p> : (
          <div className="pt-table pt-table--stack" role="table">
            <div className="pt-tr pt-tr--audit pt-th" role="row"><span>{t('portal.staff.settings.cols.setting')}</span><span>{t('portal.staff.settings.cols.from')}</span><span>{t('portal.staff.settings.cols.to')}</span><span>{t('portal.staff.settings.cols.by')}</span><span>{t('portal.staff.settings.cols.when')}</span></div>
            {data.audit.map((a, i) => (
              <div className="pt-tr pt-tr--audit" role="row" key={i}>
                <span className="pt-td-main">{KEYS.has(a.key) ? F(a.key) : a.key}</span>
                <span data-label={t('portal.staff.settings.cols.from')} title={a.old_value}>{a.old_value || t('portal.staff.common.empty')}</span>
                <span data-label={t('portal.staff.settings.cols.to')} title={a.new_value}>{a.new_value || t('portal.staff.common.empty')}</span>
                <span data-label={t('portal.staff.settings.cols.by')}>{a.changed_by}</span>
                <span data-label={t('portal.staff.settings.cols.when')}>{fmtDate(a.changed_at)}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </form>
  );
}
