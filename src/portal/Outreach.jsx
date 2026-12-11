// Staff: suppliers to contact for first-hand stock, with what to send each one. Ticks and notes are saved on the server.
import { useEffect, useMemo, useState } from 'react';
import { api } from './api.js';
import { Empty, Icon, ListToolbar, fmtDate, matches } from './ui.jsx';

const GROUPS = [
  ['distributor', 'Distributors', 'They hold the stock of most big publishers in Italy. Start here.'],
  ['publisher', 'Publishers with an Italian office', 'Some sell to retail directly, others send you to their distributor.'],
  ['italian-publisher', 'Italian publishers', 'Smaller lists, but easier to reach.'],
  ['accessories', 'Gaming accessories', 'Controllers, headsets, chargers and racing gear. Good margins and no street dates.'],
  ['merchandise', 'Merchandise and collectibles', 'Licensed figures, plush and gifts that sell next to the games.'],
  ['digital', 'Digital codes and gift cards', 'Official sources for PlayStation, Nintendo and Xbox codes.'],
];
const SHORT = { distributor: 'Distributors', publisher: 'Publishers', 'italian-publisher': 'Italian publishers', accessories: 'Accessories', merchandise: 'Merchandise', digital: 'Digital codes' };
// The list itself comes from the server (/api/admin/outreach, staff only), so it is never in the public bundle.
const filtersFor = (companies) => [['todo', 'To do'], ['done', 'Done'], ['all', 'All']]
  .concat(GROUPS.filter(([g]) => companies.some((c) => c.group === g)).map(([g]) => [g, SHORT[g]]));

// General advice before writing to any supplier (the "Before you write" panel).
const ADVICE = [
  'Write from the company address (b2b@yott4.com, or the email in Settings), never a personal or free address. Suppliers check that the sender matches the company and the website.',
  'Have these ready as PDFs before the first email: visura camerale (less than 3 months old), certificato di attribuzione Partita IVA, a one-page company profile, your SDI code and PEC, and a bank reference or IBAN letter.',
  'Make sure yott4.com shows the P.IVA, the registered office and the trade-only portal. Account managers look at the website before they reply.',
  'Offer pro forma (payment up front) for the first orders. A new company has no credit history, and taking away the credit risk is the biggest single reason a supplier says yes.',
  'Say who you sell to and where: game shops and online retailers in Italy and the EU. Suppliers worry about parallel exports and marketplace price dumping, so say you follow their pricing, territory and marketplace rules.',
  'Give a realistic first order and monthly value in euros or units. A vague request reads like a price check from a competitor.',
  'Phone the same day you send the email. Italian sales offices answer the phone faster than a shared inbox: ask for the ufficio commerciale or the area manager for Campania.',
  'If a publisher replies that they only sell through distributors, ask which distributor handles accounts of your size and mention that when you write to the distributor.',
  'Follow up after 5 working days with one short reply to your own email, then by phone. Note every reply here so the next person knows where it stands.',
];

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
const CHANNEL = { email: 'Email', form: 'Web form', phone: 'Phone', 'via-distributor': 'Via distributor' };

function useCopy() {
  const [copied, setCopied] = useState('');
  useEffect(() => { if (!copied) return undefined; const t = setTimeout(() => setCopied(''), 1800); return () => clearTimeout(t); }, [copied]);
  const copy = (id, text) => navigator.clipboard?.writeText(text).then(() => setCopied(id), () => {});
  return [copied, copy];
}

function CopyBtn({ id, text, label, copied, copy, children = 'Copy' }) {
  return (
    <button type="button" className="pt-todo__copy" onClick={() => copy(id, text)} aria-label={`Copy ${label}`}>
      <Icon name={copied === id ? 'check' : 'copy'} /> {copied === id ? 'Copied' : children}
    </button>
  );
}

function Item({ c, state, ctx, onSave }) {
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
  const saveNote = () => { if (note.trim() !== (state?.note || '')) onSave(c.id, { note }).then(() => setSaved('Saved'), () => setSaved('Not saved')); };
  const panel = `todo-${c.id}`;

  return (
    <li className={`pt-todo__item${done ? ' is-done' : ''}${open ? ' is-open' : ''}`}>
      <div className="pt-todo__row">
        <label className="pt-todo__check">
          <input type="checkbox" checked={done} onChange={(e) => onSave(c.id, { done: e.target.checked })}
            aria-label={`${c.name}: ${done ? 'contacted' : 'not contacted yet'}`} />
          <span aria-hidden="true"><Icon name="check" /></span>
        </label>
        <button type="button" className="pt-todo__head" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={panel}>
          <span className="pt-todo__name">
            <strong>{c.name}</strong>
            {c.priority === 1 && !done && <i className="pt-todo__first">First</i>}
          </span>
          <small>{c.supplies}</small>
          <span className="pt-todo__meta">
            <i className="pt-chip">{CHANNEL[c.channel]}</i>
            {c.confidence !== 'high' && c.channel !== 'via-distributor' && <i className="pt-chip">Contact not confirmed</i>}
            {state?.updated_at && <span className="pt-todo__when">{done ? 'Done' : 'Edited'} {fmtDate(state.updated_at)}</span>}
          </span>
        </button>
        <span className="pt-todo__chev" aria-hidden="true"><Icon name="chevron" /></span>
      </div>

      {open && (
        <div className="pt-todo__body" id={panel}>
          <section>
            <h4>How to reach them</h4>
            <ul className="pt-todo__ways">
              {c.email && (
                <li><Icon name="mail" /> <a href={`mailto:${mailAddr(c.email)}`}>{c.email}</a>
                  <CopyBtn id="email" text={c.email} label="email address" copied={copied} copy={copy} /></li>
              )}
              {c.form_url && <li><Icon name="link" /> <a href={c.form_url} target="_blank" rel="noreferrer noopener">Open the contact form</a></li>}
              {c.phone && <li><Icon name="phone" /> <a href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}>{c.phone}</a></li>}
              {c.website && <li><Icon name="link" /> <a href={c.website} target="_blank" rel="noreferrer noopener">{c.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a></li>}
            </ul>
            <p className="pt-todo__text">{c.contact_note}</p>
          </section>

          <section>
            <h4>What to write</h4>
            <div className="pt-todo__mail">
              <div className="pt-todo__subject">
                <span>Subject</span>
                <input value={draft.subject} onChange={(e) => setDraft((d) => ({ ...d, subject: e.target.value }))} aria-label="Subject" />
                <CopyBtn id="subject" text={draft.subject} label="subject" copied={copied} copy={copy} />
              </div>
              <textarea className="pt-todo__letter" lang={showEn ? 'en' : c.language} rows={16} value={text} aria-label="Email text"
                onChange={(e) => { const v = e.target.value; setDraft((d) => ({ ...d, [showEn ? 'en' : 'main']: v })); }} />
              <div className="pt-todo__actions">
                <CopyBtn id="body" text={text} label="email text" copied={copied} copy={copy}>Copy the text</CopyBtn>
                {mailto && <a className="pt-todo__copy" href={mailto}><Icon name="mail" /> Open in email</a>}
                {c.form_url && <a className="pt-todo__copy" href={c.form_url} target="_blank" rel="noreferrer noopener"><Icon name="link" /> Open their form</a>}
                {c.body_en && (
                  <button type="button" className="pt-todo__copy" onClick={() => setEnglish((v) => !v)} aria-pressed={english}>
                    {english ? 'Show Italian' : 'Show in English'}
                  </button>
                )}
                {edited && <button type="button" className="pt-todo__copy" onClick={() => setDraft(original)}>Reset</button>}
              </div>
              <p className="pt-todo__hint">
                Your company details are filled in from Settings. Edit anything here, and fill in what is still in [brackets]: Copy and Open in email use the text you see.
                {c.body_en && c.language === 'it' && ' Send the Italian text; the English one is there to check what it says.'}
              </p>
            </div>
          </section>

          <section>
            <h4>To get accepted</h4>
            <ul className="pt-todo__list">{c.tips.map((t) => <li key={t}>{t}</li>)}</ul>
          </section>
          <div className="pt-todo__two">
            <section>
              <h4>They usually ask for</h4>
              <ul className="pt-todo__list">{c.requirements.map((t) => <li key={t}>{t}</li>)}</ul>
            </section>
            <section>
              <h4>Have ready</h4>
              <ul className="pt-todo__list">{c.attachments.map((t) => <li key={t}>{t}</li>)}</ul>
            </section>
          </div>

          <section>
            <label className="pt-field pt-field--wide">
              <span>Notes {saved && <span className="pt-todo__saved" role="status">{saved}</span>}</span>
              <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} onBlur={saveNote} maxLength={4000}
                placeholder="Who you spoke to, when to follow up, what they answered" />
            </label>
          </section>

          {c.sources?.length > 0 && (
            <p className="pt-todo__sources">Sources: {c.sources.map((s, i) => (
              <a key={s} href={s} target="_blank" rel="noreferrer noopener">{i + 1}</a>
            ))}{state?.updated_by && <> · Last change by {state.updated_by}</>}</p>
          )}
        </div>
      )}
    </li>
  );
}

export default function Outreach({ me }) {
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

  if (!state || !settings) return <section className="pt-panel"><Empty icon="todo" title="Loading…" text="" /></section>;
  const doneCount = COMPANIES.filter((c) => state[c.id]?.done).length;
  const shows = (c) => {
    const done = !!state[c.id]?.done;
    const inFilter = filter === 'todo' ? !done || kept.has(c.id) : filter === 'done' ? done : filter === 'all' ? true : c.group === filter;
    return inFilter && matches({ name: c.name, supplies: c.supplies, email: c.email, phone: c.phone, website: c.website, note: state[c.id]?.note || '' }, q);
  };
  const groups = GROUPS.map(([g, title, note]) => [g, title, note,
    COMPANIES.filter((c) => c.group === g).sort((a, b) => a.priority - b.priority)]).filter(([, , , all]) => all.length);
  const anyShown = groups.some(([, , , all]) => all.some(shows));

  return (
    <div className="pt-todo">
      <section className="pt-panel pt-todo__top">
        <ListToolbar q={q} onQ={setQ} placeholder="Search company, email, notes" filters={filtersFor(COMPANIES)} filter={filter} onFilter={pick}>
          <button type="button" className={`btn btn--small btn--ghost${advice ? ' is-set' : ''}`} onClick={() => setAdvice((a) => !a)}
            aria-pressed={advice} aria-label="Before you write" title="Before you write">
            <Icon name="info" /><span className="pt-btnlabel">Before you write</span>
          </button>
        </ListToolbar>
        <div>
          <h3>Suppliers to contact</h3>
          <p>Distributors, publishers and accessory and merchandise suppliers that sell first hand in Italy. Open one to see how to reach them and what to write. Tick it once you have sent the message.</p>
        </div>
        <div className="pt-todo__progress" role="progressbar" aria-valuemin={0} aria-valuemax={COMPANIES.length} aria-valuenow={doneCount}
          aria-label="Suppliers contacted">
          <strong>{doneCount} of {COMPANIES.length}</strong> contacted
          <span><i style={{ width: `${COMPANIES.length ? (doneCount / COMPANIES.length) * 100 : 0}%` }} /></span>
        </div>
        {advice && (
          <div className="pt-todo__advice">
            <h4>Before you write to anyone</h4>
            <ul>{ADVICE.map((a) => <li key={a}>{a}</li>)}</ul>
          </div>
        )}
        {error && <p className="pt-error">{error}</p>}
      </section>

      {!anyShown ? (
        <section className="pt-panel">
          {filter === 'todo' && !q
            ? <Empty icon="todo" title="Everyone is contacted" text="Every supplier on the list has been written to. Keep notes on their replies under Done." />
            : <Empty icon="todo" title="Nothing matches" text="Try another search or filter." />}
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
