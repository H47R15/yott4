import { useEffect, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import FilamentFlow from '../horizonx/FilamentFlow.jsx';
import LogoMark from '../LogoMark.jsx';
import LangSwitch from '../i18n/LangSwitch.jsx';
import { api, docUrl } from './api.js';
import QrCode from './QrCode.jsx';
import SignaturePad, { looksSigned } from './SignaturePad.jsx';
import './portal.css';

const P = 'portal.onboarding';

// Approved customers read and sign our wholesale terms once (and again whenever we change them).
export default function Terms() {
  const { t: tr, i18n } = useTranslation(); // t is the terms themselves below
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

  useEffect(() => { document.title = tr(`${P}.terms.docTitle`); }, [tr, i18n.resolvedLanguage]);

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
    if (!read) { setError(tr(`${P}.terms.errReadFirst`)); return; }
    if (name.trim().length < 2 || title.trim().length < 2) { setError(tr(`${P}.terms.errNameRole`)); return; }
    if (!looksSigned(strokes)) { setError(tr(`${P}.terms.errDraw`)); return; }
    if (!agree) { setError(tr(`${P}.terms.errTick`)); return; }
    if (!approve) { setError(tr(`${P}.terms.errTickSecond`)); return; }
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
        <a className="logo" href="/" aria-label={tr(`${P}.home`)}>
          <LogoMark />
          <span className="logo__text"><small>{tr(`${P}.portal`)}</small></span>
        </a>
        {me && (
          <div className="pt-welcome__me">
            <LangSwitch />
            <span>{me.email}</span>
            <button className="pt-link" onClick={signOut}>{tr(`${P}.signOut`)}</button>
          </div>
        )}
      </header>

      {t && (
        <main className="pt-welcome__main pt-terms-main">
          <section className="pt-welcome__intro">
            <p className="eyebrow"><span className="dot" /> {t.signed ? tr(`${P}.terms.eyebrowSigned`) : tr(`${P}.terms.eyebrowLast`)}</p>
            <h1 className="pt-welcome__title"><Trans i18nKey={last && !t.signed ? `${P}.terms.titleChanged` : `${P}.terms.titleApproved`} components={{ em: <em /> }} /><b>.</b></h1>
            <p className="pt-login__lede">
              {last && !t.signed
                ? tr(`${P}.terms.ledeChanged`)
                : tr(`${P}.terms.ledeApproved`, { company: t.company })}
            </p>
            <ol className="pt-steps">
              <li className="is-done"><b>1</b><div><strong>{tr(`${P}.steps.details`)}</strong><span>{tr(`${P}.steps.detailsDone`)}</span></div></li>
              <li className="is-done"><b>2</b><div><strong>{tr(`${P}.steps.review`)}</strong><span>{tr(`${P}.steps.reviewDone`)}</span></div></li>
              <li className={linkState === 'complete' ? 'is-done is-fresh' : 'is-now'}><b>{linkState === 'complete' ? '✓' : 3}</b><div><strong>{tr(`${P}.steps.sign`)}</strong>
                <span>{linkState === 'complete' ? tr(`${P}.steps.signedOnPhone`) : tr(`${P}.steps.signNow`)}</span></div></li>
              <li><b>4</b><div><strong>{tr(`${P}.steps.order`)}</strong><span>{tr(`${P}.steps.orderSub`)}</span></div></li>
            </ol>
          </section>

          <section className="pt-card pt-welcome__card pt-terms">
            <div className="pt-card__glow" aria-hidden="true" />
            <div className="pt-step">
              <h2>{tr(`${P}.terms.heading`)}</h2>
              <p className="pt-card__sub">{tr(`${P}.terms.between`, { seller: t.seller, company: t.company })} <span className="pt-nowrap">{tr(`${P}.terms.version`, { version: t.version })}</span>.</p>
              <div className="pt-terms__text" ref={box} onScroll={onScroll} tabIndex={0} aria-label={tr(`${P}.terms.textAria`)}>
                {t.sections.map((s, i) => (
                  <section key={s.title}>
                    <h3>{i + 1}. {s.title}</h3>
                    <ol>{s.paragraphs.map((p) => <li key={p}>{p}</li>)}</ol>
                  </section>
                ))}
              </div>
              {!read && <p className="pt-terms__hint">{tr(`${P}.terms.scrollHint`)}</p>}

              <form className="pt-apply pt-terms__sign" onSubmit={sign} noValidate>
                <fieldset>
                  <legend>{tr(`${P}.terms.signFor`, { company: t.company })}</legend>
                  <label className="pt-field">
                    <span>{tr(`${P}.terms.fullName`)}<i aria-hidden="true"> *</i></span>
                    <input value={name} onChange={(e) => { setName(e.target.value); setError(''); }} autoComplete="name" autoCapitalize="words" enterKeyHint="next" maxLength={80} />
                  </label>
                  <label className="pt-field">
                    <span>{tr(`${P}.terms.role`)}<i aria-hidden="true"> *</i></span>
                    <input value={title} onChange={(e) => { setTitle(e.target.value); setError(''); }} placeholder={tr(`${P}.terms.rolePlaceholder`)} autoComplete="organization-title" autoCapitalize="words" enterKeyHint="done" maxLength={60} />
                  </label>
                  <div className={`pt-sigrow pt-field--wide ${wide ? '' : 'is-solo'}`}>
                    <div className="pt-sigbox">
                      <div className="pt-sigbox__head">
                        <span>{tr(`${P}.terms.signature`)}<i aria-hidden="true"> *</i></span>
                        {strokes.length > 0 && <button type="button" className="pt-link pt-sigbox__clear" onClick={clearPad}>{tr(`${P}.terms.clear`)}</button>}
                      </div>
                      <div className={`pt-sigbox__paper ${strokes.length ? 'has-ink' : ''}`}>
                        <SignaturePad ref={pad} onChange={onDraw} label={tr(`${P}.terms.signatureOf`, { name: name || tr(`${P}.terms.theSigner`) })} />
                        <span className="pt-sigbox__x" aria-hidden="true">×</span>
                        {!strokes.length && <span className="pt-sigbox__hint" aria-hidden="true">{touch || !wide ? tr(`${P}.terms.hintFinger`) : tr(`${P}.terms.hintMouse`)}</span>}
                      </div>
                    </div>
                    {wide && (
                      <div className={`pt-phone pt-phone--${linkState === 'complete' ? 'signed' : linkState}`}>
                        <strong>{tr(`${P}.terms.orPhone`)}</strong>
                        <div className="pt-phone__qr">
                          {link && linkState === 'waiting' && <QrCode value={`${location.origin}/sign/${link.token}`} size={132} label={tr(`${P}.terms.qrLabel`)} />}
                          {linkState === 'loading' && <span className="pt-spin" />}
                          {linkState === 'complete' && <span className="pt-phone__tick" aria-hidden="true">✓</span>}
                          {linkState === 'off' && !read && <span className="pt-phone__wait" aria-hidden="true">↓</span>}
                          {(linkState === 'expired' || linkState === 'error') && (
                            <button type="button" className="pt-link" onClick={newLink}>{tr(`${P}.terms.newCode`)}</button>
                          )}
                        </div>
                        <span className="pt-phone__note" aria-live="polite">
                          {linkState === 'complete' ? tr(`${P}.steps.signedOnPhone`)
                            : !read ? tr(`${P}.terms.noteScrollFirst`)
                            : linkState === 'expired' ? tr(`${P}.terms.noteExpired`)
                            : linkState === 'error' ? tr(`${P}.terms.noteError`)
                            : tr(`${P}.terms.noteScan`)}
                        </span>
                      </div>
                    )}
                  </div>
                </fieldset>
                <label className="pt-declare">
                  <input type="checkbox" checked={agree} onChange={(e) => { setAgree(e.target.checked); setError(''); }} />
                  <span>{tr(`${P}.terms.agreeLead`)} <b>{t.company}</b>{tr(`${P}.terms.agreeTail`)}</span>
                </label>
                <label className="pt-declare">
                  <input type="checkbox" checked={approve} onChange={(e) => { setApprove(e.target.checked); setError(''); }} />
                  <span>{tr(`${P}.terms.approve`, { clauses: (t.specific_clauses || []).join('; ') })}</span>
                </label>
                {error && <p className="pt-error" role="alert">{error}</p>}
                <button className="btn pt-btn" type="submit" disabled={busy || !read}>
                  {busy ? <span className="pt-spin" /> : <>{tr(`${P}.terms.submit`)} <span className="btn__arrow">→</span></>}
                </button>
                <p className="pt-terms__fine">
                  {tr(`${P}.terms.fine`)}
                  {last && <> {tr(`${P}.terms.previously`)} <a href={docUrl.agreement(last.id)} target="_blank" rel="noreferrer">{tr(`${P}.terms.versionLink`, { version: last.terms_version })}</a>.</>}
                </p>
              </form>
            </div>
          </section>
        </main>
      )}
    </div>
  );
}
