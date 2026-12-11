import { useEffect, useRef, useState } from 'react';
import FilamentFlow from '../horizonx/FilamentFlow.jsx';
import LogoMark from '../LogoMark.jsx';
import { api, docUrl } from './api.js';
import './portal.css';

// Approved customers read and sign our wholesale terms once (and again whenever we change them).
export default function Terms() {
  const [me, setMe] = useState(null);
  const [t, setT] = useState(null);
  const [ready, setReady] = useState(false);
  const [read, setRead] = useState(false);
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [agree, setAgree] = useState(false);
  const [approve, setApprove] = useState(false); // separate art. 1341/1342 c.c. approval, never pre-ticked
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const box = useRef(null);

  const load = () => api.terms().then((d) => {
    setT(d); setName(d.name || ''); setTitle(d.title || '');
  });

  useEffect(() => {
    document.title = 'Wholesale terms · Yott4 client portal';
    api.me()
      .then((user) => {
        if (user.home !== '/terms') { location.replace(user.home); return; }
        setMe(user);
        return load();
      })
      .catch(() => location.replace('/login'));
    const timer = setTimeout(() => setReady(true), 60);
    return () => clearTimeout(timer);
  }, []);

  // Short screens or a resized window: if everything fits, it has been read.
  useEffect(() => {
    const el = box.current;
    if (el && el.scrollHeight <= el.clientHeight + 8) setRead(true);
  }, [t]);

  const onScroll = (e) => {
    const el = e.currentTarget;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 24) setRead(true);
  };

  async function sign(e) {
    e.preventDefault();
    if (!read) { setError('Please read to the end of the terms first'); return; }
    if (name.trim().length < 2 || title.trim().length < 2) { setError('Type your full name and role'); return; }
    if (!agree) { setError('Tick the box to confirm'); return; }
    if (!approve) { setError('Tick the second box to specifically approve the listed clauses'); return; }
    setBusy(true); setError('');
    try { location.assign((await api.signTerms(t.version, name, title, agree, approve)).redirect); }
    catch (err) {
      setError(err.message); setBusy(false);
      if (err.status === 409) load();
    }
  }

  const signOut = async () => { try { await api.logout(); } finally { location.assign('/login'); } };
  const last = t?.agreements?.[0];

  return (
    <div className={`pt-welcome ${ready && t ? 'is-in' : ''}`}>
      <div className="pt-welcome__bg" aria-hidden="true"><FilamentFlow /></div>
      <div className="pt-welcome__veil" aria-hidden="true" />
      <div className="grain" aria-hidden="true" />

      <header className="pt-login__top pt-welcome__top">
        <a className="logo" href="/" aria-label="Yott4 home">
          <LogoMark />
          <span className="logo__text"><small>Client portal</small></span>
        </a>
        {me && (
          <div className="pt-welcome__me">
            <span>{me.email}</span>
            <button className="pt-link" onClick={signOut}>Sign out</button>
          </div>
        )}
      </header>

      {t && (
        <main className="pt-welcome__main pt-terms-main">
          <section className="pt-welcome__intro">
            <p className="eyebrow"><span className="dot" /> {t.signed ? 'Signed' : 'One last step'}</p>
            <h1 className="pt-welcome__title">{last && !t.signed ? <>Our terms <em>changed</em></> : <>You're <em>approved</em></>}<b>.</b></h1>
            <p className="pt-login__lede">
              {last && !t.signed
                ? 'We updated our wholesale terms. Please read and sign the new version to keep ordering. Your earlier signed copy stays on file.'
                : `${t.company} is approved for trade. Please read and sign our wholesale terms of trade to open your portal.`}
            </p>
            <ol className="pt-steps">
              <li className="is-done"><b>1</b><div><strong>Company details and ID</strong><span>Received</span></div></li>
              <li className="is-done"><b>2</b><div><strong>We review</strong><span>Approved</span></div></li>
              <li className="is-now"><b>3</b><div><strong>Sign our terms</strong><span>Takes a couple of minutes</span></div></li>
              <li><b>4</b><div><strong>Start ordering</strong><span>Your product and price list unlock</span></div></li>
            </ol>
          </section>

          <section className="pt-card pt-welcome__card pt-terms">
            <div className="pt-card__glow" aria-hidden="true" />
            <div className="pt-step">
              <h2>Wholesale terms of trade</h2>
              <p className="pt-card__sub">Between {t.seller} and {t.company}. <span className="pt-nowrap">Version {t.version}</span>.</p>
              <div className="pt-terms__text" ref={box} onScroll={onScroll} tabIndex={0} aria-label="Terms text">
                {t.sections.map((s, i) => (
                  <section key={s.title}>
                    <h3>{i + 1}. {s.title}</h3>
                    <ol>{s.paragraphs.map((p) => <li key={p}>{p}</li>)}</ol>
                  </section>
                ))}
              </div>
              {!read && <p className="pt-terms__hint">Scroll to the end to sign</p>}

              <form className="pt-apply pt-terms__sign" onSubmit={sign} noValidate>
                <fieldset>
                  <legend>Sign for {t.company}</legend>
                  <label className="pt-field">
                    <span>Full name<i aria-hidden="true"> *</i></span>
                    <input value={name} onChange={(e) => { setName(e.target.value); setError(''); }} autoComplete="name" maxLength={80} />
                  </label>
                  <label className="pt-field">
                    <span>Role<i aria-hidden="true"> *</i></span>
                    <input value={title} onChange={(e) => { setTitle(e.target.value); setError(''); }} placeholder="e.g. Director" maxLength={60} />
                  </label>
                  {name.trim().length > 1 && <p className="pt-terms__sig pt-field--wide" aria-hidden="true">{name}</p>}
                </fieldset>
                <label className="pt-declare">
                  <input type="checkbox" checked={agree} onChange={(e) => { setAgree(e.target.checked); setError(''); }} />
                  <span>I have read these terms and agree to them on behalf of <b>{t.company}</b>, and I am authorised to sign for it.
                    Typing my name and clicking Sign is my electronic signature.</span>
                </label>
                <label className="pt-declare">
                  <input type="checkbox" checked={approve} onChange={(e) => { setApprove(e.target.checked); setError(''); }} />
                  <span>Under articles 1341 and 1342 of the Italian Civil Code, I specifically approve clauses{' '}
                    {(t.specific_clauses || []).join('; ')}.</span>
                </label>
                {error && <p className="pt-error" role="alert">{error}</p>}
                <button className="btn pt-btn" type="submit" disabled={busy || !read}>
                  {busy ? <span className="pt-spin" /> : <>Sign and open my portal <span className="btn__arrow">→</span></>}
                </button>
                <p className="pt-terms__fine">
                  We save a copy with the date, time and your sign-in details, and email it to you.
                  {last && <> Previously signed: <a href={docUrl.agreement(last.id)} target="_blank" rel="noreferrer">version {last.terms_version}</a>.</>}
                </p>
              </form>
            </div>
          </section>
        </main>
      )}
    </div>
  );
}
