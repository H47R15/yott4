import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import FilamentFlow from '../horizonx/FilamentFlow.jsx';
import LogoMark from '../LogoMark.jsx';
import LangSwitch from '../i18n/LangSwitch.jsx';
import { api, docUrl, panelFor, uploadDocument } from './api.js';
import { useTurnstile } from './turnstile.js';
import './portal.css';

const P = 'portal.onboarding';
// [stored value (English, what the server keeps), label key]
const BUSINESS_TYPES = [['Independent retailer', 'independent'], ['Online retailer', 'online'], ['Retail chain', 'chain'],
  ['Distributor or wholesaler', 'distributor'], ['Marketplace seller', 'marketplace'], ['Other', 'other']];
const VOLUMES = [['Under 1.000 € a month', 'under1k'], ['1.000 € to 5.000 € a month', '1kTo5k'],
  ['5.000 € to 20.000 € a month', '5kTo20k'], ['Over 20.000 € a month', 'over20k']];
const INTERESTS = [['New releases', 'newReleases'], ['Pre-orders', 'preorders'], ['Back catalogue', 'backCatalogue'],
  ['Collector editions', 'collector'], ['Storage', 'storage'], ['Shipping / dropshipping', 'shipping']];
const labelFor = (list, group, value, t) => {
  const hit = list.find(([v]) => v === value);
  return hit ? t(`${P}.options.${group}.${hit[1]}`) : value;
};

const EMPTY = {
  business_form: '', country: 'Italy',
  company_name: '', business_type: '', company_number: '', vat_number: '', sdi_code: '', website: '',
  contact_name: '', job_title: '', phone: '', address: '', city: '', postcode: '',
  monthly_volume: '', interests: '', message: '',
};
// VIES country codes (Greece is EL) for EU businesses outside Italy
const EU = [['AT', 'Austria'], ['BE', 'Belgium'], ['BG', 'Bulgaria'], ['HR', 'Croatia'], ['CY', 'Cyprus'], ['CZ', 'Czechia'],
  ['DK', 'Denmark'], ['EE', 'Estonia'], ['FI', 'Finland'], ['FR', 'France'], ['DE', 'Germany'], ['EL', 'Greece'], ['HU', 'Hungary'],
  ['IE', 'Ireland'], ['LV', 'Latvia'], ['LT', 'Lithuania'], ['LU', 'Luxembourg'], ['MT', 'Malta'], ['NL', 'Netherlands'],
  ['PL', 'Poland'], ['PT', 'Portugal'], ['RO', 'Romania'], ['SK', 'Slovakia'], ['SI', 'Slovenia'], ['ES', 'Spain'], ['SE', 'Sweden']];
// Countries outside the EU for the "outside the EU" form, named by the browser in English (the name is what we store).
const REGIONS = ('AD AE AF AG AI AL AM AO AR AS AU AW AZ BA BB BD BF BH BI BJ BM BN BO BR BS BT BW BY BZ CA CD CF CG CH CI CK CL CM CN CO CR CU CV CW '
  + 'DJ DM DO DZ EC EG ER ET FJ FO GA GB GD GE GG GH GI GL GM GN GQ GT GU GW GY HK HN HT ID IL IM IN IQ IR IS JE JM JO JP '
  + 'KE KG KH KI KM KN KR KW KY KZ LA LB LC LI LK LR LS LY MA MC MD ME MG MH MK ML MM MN MO MR MU MV MW MX MY MZ NA NC NE NG NI NO NP NR NZ '
  + 'OM PA PE PF PG PH PK PR PS PW PY QA RS RU RW SA SB SC SD SG SL SM SN SO SR SS ST SV SX SY SZ TC TD TG TH TJ TL TM TN TO TR TT TV TW TZ '
  + 'UA UG US UY UZ VA VC VE VG VI VN VU WS XK YE ZA ZM ZW').split(' ');
const OVERSEAS_CODE = {}; // English name -> region code, so the list can be shown in the reader's language
const OVERSEAS = (() => {
  let name = (c) => c;
  try { const n = new Intl.DisplayNames(['en-GB'], { type: 'region' }); name = (c) => n.of(c); } catch { /* old browser: codes */ }
  for (const c of REGIONS) if (!(name(c) in OVERSEAS_CODE)) OVERSEAS_CODE[name(c)] = c;
  return [...new Set(REGIONS.map(name))].sort((a, b) => a.localeCompare(b, 'en-GB'));
})();
const localeOf = (lang) => (lang === 'it' ? 'it-IT' : 'en-GB');
// A stored (English) country name shown in the reader's language; English stays as stored.
function countryLabel(country, lang) {
  if (!country || lang !== 'it') return country;
  const code = country === 'Italy' ? 'IT' : ((EU.find(([, n]) => n === country) || [])[0] || OVERSEAS_CODE[country]);
  if (!code) return country;
  try { return new Intl.DisplayNames([localeOf(lang)], { type: 'region' }).of(code === 'EL' ? 'GR' : code) || country; } catch { return country; }
}
const ccFor = (country) => (country === 'Italy' ? 'IT' : (EU.find(([, n]) => n === country) || [''])[0]);
// 'IT 012 345 678 90' -> 'IT01234567890'. A bare number gets the country's prefix.
const cleanVat = (v, cc) => { const n = v.toUpperCase().replace(/[^0-9A-Z]/g, ''); return /^[A-Z]{2}/.test(n) ? n.replace(/^GR/, 'EL') : (n ? cc + n : ''); };
function pivaOk(n) {
  if (!/^\d{11}$/.test(n)) return false;
  let t = 0;
  for (let i = 0; i < 10; i += 1) { let d = +n[i]; if (i % 2) { d *= 2; if (d > 9) d -= 9; } t += d; }
  return (10 - (t % 10)) % 10 === +n[10];
}
// Clears the name and address fields that still hold what a previous register match filled in.
// Anything the customer typed over is kept.
function clearFromReg(prev, reg) {
  if (!reg) return prev;
  const a = reg.address || {};
  const next = { ...prev };
  if (reg.name && prev.company_name === reg.name) next.company_name = '';
  if (prev.address && prev.address === [a.line1, a.line2].filter(Boolean).join(', ')) next.address = '';
  if (prev.city && prev.city === [a.city, a.province && `(${a.province})`].filter(Boolean).join(' ')) next.city = '';
  if (prev.postcode && prev.postcode === a.postcode) next.postcode = '';
  return next;
}
// VIES address -> our address, town and CAP fields (town as 'Napoli (NA)').
const officeOf = (a = {}) => ({
  address: [a.line1, a.line2].filter(Boolean).join(', '),
  city: [a.city, a.province && `(${a.province})`].filter(Boolean).join(' '),
  postcode: a.postcode || '',
});
const vatLooksOk = (v, cc) => v.startsWith(cc) && (cc === 'IT' ? pivaOk(v.slice(2)) : /^[A-Z]{2}[0-9A-Z]{2,13}$/.test(v));

function RegisterCard({ reg }) {
  const { t } = useTranslation();
  return (
    <div className="pt-register is-ok">
      <div className="pt-register__head">
        <span className="pt-doc__tick" aria-hidden="true" />
        <div>
          <strong>{reg.name || `${reg.number.slice(0, 2)} ${reg.number.slice(2)}`}</strong>
          <span>{t(reg.name ? `${P}.register.valid` : `${P}.register.validNoName`)}</span>
        </div>
        <a href="https://ec.europa.eu/taxation_customs/vies/" target="_blank" rel="noreferrer">VIES ↗</a>
      </div>
    </div>
  );
}

// Two columns; a half-width item left alone on its row takes the whole row, so there are no empty cells.
function Summary({ items }) {
  const rows = items.filter(Boolean);
  let col = 0;
  const cells = rows.map(([k, v, full], i) => {
    let wide = full;
    if (!wide && col === 0 && (i === rows.length - 1 || rows[i + 1][2])) wide = true;
    col = wide ? 0 : (col + 1) % 2;
    return <div key={k} className={wide ? 'is-full' : ''}><dt>{k}</dt><dd>{v}</dd></div>;
  });
  return <dl className="pt-summary">{cells}</dl>;
}

const kb = (n, lang) => (n > 1048576
  ? `${(n / 1048576).toLocaleString(localeOf(lang), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`
  : `${Math.max(1, Math.round(n / 1024)).toLocaleString(localeOf(lang))} KB`);

// Document names and help come from the server in English; shown in the reader's language by kind.
const docText = (d, t) => ({
  ...d,
  label: t(`${P}.docs.${d.kind}.label`, { defaultValue: d.label }),
  help: d.unlistedHelp ? t(`${P}.docs.unlistedHelp`) : t(`${P}.docs.${d.kind}.help`, { defaultValue: d.help }),
});

function DocSlot({ doc, files, onAdd, onRemove }) {
  const { t, i18n } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function pick(e) {
    const list = [...e.target.files];
    e.target.value = '';
    if (!list.length) return;
    setBusy(true); setError('');
    try { for (const f of list) onAdd(await uploadDocument(doc.kind, f)); }
    catch (err) { setError(err.message); }
    setBusy(false);
  }
  const done = files.length > 0;
  return (
    <div className={`pt-doc ${done ? 'is-done' : ''}`}>
      <div className="pt-doc__head">
        <span className="pt-doc__tick" aria-hidden="true" />
        <div>
          <strong>{doc.label}{doc.required ? <i aria-hidden="true"> *</i> : <em> {t(`${P}.optional`)}</em>}</strong>
          <span>{doc.help}</span>
        </div>
        <label className={`pt-doc__btn ${busy ? 'is-busy' : ''}`}>
          {busy ? <span className="pt-spin" /> : done ? t(`${P}.docs.addAnother`) : t(`${P}.docs.upload`)}
          <input type="file" accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png" multiple disabled={busy} onChange={pick} />
        </label>
      </div>
      {files.length > 0 && (
        <ul className="pt-doc__files">
          {files.map((f) => (
            <li key={f.id}>
              <a href={docUrl.kyc(f.id)} target="_blank" rel="noreferrer">{f.filename}</a>
              <span>{kb(f.size, i18n.resolvedLanguage)}</span>
              <button type="button" className="pt-link" onClick={() => onRemove(f.id)}>{t(`${P}.docs.remove`)}</button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="pt-error" role="alert">{error}</p>}
    </div>
  );
}

const fmtDate = (ts, lang) => new Date(ts * 1000).toLocaleDateString(localeOf(lang), { day: 'numeric', month: 'long', year: 'numeric' });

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
        {options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label>
  );
}

function ApplicationForm({ initial, email, siteKey, lookup, rules, documents, onDone }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;
  const euOptions = useMemo(() => EU.map(([c, n]) => [c, n, countryLabel(n, lang)])
    .sort((a, b) => a[2].localeCompare(b[2], localeOf(lang))), [lang]);
  const overseasOptions = useMemo(() => OVERSEAS.map((n) => [n, countryLabel(n, lang)])
    .sort((a, b) => a[1].localeCompare(b[1], localeOf(lang))), [lang]);
  const human = useTurnstile(siteKey, 'application');
  const [form, setForm] = useState({ ...EMPTY, ...initial });
  const [docs, setDocs] = useState(documents || []);
  const [declared, setDeclared] = useState(false);
  const [reg, setReg] = useState(null);
  // manual: the register couldn't be reached, so they type the details in and we check by hand.
  const [regState, setRegState] = useState({ busy: false, error: '', manual: false });
  const found = useRef({}); // number -> result: the same number is never asked for twice
  const fdef0 = rules.forms.find((f) => f.key === form.business_form);
  const viaVat = !!fdef0?.vat_required; // Italian and EU businesses: start from the VAT number
  const italian = fdef0?.country === 'IT';
  const registerForm = form.business_form === 'it_company' || form.business_form === 'eu';
  const cc = italian ? 'IT' : ccFor(form.country);
  const number = cleanVat(form.vat_number || '', cc);
  const numberOk = !!cc && vatLooksOk(number, cc);
  // Everything below the VAT number stays locked until VIES confirms it (or VIES is down and they fill it in by hand).
  const overseas = form.business_form === 'overseas';
  const locked = (viaVat && lookup && !regState.manual && !reg) || (overseas && !OVERSEAS.includes(form.country));

  async function findCompany() {
    if (!numberOk || regState.busy) return;
    if (found.current[number]) { applyCompany(found.current[number]); return; }
    setRegState({ busy: true, error: '', manual: false });
    try {
      const r = await api.companyLookup(number, cc);
      found.current[number] = r;
      applyCompany(r);
    } catch (err) {
      setReg(null);
      // 4xx: their number is wrong, fix it. 5xx: the register is down, let them carry on by hand.
      // 409 for an Italian number: the checksum is fine but it isn't on VIES, so they fill in by hand and we check.
      // unlisted: we'll need the certificato di attribuzione to check the number by hand.
      const unlisted = italian && err.status === 409;
      setRegState({ busy: false, error: err.message, manual: err.status >= 500 || unlisted, unlisted });
    }
  }

  function applyCompany(r) {
      setReg(r);
      setRegState({ busy: false, error: '', manual: false });
      const o = officeOf(r.address);
      // Companies: the registered office from VIES replaces anything typed (parts VIES lacks stay editable).
      // Sole traders: it's only a sensible default; they can change it to where they trade from.
      // Only when VIES's address split cleanly into street, town and postcode (not e.g. '110 00 Praha 1').
      const office = registerForm && !!r.name && !!r.address?.city && !!r.address?.postcode;
      setForm((f) => ({
        ...f, vat_number: r.number, company_name: r.name || f.company_name,
        address: office ? o.address || f.address : f.address || o.address,
        city: office ? o.city || f.city : f.city || o.city,
        postcode: office ? o.postcode || f.postcode : f.postcode || o.postcode,
      }));
  }

  // Fields VIES filled in for a company are not editable, so they always match the register.
  // Italian numbers not on VIES, and countries that share no name (like Germany), stay editable.
  const officeParsed = !!reg?.address?.city && !!reg?.address?.postcode;
  const fromRegister = (part) => registerForm && !!reg?.name && (part === 'name' || (officeParsed && !!reg.address?.[part]));

  // Changing the number or country after a match locks the form again until they look it up.
  const setNumber = (v) => {
    if (reg && cleanVat(v, cc) !== reg.number) {
      setForm((f) => ({ ...clearFromReg(f, reg), vat_number: v })); setError(''); setReg(null);
    } else set('vat_number', v);
    if (regState.error || regState.manual) setRegState({ busy: false, error: '', manual: false });
  };
  // A VAT number typed for one country doesn't belong to another: clear it with the details it found.
  const setCountry = (v) => {
    if (v === form.country) return;
    setForm((f) => ({ ...clearFromReg(f, reg), country: v, vat_number: '' }));
    if (reg) { setError(''); setReg(null); }
    if (regState.error || regState.manual) setRegState({ busy: false, error: '', manual: false });
  };
  const pickForm = (key) => {
    if (key === form.business_form) return;
    const f = rules.forms.find((x) => x.key === key);
    const sameGroup = (f.country || 'X') === (fdef0?.country || 'Y');
    setForm((prev) => {
      let next = { ...prev, business_form: key };
      if (f.country === 'IT') next.country = 'Italy';
      else if (prev.country === 'Italy') next.country = '';
      if (!sameGroup) {
        if (f.country !== 'IT') next.country = '';
        // A number and details found for one kind of business don't belong to another.
        next = { ...clearFromReg(next, reg), vat_number: '' };
      }
      return next;
    });
    if (!sameGroup) { setReg(null); setRegState({ busy: false, error: '', manual: false }); }
    // Sole trader to company with the number already found: the registered office now comes from VIES.
    else if (reg?.name && (key === 'it_company' || key === 'eu')) {
      const o = officeOf(reg.address);
      setForm((f) => ({ ...f, address: o.address || f.address, city: o.city || f.city, postcode: o.postcode || f.postcode }));
    }
  };

  // Editing a saved application: look its number up once, so they aren't locked out of their own form.
  useEffect(() => {
    if (viaVat && lookup && numberOk && !reg) findCompany();
  }, [viaVat, lookup]); // eslint-disable-line react-hooks/exhaustive-deps
  const fdef = rules.forms.find((f) => f.key === form.business_form);
  const needed = (form.business_form ? rules.docs[form.business_form][form.vat_number.trim() ? 'vat' : 'novat'] : [])
    .map((d) => (regState.unlisted && d.kind === rules.unlistedVatDoc
      ? { ...d, required: true, help: "VIES doesn't list your Partita IVA, so we check it by hand: upload the certificato di attribuzione della Partita IVA.", unlistedHelp: true }
      : d));
  const shown = needed.map((d) => docText(d, t));
  const missing = shown.filter((d) => d.required && !docs.some((f) => f.kind === d.kind));
  const removeDoc = async (id) => {
    try { await api.removeDocument(id); setDocs((d) => d.filter((x) => x.id !== id)); }
    catch (err) { setError(err.message); }
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k, v) => { setForm((f) => ({ ...f, [k]: v })); setError(''); };
  const picked = form.interests ? form.interests.split(', ') : [];
  const toggle = (i) => set('interests', (picked.includes(i) ? picked.filter((x) => x !== i) : [...picked, i]).join(', '));

  async function submit(e) {
    e.preventDefault();
    if (!form.business_form) { setError(t(`${P}.form.errChooseForm`)); return; }
    if (!e.currentTarget.checkValidity()) { e.currentTarget.reportValidity(); return; }
    if (missing.length) { setError(t(`${P}.form.errUpload`, { list: missing.map((d) => d.label).join(', ') })); return; }
    if (!declared) { setError(t(`${P}.form.errDeclare`)); return; }
    setBusy(true);
    try { await api.submitApplication({ ...form, declared, turnstile: await human.getToken() }); onDone(); }
    catch (err) {
      // The server checks the number with VIES again; if VIES doesn't list it there, show the certificate as required.
      const cert = needed.find((d) => d.kind === rules.unlistedVatDoc);
      // The server replies in the visitor's language ("Please upload: ..." or "Carica: ..."), naming documents in lower case.
      const msg = (err.message || '').toLowerCase();
      if (err.status === 400 && cert && /^(please upload|carica):/.test(msg) && msg.includes(cert.label.toLowerCase())) {
        setRegState((r) => ({ ...r, unlisted: true }));
      }
      setError(err.message); setBusy(false);
    }
  }

  return (
    <form className="pt-apply" onSubmit={submit} noValidate>
      <fieldset>
        <legend>{t(`${P}.form.howRegistered`)}</legend>
        <div className="pt-forms pt-field--wide" role="radiogroup" aria-label={t(`${P}.form.registrationAria`)}>
          {rules.forms.map((f) => (
            <button type="button" key={f.key} role="radio" aria-checked={form.business_form === f.key}
              className={form.business_form === f.key ? 'is-on' : ''} onClick={() => pickForm(f.key)}>
              <strong>{t(`${P}.forms.${f.key}.label`, { defaultValue: f.label })}</strong><span>{t(`${P}.forms.${f.key}.hint`, { defaultValue: '' })}</span>
            </button>
          ))}
        </div>
      </fieldset>

      {form.business_form && <>
      {viaVat && (
        <fieldset>
          <legend>{t(`${P}.form.findCompanyLegend`)}</legend>
          <div className="pt-field--wide pt-lookup">
            {!italian && (
              <label className="pt-field">
                <span>{t(`${P}.form.countryOfRegistration`)}<i aria-hidden="true"> *</i></span>
                <select required value={EU.some(([, n]) => n === form.country) ? form.country : ''} onChange={(e) => setCountry(e.target.value)}>
                  <option value="" disabled>{t(`${P}.form.chooseCountry`)}</option>
                  {euOptions.map(([c, n, label]) => <option key={c} value={n}>{label}</option>)}
                </select>
              </label>
            )}
            <div className="pt-lookup__row">
              <label className="pt-field">
                <span>{italian ? t(`${P}.form.partitaIva`) : t(`${P}.form.vatNumber`)}<i aria-hidden="true"> *</i></span>
                <input name="vat_number" required value={form.vat_number} autoComplete="off" spellCheck={false} autoFocus={italian}
                  autoCapitalize="characters" autoCorrect="off" enterKeyHint="search"
                  placeholder={italian ? t(`${P}.form.vatPlaceholderIt`) : t(`${P}.form.vatPlaceholder`, { cc: cc || 'FR' })}
                  onChange={(e) => setNumber(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (lookup) findCompany(); } }} />
              </label>
              {lookup && (
                <button type="button" className="btn pt-lookup__btn" disabled={!numberOk || regState.busy || (reg && reg.number === number)} onClick={findCompany}>
                  {regState.busy ? <span className="pt-spin" /> : t(`${P}.form.findCompany`)}
                </button>
              )}
            </div>
            {regState.error && <p className="pt-error" role="alert">{regState.error}{regState.manual ? ` ${t(`${P}.form.fillInBelow`)}` : ''}</p>}
            {!regState.busy && !reg && !regState.error && lookup && (
              <p className="pt-lookup__note">{numberOk ? t(`${P}.form.noteReady`)
                : italian ? t(`${P}.form.noteItalian`)
                  : t(`${P}.form.noteEu`)}</p>
            )}
            {reg && <RegisterCard reg={reg} />}
          </div>
        </fieldset>
      )}

      {overseas && (
        <fieldset>
          <legend>{t(`${P}.form.whereRegistered`)}</legend>
          <label className="pt-field pt-field--wide">
            <span>{t(`${P}.form.countryOfRegistration`)}<i aria-hidden="true"> *</i></span>
            <select required value={OVERSEAS.includes(form.country) ? form.country : ''} onChange={(e) => setCountry(e.target.value)}>
              <option value="" disabled>{t(`${P}.form.chooseCountry`)}</option>
              {overseasOptions.map(([c, label]) => <option key={c} value={c}>{label}</option>)}
            </select>
          </label>
        </fieldset>
      )}

      <fieldset className="pt-gate" disabled={locked} aria-hidden={locked || undefined}>
      <fieldset>
        <legend>{t(`${P}.form.yourCompany`)}</legend>
        <Field label={form.business_form === 'it_sole' ? t(`${P}.form.tradingName`) : t(`${P}.form.companyName`)} name="company_name" form={form} set={set} required wide autoComplete="organization" minLength={2}
          disabled={fromRegister('name')} readOnly={!!reg?.name}
          title={reg?.name ? t(`${P}.form.fromVies`) : undefined} />
        <Select label={t(`${P}.form.businessType`)} name="business_type" form={form} set={set} required placeholder={t(`${P}.form.chooseOne`)}
          options={BUSINESS_TYPES.map(([v, k]) => [v, t(`${P}.options.businessTypes.${k}`)])} />
        {fdef?.number_label && <Field label={t(`${P}.forms.${fdef.key}.number`, { defaultValue: fdef.number_label })} name="company_number" form={form} set={set} required maxLength={20}
          autoCapitalize="characters" autoCorrect="off" spellCheck={false} />}
        {!viaVat && <Field label={t(`${P}.form.vatOrTax`)} name="vat_number" form={form} set={set} placeholder={t(`${P}.form.ifRegistered`)} maxLength={20}
          autoCapitalize="characters" autoCorrect="off" spellCheck={false} />}
        {italian && <Field label={t(`${P}.form.sdi`)} name="sdi_code" form={form} set={set} required
          placeholder={t(`${P}.form.sdiPlaceholder`)} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} />}
        <Field label={t(`${P}.form.website`)} name="website" form={form} set={set} placeholder={t(`${P}.optional`)} inputMode="url" autoComplete="url"
          autoCapitalize="none" autoCorrect="off" spellCheck={false} />
      </fieldset>

      <fieldset>
        <legend>{t(`${P}.form.personOrdering`)}</legend>
        <Field label={t(`${P}.form.fullNameId`)} name="contact_name" form={form} set={set} required autoComplete="name" autoCapitalize="words" minLength={2} />
        <Field label={form.business_form === 'it_sole' ? t(`${P}.form.roleSole`) : t(`${P}.form.roleCompany`)} name="job_title" form={form} set={set} required minLength={2} autoComplete="organization-title" />
        <Field label={t(`${P}.form.phone`)} name="phone" form={form} set={set} required type="tel" inputMode="tel" autoComplete="tel" minLength={6} />
        <label className="pt-field pt-field--wide">
          <span>{t(`${P}.form.email`)}</span>
          <input type="email" value={email} disabled />
        </label>
      </fieldset>

      <fieldset>
        <legend>{fromRegister('line1') ? t(`${P}.form.registeredOffice`) : t(`${P}.form.businessAddress`)}</legend>
        {fromRegister('line1') && <p className="pt-apply__note pt-field--wide">
          {italian ? t(`${P}.form.officeNoteIt`) : t(`${P}.form.officeNote`)}</p>}
        <Field label={t(`${P}.form.address`)} name="address" form={form} set={set} required wide autoComplete="street-address" minLength={3} disabled={fromRegister('line1')} />
        <Field label={italian ? t(`${P}.form.townIt`) : t(`${P}.form.town`)} name="city" form={form} set={set} required autoComplete="address-level2" autoCapitalize="words" disabled={fromRegister('city')} />
        <Field label={italian ? t(`${P}.form.cap`) : t(`${P}.form.postcode`)} name="postcode" form={form} set={set} required autoComplete="postal-code" minLength={2} maxLength={12} disabled={fromRegister('postcode')}
          inputMode={italian ? 'numeric' : undefined} autoCapitalize="characters" autoCorrect="off" spellCheck={false} />
      </fieldset>

      <fieldset>
        <legend>{t(`${P}.form.documents`)}</legend>
        <p className="pt-apply__note pt-field--wide">
          {t(`${P}.form.documentsNote`)}
        </p>
        <div className="pt-docs-list pt-field--wide">
          {shown.map((d) => (
            <DocSlot key={d.kind} doc={d} files={docs.filter((f) => f.kind === d.kind)}
              onAdd={(f) => setDocs((x) => [...x, f])} onRemove={removeDoc} />
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>{t(`${P}.form.whatToBuy`)}</legend>
        <div className="pt-chips pt-field--wide" role="group" aria-label={t(`${P}.form.interestsAria`)}>
          {INTERESTS.map(([i, k]) => (
            <button type="button" key={i} className={picked.includes(i) ? 'is-on' : ''} aria-pressed={picked.includes(i)} onClick={() => toggle(i)}>{t(`${P}.options.interests.${k}`)}</button>
          ))}
        </div>
        <Select label={t(`${P}.form.volume`)} name="monthly_volume" form={form} set={set} placeholder={t(`${P}.optional`)}
          options={VOLUMES.map(([v, k]) => [v, t(`${P}.options.volumes.${k}`)])} />
        <label className="pt-field pt-field--wide">
          <span>{t(`${P}.form.anythingElse`)}</span>
          <textarea rows={3} value={form.message} maxLength={1000} onChange={(e) => set('message', e.target.value)} placeholder={t(`${P}.optional`)} />
        </label>
      </fieldset>

      <label className="pt-declare">
        <input type="checkbox" checked={declared} onChange={(e) => { setDeclared(e.target.checked); setError(''); }} />
        <span>{t(`${P}.form.declaration`)}</span>
      </label>
      </fieldset>
      </>}

      <div className="pt-ts" ref={human.box} />
      {error && <p className="pt-error" role="alert">{error}</p>}
      <button className="btn pt-btn" type="submit" disabled={busy || !form.business_form || locked}>
        {busy ? <span className="pt-spin" /> : <>{t(`${P}.form.submit`)} <span className="btn__arrow">→</span></>}
      </button>
    </form>
  );
}

export default function Welcome() {
  const { t, i18n } = useTranslation();
  const [me, setMe] = useState(null);
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(false);
  const [ready, setReady] = useState(false);
  const [siteKey, setSiteKey] = useState(null);
  const [lookup, setLookup] = useState(false);

  const load = () => api.application().then((d) => {
    if (d.status === 'approved') { location.replace(d.home || '/terms'); return; }
    setData(d);
    setEditing(d.status === 'new');
  });

  useEffect(() => {
    api.config().then((c) => { setSiteKey(c.turnstileSiteKey); setLookup(!!c.companyLookup); }).catch(() => {});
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

  useEffect(() => { document.title = t(`${P}.welcome.docTitle`); }, [t, i18n.resolvedLanguage]);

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
        <a className="logo" href="/" aria-label={t(`${P}.home`)}>
          <LogoMark />
          <span className="logo__text"><small>{t(`${P}.portal`)}</small></span>
        </a>
        {me && (
          <div className="pt-welcome__me">
            <LangSwitch />
            <span>{me.email}</span>
            <button className="pt-link" onClick={signOut}>{t(`${P}.signOut`)}</button>
          </div>
        )}
      </header>

      {data && (
        <main className="pt-welcome__main">
          <section className="pt-welcome__intro">
            <p className="eyebrow"><span className="dot" /> {t(`${P}.welcome.eyebrow`)}</p>
            <h1 className="pt-welcome__title">{t(`${P}.welcome.titleLead`)} <em>Yotta</em><b>.</b></h1>
            <p className="pt-login__lede">
              {t(`${P}.welcome.lede`)}
            </p>
            <ol className="pt-steps">
              <li className={step === 1 ? 'is-now' : 'is-done'}><b>1</b><div><strong>{t(`${P}.steps.details`)}</strong><span>{t(`${P}.steps.detailsSub`)}</span></div></li>
              <li className={step === 2 ? 'is-now' : ''}><b>2</b><div><strong>{t(`${P}.steps.review`)}</strong><span>{t(`${P}.steps.reviewSub`)}</span></div></li>
              <li><b>3</b><div><strong>{t(`${P}.steps.sign`)}</strong><span>{t(`${P}.steps.signSub`)}</span></div></li>
              <li><b>4</b><div><strong>{t(`${P}.steps.order`)}</strong><span>{t(`${P}.steps.orderSub`)}</span></div></li>
            </ol>
          </section>

          <section className="pt-card pt-welcome__card">
            <div className="pt-card__glow" aria-hidden="true" />
            {(status === 'new' || editing) && (
              <div className="pt-step">
                <h2>{status === 'new' ? t(`${P}.welcome.newHeading`) : t(`${P}.welcome.updateHeading`)}</h2>
                <p className="pt-card__sub">{t(`${P}.welcome.required`)}</p>
                <ApplicationForm
                  initial={app ? Object.fromEntries(Object.keys(EMPTY).map((k) => [k, app[k] ?? EMPTY[k]])) : { contact_name: me?.name || '' }}
                  email={me?.email}
                  siteKey={siteKey}
                  lookup={lookup}
                  rules={data.rules}
                  documents={data.documents}
                  onDone={() => load()}
                />
              </div>
            )}

            {status === 'pending' && !editing && app && (
              <div className="pt-step pt-review">
                <span className="pt-review__icon" aria-hidden="true"><i /></span>
                <h2>{t(`${P}.welcome.received`)}</h2>
                <p className="pt-card__sub">
                  {t(`${P}.welcome.receivedThanks`, { name: app.contact_name.split(' ')[0] })} <b>{app.company_name}</b> {t(`${P}.welcome.receivedEmail`)}{' '}
                  <b>{me.email}</b> {t(`${P}.welcome.receivedOpen`)}
                </p>
                <Summary items={[
                  [t(`${P}.summary.company`), app.company_name, true],
                  app.vat_number && [app.business_form?.startsWith('it_') ? t(`${P}.summary.partitaIva`) : t(`${P}.summary.vatNumber`), app.vat_number],
                  app.company_number && [t(`${P}.summary.registrationNo`), app.company_number],
                  [t(`${P}.summary.businessType`), labelFor(BUSINESS_TYPES, 'businessTypes', app.business_type, t)],
                  app.sdi_code && [t(`${P}.summary.sdi`), app.sdi_code],
                  [t(`${P}.summary.personOrdering`), `${app.contact_name}${app.job_title ? `, ${app.job_title}` : ''}`],
                  [t(`${P}.summary.phone`), app.phone],
                  [t(`${P}.summary.address`), [app.address, app.city, app.postcode, app.country && app.country !== 'Italy' ? countryLabel(app.country, i18n.resolvedLanguage) : ''].filter(Boolean).join(', '), true],
                  [t(`${P}.summary.documents`), t(`${P}.summary.uploaded`, { count: data.documents.length })],
                  [t(`${P}.summary.submitted`), fmtDate(app.submitted_at, i18n.resolvedLanguage)],
                ]} />
                <div className="pt-row">
                  <button className="pt-link" onClick={() => setEditing(true)}>{t(`${P}.welcome.editDetails`)}</button>
                  <a className="pt-link" href="mailto:b2b@yott4.com">{t(`${P}.welcome.questions`)}</a>
                </div>
              </div>
            )}

            {status === 'rejected' && !editing && (
              <div className="pt-step pt-review">
                <h2>{t(`${P}.welcome.rejected`)}</h2>
                <p className="pt-card__sub">
                  {app?.review_note || t(`${P}.welcome.rejectedDefault`)}
                </p>
                <button className="btn pt-btn" onClick={() => setEditing(true)}>{t(`${P}.welcome.resubmit`)} <span className="btn__arrow">→</span></button>
                <a className="pt-link pt-back" href="mailto:b2b@yott4.com">{t(`${P}.welcome.talk`, { email: 'b2b@yott4.com' })}</a>
              </div>
            )}
          </section>
        </main>
      )}
    </div>
  );
}
