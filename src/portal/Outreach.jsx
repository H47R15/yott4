// Staff: suppliers to contact for first-hand stock, with what to send each one. Ticks and notes are saved on the server.
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from './api.js';
import { Empty, Icon, ListToolbar, fmtDate, matches } from './ui.jsx';

// Group titles, notes and short filter labels live in portal.staff.outreach.groups.<id>.
const GROUPS = ['distributor', 'wholesaler', 'publisher', 'italian-publisher', 'accessories', 'merchandise', 'digital'];
// The list itself comes from the server (/api/admin/outreach, staff only), so it is never in the public bundle.
const filtersFor = (companies, t) => ['todo', 'done', 'all'].map((k) => [k, t(`portal.staff.outreach.filters.${k}`)])
  .concat(GROUPS.filter((g) => companies.some((c) => c.group === g)).map((g) => [g, t(`portal.staff.outreach.groups.${g}.short`)]));

// General advice before writing to any supplier (the "Before you write" panel) is portal.staff.outreach.advice.

// The texts carry placeholders; fill in what we already know from Settings and the signed-in admin. Anything still
// unknown stays in [brackets] for whoever sends it.
const SLOTS = [
  [/\[(Nome e cognome|Name and surname|Name Surname)\]/g, 'name'],
  [/\[(telefono|phone)\]/g, 'phone'],
  [/\[(email|email aziendale|company email)\]/g, 'email'],
];
const PUBLIC_VAT = 'IT11210021215'; // as printed in the site footer; used when Settings has no VAT number yet
function fill(text, ctx) {
  if (!text) return '';
  let t = text.replaceAll(PUBLIC_VAT, ctx.vat || PUBLIC_VAT);
  for (const [re, key] of SLOTS) if (ctx[key]) t = t.replace(re, ctx[key]);
  return t;
}
function contextFrom(values, name) {
  const vat = (values?.vat_number || '').replace(/\s/g, '').toUpperCase();
  return { vat: vat && !/^[A-Z]{2}/.test(vat) ? `IT${vat}` : vat, phone: values?.phone || '', email: values?.email || 'b2b@yott4.com', name: name || '' };
}
// Addresses go into mailto: links encoded (keeping the @ readable), so a stray ? & or # can't add headers.
const mailAddr = (a) => encodeURIComponent(a).replace(/%40/g, '@');
// Supplier notes carry an Italian copy in <field>_it; show it when the portal is in Italian, else the English one.
const localized = (c, field, lang) => (lang === 'it' && c[`${field}_it`]) || c[field];

function useCopy() {
  const [copied, setCopied] = useState('');
  useEffect(() => { if (!copied) return undefined; const t = setTimeout(() => setCopied(''), 1800); return () => clearTimeout(t); }, [copied]);
  const copy = (id, text) => navigator.clipboard?.writeText(text).then(() => setCopied(id), () => {});
  return [copied, copy];
}

function CopyBtn({ id, text, label, copied, copy, children }) {
  const { t } = useTranslation();
  return (
    <button type="button" className="pt-todo__copy" onClick={() => copy(id, text)} aria-label={t('portal.staff.outreach.copyLabel', { label })}>
      <Icon name={copied === id ? 'check' : 'copy'} /> {copied === id ? t('portal.staff.outreach.copied') : (children ?? t('portal.staff.outreach.copy'))}
    </button>
  );
}

function Item({ c, state, ctx, onSave }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;
  const [open, setOpen] = useState(false);
  const [english, setEnglish] = useState(false);
  const original = useMemo(() => ({ subject: fill(c.subject, ctx), main: fill(c.body, ctx), en: fill(c.body_en, ctx) }), [c, ctx]);
  const [draft, setDraft] = useState(original);
  const edited = draft.subject !== original.subject || draft.main !== original.main || draft.en !== original.en;
  const showEn = english && !!c.body_en;
  const text = showEn ? draft.en : draft.main;
  const [note, setNote] = useState(state?.note || '');
  const [saved, setSaved] = useState('');
  const [copied, copy] = useCopy();
  const done = !!state?.done;
  useEffect(() => { if (!saved) return undefined; const t = setTimeout(() => setSaved(''), 1800); return () => clearTimeout(t); }, [saved]);

  const mailto = c.email
    ? `mailto:${mailAddr(c.email)}?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(text)}`
    : '';
  const saveNote = () => { if (note.trim() !== (state?.note || '')) onSave(c.id, { note }).then(() => setSaved(t('portal.staff.common.saved')), () => setSaved(t('portal.staff.common.notSaved'))); };
  const panel = `todo-${c.id}`;

  return (
    <li className={`pt-todo__item${done ? ' is-done' : ''}${open ? ' is-open' : ''}`}>
      <div className="pt-todo__row">
        <label className="pt-todo__check">
          <input type="checkbox" checked={done} onChange={(e) => onSave(c.id, { done: e.target.checked })}
            aria-label={t(done ? 'portal.staff.outreach.contacted' : 'portal.staff.outreach.notContacted', { name: c.name })} />
          <span aria-hidden="true"><Icon name="check" /></span>
        </label>
        <button type="button" className="pt-todo__head" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={panel}>
          <span className="pt-todo__name">
            <strong>{c.name}</strong>
            {c.priority === 1 && !done && <i className="pt-todo__first">{t('portal.staff.outreach.first')}</i>}
          </span>
          <small>{localized(c, 'supplies', lang)}</small>
          <span className="pt-todo__meta">
            <i className="pt-chip">{c.channel ? t(`portal.staff.outreach.channel.${c.channel}`, { defaultValue: '' }) : ''}</i>
            {c.confidence !== 'high' && c.channel !== 'via-distributor' && <i className="pt-chip">{t('portal.staff.outreach.unconfirmed')}</i>}
            {state?.updated_at && <span className="pt-todo__when">{t(done ? 'portal.staff.outreach.doneOn' : 'portal.staff.outreach.editedOn', { date: fmtDate(state.updated_at) })}</span>}
          </span>
        </button>
        <span className="pt-todo__chev" aria-hidden="true"><Icon name="chevron" /></span>
      </div>

      {open && (
        <div className="pt-todo__body" id={panel}>
          <section>
            <h4>{t('portal.staff.outreach.howToReach')}</h4>
            <ul className="pt-todo__ways">
              {c.email && (
                <li><Icon name="mail" /> <a href={`mailto:${mailAddr(c.email)}`}>{c.email}</a>
                  <CopyBtn id="email" text={c.email} label={t('portal.staff.outreach.emailAddress')} copied={copied} copy={copy} /></li>
              )}
              {c.form_url && <li><Icon name="link" /> <a href={c.form_url} target="_blank" rel="noreferrer noopener">{t('portal.staff.outreach.openForm')}</a></li>}
              {c.phone && <li><Icon name="phone" /> <a href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}>{c.phone}</a></li>}
              {c.website && <li><Icon name="link" /> <a href={c.website} target="_blank" rel="noreferrer noopener">{c.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a></li>}
            </ul>
            <p className="pt-todo__text">{localized(c, 'contact_note', lang)}</p>
          </section>

          <section>
            <h4>{t('portal.staff.outreach.whatToWrite')}</h4>
            <div className="pt-todo__mail">
              <div className="pt-todo__subject">
                <span>{t('portal.staff.outreach.subject')}</span>
                <input value={draft.subject} onChange={(e) => setDraft((d) => ({ ...d, subject: e.target.value }))} aria-label={t('portal.staff.outreach.subject')} />
                <CopyBtn id="subject" text={draft.subject} label={t('portal.staff.outreach.subjectLabel')} copied={copied} copy={copy} />
              </div>
              <textarea className="pt-todo__letter" lang={showEn ? 'en' : c.language} rows={16} value={text} aria-label={t('portal.staff.outreach.emailText')}
                onChange={(e) => { const v = e.target.value; setDraft((d) => ({ ...d, [showEn ? 'en' : 'main']: v })); }} />
              <div className="pt-todo__actions">
                <CopyBtn id="body" text={text} label={t('portal.staff.outreach.emailTextLabel')} copied={copied} copy={copy}>{t('portal.staff.outreach.copyText')}</CopyBtn>
                {mailto && <a className="pt-todo__copy" href={mailto}><Icon name="mail" /> {t('portal.staff.outreach.openEmail')}</a>}
                {c.form_url && <a className="pt-todo__copy" href={c.form_url} target="_blank" rel="noreferrer noopener"><Icon name="link" /> {t('portal.staff.outreach.openTheirForm')}</a>}
                {c.body_en && (
                  <button type="button" className="pt-todo__copy" onClick={() => setEnglish((v) => !v)} aria-pressed={english}>
                    {english ? t('portal.staff.outreach.showItalian') : t('portal.staff.outreach.showEnglish')}
                  </button>
                )}
                {edited && <button type="button" className="pt-todo__copy" onClick={() => setDraft(original)}>{t('portal.staff.outreach.reset')}</button>}
              </div>
              <p className="pt-todo__hint">
                {t('portal.staff.outreach.hint')}
                {c.body_en && c.language === 'it' && t('portal.staff.outreach.hintItalian')}
              </p>
            </div>
          </section>

          <section>
            <h4>{t('portal.staff.outreach.toGetAccepted')}</h4>
            <ul className="pt-todo__list">{localized(c, 'tips', lang).map((t) => <li key={t}>{t}</li>)}</ul>
          </section>
          <div className="pt-todo__two">
            <section>
              <h4>{t('portal.staff.outreach.theyAsk')}</h4>
              <ul className="pt-todo__list">{localized(c, 'requirements', lang).map((t) => <li key={t}>{t}</li>)}</ul>
            </section>
            <section>
              <h4>{t('portal.staff.outreach.haveReady')}</h4>
              <ul className="pt-todo__list">{localized(c, 'attachments', lang).map((t) => <li key={t}>{t}</li>)}</ul>
            </section>
          </div>

          <section>
            <label className="pt-field pt-field--wide">
              <span>{t('portal.staff.outreach.notes')} {saved && <span className="pt-todo__saved" role="status">{saved}</span>}</span>
              <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} onBlur={saveNote} maxLength={4000}
                placeholder={t('portal.staff.outreach.notesPlaceholder')} />
            </label>
          </section>

          {c.sources?.length > 0 && (
            <p className="pt-todo__sources">{t('portal.staff.outreach.sources')} {c.sources.map((s, i) => (
              <a key={s} href={s} target="_blank" rel="noreferrer noopener">{i + 1}</a>
            ))}{state?.updated_by && <>{t('portal.staff.outreach.lastChange', { by: state.updated_by })}</>}</p>
          )}
        </div>
      )}
    </li>
  );
}

export default function Outreach({ me }) {
  const { t } = useTranslation();
  const [state, setState] = useState(null);
  const [COMPANIES, setCompanies] = useState([]);
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('todo');
  const [q, setQ] = useState('');
  const [advice, setAdvice] = useState(false);
  // Rows ticked while viewing To do stay in place until the filter changes, so they don't jump away under the pointer.
  const [kept, setKept] = useState(() => new Set());
  const pick = (f) => { setFilter(f); setKept(new Set()); };

  useEffect(() => {
    api.outreach()
      .then((r) => { setCompanies(Array.isArray(r?.companies) ? r.companies : []); setState(r?.state || {}); })
      .catch((e) => { setState({}); setError(e.message); });
    api.settings().then((r) => setSettings(r.values || {}), () => setSettings({}));
  }, []);
  const ctx = useMemo(() => contextFrom(settings, me?.name), [settings, me?.name]);

  const save = (key, body) => {
    const before = state;
    setState((s) => ({ ...s, [key]: { ...s[key], ...body } }));
    if (body.done) setKept((k) => new Set(k).add(key));
    return api.setOutreach(key, body)
      .then((row) => { setState((s) => ({ ...s, [key]: row })); setError(''); })
      .catch((e) => { setState(before); setError(e.message); throw e; });
  };

  if (!state || !settings) return <section className="pt-panel"><Empty icon="todo" title={t('portal.staff.common.loading')} text="" /></section>;
  const doneCount = COMPANIES.filter((c) => state[c.id]?.done).length;
  const shows = (c) => {
    const done = !!state[c.id]?.done;
    const inFilter = filter === 'todo' ? !done || kept.has(c.id) : filter === 'done' ? done : filter === 'all' ? true : c.group === filter;
    return inFilter && matches({ name: c.name, supplies: c.supplies, suppliesIt: c.supplies_it || '', email: c.email, phone: c.phone, website: c.website, note: state[c.id]?.note || '' }, q);
  };
  const groups = GROUPS.map((g) => [g, t(`portal.staff.outreach.groups.${g}.title`), t(`portal.staff.outreach.groups.${g}.note`),
    COMPANIES.filter((c) => c.group === g).sort((a, b) => a.priority - b.priority)]).filter(([, , , all]) => all.length);
  const anyShown = groups.some(([, , , all]) => all.some(shows));

  return (
    <div className="pt-todo">
      <section className="pt-panel pt-todo__top">
        <ListToolbar q={q} onQ={setQ} placeholder={t('portal.staff.outreach.search')} filters={filtersFor(COMPANIES, t)} filter={filter} onFilter={pick}>
          <button type="button" className={`btn btn--small btn--ghost${advice ? ' is-set' : ''}`} onClick={() => setAdvice((a) => !a)}
            aria-pressed={advice} aria-label={t('portal.staff.outreach.beforeYouWrite')} title={t('portal.staff.outreach.beforeYouWrite')}>
            <Icon name="info" /><span className="pt-btnlabel">{t('portal.staff.outreach.beforeYouWrite')}</span>
          </button>
        </ListToolbar>
        <div>
          <h3>{t('portal.staff.outreach.title')}</h3>
          <p>{t('portal.staff.outreach.intro')}</p>
        </div>
        <div className="pt-todo__progress" role="progressbar" aria-valuemin={0} aria-valuemax={COMPANIES.length} aria-valuenow={doneCount}
          aria-label={t('portal.staff.outreach.progressLabel')}>
          <strong>{t('portal.staff.outreach.progress', { done: doneCount, total: COMPANIES.length })}</strong> {t('portal.staff.outreach.contactedWord')}
          <span><i style={{ width: `${COMPANIES.length ? (doneCount / COMPANIES.length) * 100 : 0}%` }} /></span>
        </div>
        {advice && (
          <div className="pt-todo__advice">
            <h4>{t('portal.staff.outreach.adviceTitle')}</h4>
            <ul>{t('portal.staff.outreach.advice', { returnObjects: true }).map((a) => <li key={a}>{a}</li>)}</ul>
          </div>
        )}
        {error && <p className="pt-error">{error}</p>}
      </section>

      {!anyShown ? (
        <section className="pt-panel">
          {filter === 'todo' && !q
            ? <Empty icon="todo" title={t('portal.staff.outreach.allDoneTitle')} text={t('portal.staff.outreach.allDoneText')} />
            : <Empty icon="todo" title={t('portal.staff.common.nothingMatches')} text={t('portal.staff.common.tryAnother')} />}
        </section>
      ) : groups.map(([g, title, note, all]) => {
        const list = all.filter(shows);
        if (!list.length) return null;
        return (
          <section key={g} className="pt-todo__group">
            <header><h3>{title}</h3><span className="pt-chip">{all.filter((c) => state[c.id]?.done).length}/{all.length}</span></header>
            <p className="pt-todo__groupnote">{note}</p>
            <ul>{list.map((c) => <Item key={c.id} c={c} state={state[c.id]} ctx={ctx} onSave={save} />)}</ul>
          </section>
        );
      })}
    </div>
  );
}
