import { useEffect, useRef, useState } from 'react';
import FilamentFlow from '../horizonx/FilamentFlow.jsx';
import LogoMark from '../LogoMark.jsx';
import { api, docUrl } from './api.js';
import QrCode from './QrCode.jsx';
import SignaturePad, { looksSigned } from './SignaturePad.jsx';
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
  const pad = useRef(null);
  const [strokes, setStrokes] = useState([]);
  // Phone signing: a one-time link shown as a QR code. Signing on the phone finishes everything (both boxes are
  // ticked there too); we ask every 2 seconds whether it has, then open the portal here as well.
  const [link, setLink] = useState(null);
  const [linkState, setLinkState] = useState('off'); // off | loading | waiting | complete | expired | error
  const wide = typeof window !== 'undefined' && window.matchMedia('(min-width: 900px)').matches;
  // Touch screens (phones, tablets) sign with a finger; the hint says so whatever the width.
  const touch = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

  const newLink = async () => {
    setLinkState('loading');
    try { setLink(await api.phoneLink(t.version, name, title)); setLinkState('waiting'); }
    catch { setLinkState('error'); }
  };

  // The code appears once they have read to the end, like the Sign button.
  useEffect(() => { if (t && !t.signed && wide && read && linkState === 'off') newLink(); }, [t, read]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the phone's copy of the name and role up to date as they type.
  useEffect(() => {
    if (!link || linkState !== 'waiting') return;
    const timer = setTimeout(() => api.phoneLinkSigner(link.id, name, title).catch(() => {}), 500);
    return () => clearTimeout(timer);
  }, [name, title]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (linkState !== 'waiting' || !link) return;
    let stop = false;
    const tick = async () => {
      if (stop || document.hidden) return;
      try {
        const r = await api.phoneLinkStatus(link.id);
        if (stop) return;
        if (r.status === 'complete') {
          setLinkState('complete'); setError('');
          setTimeout(() => location.assign(r.redirect), 1800);
        } else if (r.status === 'expired') setLinkState('expired');
      } catch { /* try again on the next tick */ }
    };
    const timer = setInterval(tick, 2000);
    return () => { stop = true; clearInterval(timer); };
  }, [linkState, link]);

  const onDraw = (s) => { setStrokes(s); setError(''); };
  const clearPad = () => pad.current?.clear();

  const load = () => api.terms().then((d) => {
    setT(d); setName(d.name || ''); setTitle(d.title || '');
  });

  useEffect(() => {
    document.title = 'Wholesale terms · Yotta client portal';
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
    if (!looksSigned(strokes)) { setError('Please draw your signature in the box'); return; }
    if (!agree) { setError('Tick the box to confirm'); return; }
    if (!approve) { setError('Tick the second box to specifically approve the listed clauses'); return; }
    setBusy(true); setError('');
    try { location.assign((await api.signTerms(t.version, name, title, agree, approve, strokes)).redirect); }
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
        <a className="logo" href="/" aria-label="Yotta home">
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
              <li className={linkState === 'complete' ? 'is-done is-fresh' : 'is-now'}><b>{linkState === 'complete' ? '✓' : 3}</b><div><strong>Sign our terms</strong>
                <span>{linkState === 'complete' ? 'Signed on your phone. Opening your portal...' : 'Takes a couple of minutes'}</span></div></li>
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
                    <input value={name} onChange={(e) => { setName(e.target.value); setError(''); }} autoComplete="name" autoCapitalize="words" enterKeyHint="next" maxLength={80} />
                  </label>
                  <label className="pt-field">
                    <span>Role<i aria-hidden="true"> *</i></span>
                    <input value={title} onChange={(e) => { setTitle(e.target.value); setError(''); }} placeholder="e.g. Director" autoComplete="organization-title" autoCapitalize="words" enterKeyHint="done" maxLength={60} />
                  </label>
                  <div className={`pt-sigrow pt-field--wide ${wide ? '' : 'is-solo'}`}>
                    <div className="pt-sigbox">
                      <div className="pt-sigbox__head">
                        <span>Signature<i aria-hidden="true"> *</i></span>
                        {strokes.length > 0 && <button type="button" className="pt-link pt-sigbox__clear" onClick={clearPad}>Clear</button>}
                      </div>
                      <div className={`pt-sigbox__paper ${strokes.length ? 'has-ink' : ''}`}>
                        <SignaturePad ref={pad} onChange={onDraw} label={`Signature of ${name || 'the signer'}`} />
                        <span className="pt-sigbox__x" aria-hidden="true">×</span>
                        {!strokes.length && <span className="pt-sigbox__hint" aria-hidden="true">{touch || !wide ? 'Sign here with your finger' : 'Sign here with your mouse or trackpad'}</span>}
                      </div>
                    </div>
                    {wide && (
                      <div className={`pt-phone pt-phone--${linkState === 'complete' ? 'signed' : linkState}`}>
                        <strong>Or sign on your phone</strong>
                        <div className="pt-phone__qr">
                          {link && linkState === 'waiting' && <QrCode value={`${location.origin}/sign/${link.token}`} size={132} label="QR code to sign on your phone" />}
                          {linkState === 'loading' && <span className="pt-spin" />}
                          {linkState === 'complete' && <span className="pt-phone__tick" aria-hidden="true">✓</span>}
                          {linkState === 'off' && !read && <span className="pt-phone__wait" aria-hidden="true">↓</span>}
                          {(linkState === 'expired' || linkState === 'error') && (
                            <button type="button" className="pt-link" onClick={newLink}>Show a new code</button>
                          )}
                        </div>
                        <span className="pt-phone__note" aria-live="polite">
                          {linkState === 'complete' ? 'Signed on your phone. Opening your portal...'
                            : !read ? 'Scroll to the end of the terms, then scan to sign with your finger.'
                            : linkState === 'expired' ? 'That code expired.'
                            : linkState === 'error' ? "We couldn't make a code."
                            : 'Scan with your camera and sign with your finger.'}
                        </span>
                      </div>
                    )}
                  </div>
                </fieldset>
                <label className="pt-declare">
                  <input type="checkbox" checked={agree} onChange={(e) => { setAgree(e.target.checked); setError(''); }} />
                  <span>I have read these terms and agree to them on behalf of <b>{t.company}</b>, and I am authorised to sign for it.
                    My signature above, with my name and clicking Sign, is my electronic signature.</span>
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
