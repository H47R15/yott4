// Staff: suppliers to contact for first-hand stock, with what to send each one. Ticks and notes are saved on the server.
import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Empty, Icon, fmtDate } from './ui.jsx';
import COMPANIES from './outreach-data.js';

const GROUPS = [
  ['distributor', 'Distributors', 'They hold the stock of most big publishers in Italy. Start here.'],
  ['publisher', 'Publishers with an Italian office', 'Some sell to retail directly, others send you to their distributor.'],
  ['italian-publisher', 'Italian publishers', 'Smaller lists, but easier to reach.'],
  ['digital', 'Digital codes and gift cards', 'Official sources for PlayStation, Nintendo and Xbox codes.'],
];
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

function Item({ c, state, onSave }) {
  const [open, setOpen] = useState(false);
  const [english, setEnglish] = useState(false);
  const [note, setNote] = useState(state?.note || '');
  const [saved, setSaved] = useState('');
  const [copied, copy] = useCopy();
  const done = !!state?.done;
  useEffect(() => { if (!saved) return undefined; const t = setTimeout(() => setSaved(''), 1800); return () => clearTimeout(t); }, [saved]);

  const mailto = c.email
    ? `mailto:${c.email}?subject=${encodeURIComponent(c.subject)}&body=${encodeURIComponent(c.body)}`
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
                <li><Icon name="mail" /> <a href={`mailto:${c.email}`}>{c.email}</a>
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
                <strong>{c.subject}</strong>
                <CopyBtn id="subject" text={c.subject} label="subject" copied={copied} copy={copy} />
              </div>
              <p className="pt-todo__letter" lang={english && c.body_en ? 'en' : c.language}>{english && c.body_en ? c.body_en : c.body}</p>
              <div className="pt-todo__actions">
                <CopyBtn id="body" text={c.body} label="email text" copied={copied} copy={copy}>Copy the text</CopyBtn>
                {mailto && <a className="pt-todo__copy" href={mailto}><Icon name="mail" /> Open in Mail</a>}
                {c.body_en && (
                  <button type="button" className="pt-todo__copy" onClick={() => setEnglish((v) => !v)} aria-pressed={english}>
                    {english ? 'Show Italian' : 'Show in English'}
                  </button>
                )}
              </div>
              <p className="pt-todo__hint">Fill in the parts in [brackets] before sending. Copy and Open in Mail always use the {c.language === 'it' ? 'Italian' : 'English'} text.</p>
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

export default function Outreach() {
  const [state, setState] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api.outreach().then(setState).catch((e) => { setState({}); setError(e.message); }); }, []);

  const save = (key, body) => {
    const before = state;
    setState((s) => ({ ...s, [key]: { ...s[key], ...body } }));
    return api.setOutreach(key, body)
      .then((row) => { setState((s) => ({ ...s, [key]: row })); setError(''); })
      .catch((e) => { setState(before); setError(e.message); throw e; });
  };

  if (!state) return <section className="pt-panel"><Empty icon="todo" title="Loading…" text="" /></section>;
  const doneCount = COMPANIES.filter((c) => state[c.id]?.done).length;

  return (
    <div className="pt-todo">
      <section className="pt-panel pt-todo__top">
        <div>
          <h3>Suppliers to contact</h3>
          <p>The big distributors and publishers that sell video games first hand in Italy. Open one to see how to reach them and what to write. Tick it once you have sent the message.</p>
        </div>
        <div className="pt-todo__progress" role="progressbar" aria-valuemin={0} aria-valuemax={COMPANIES.length} aria-valuenow={doneCount}
          aria-label="Suppliers contacted">
          <strong>{doneCount} of {COMPANIES.length}</strong> contacted
          <span><i style={{ width: `${(doneCount / COMPANIES.length) * 100}%` }} /></span>
        </div>
        {error && <p className="pt-error">{error}</p>}
      </section>

      {GROUPS.map(([g, title, note]) => {
        const list = COMPANIES.filter((c) => c.group === g).sort((a, b) => a.priority - b.priority);
        if (!list.length) return null;
        return (
          <section key={g} className="pt-todo__group">
            <header><h3>{title}</h3><span className="pt-chip">{list.filter((c) => state[c.id]?.done).length}/{list.length}</span></header>
            <p className="pt-todo__groupnote">{note}</p>
            <ul>{list.map((c) => <Item key={c.id} c={c} state={state[c.id]} onSave={save} />)}</ul>
          </section>
        );
      })}
    </div>
  );
}
