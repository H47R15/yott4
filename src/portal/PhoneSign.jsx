import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import LogoMark from '../LogoMark.jsx';
import LangSwitch from '../i18n/LangSwitch.jsx';
import { api } from './api.js';
import SignaturePad, { looksSigned } from './SignaturePad.jsx';
import './portal.css';

const P = 'portal.onboarding';

// Opened from the QR code on the terms page. No sign-in here: the one-time link is the key, and it lasts 15 minutes.
// Signatures need width, so the page is laid out sideways: held upright, it turns 90 degrees.
// Signing here finishes everything, so both boxes from the computer are here too: agreeing to the terms, and the
// separate specific approval of the clauses listed under articles 1341 and 1342 of the Italian Civil Code.
export default function PhoneSign({ token }) {
  const { t, i18n } = useTranslation();
  const [info, setInfo] = useState(null);
  const [state, setState] = useState('loading'); // loading | ready | sending | done | gone
  const [error, setError] = useState('');
  const [strokes, setStrokes] = useState([]);
  const [agree, setAgree] = useState(false);
  const [approve, setApprove] = useState(false); // never pre-ticked
  const [clauses, setClauses] = useState(false); // the list of specifically approved clauses, shown over the pad
  const [portrait, setPortrait] = useState(() => window.matchMedia('(orientation: portrait)').matches);
  const [box, setBox] = useState({ w: window.innerWidth, h: window.innerHeight });
  const pad = useRef(null);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('ps-lock');
    const mq = window.matchMedia('(orientation: portrait)');
    const fit = () => { setPortrait(mq.matches); setBox({ w: window.innerWidth, h: window.innerHeight }); };
    mq.addEventListener('change', fit);
    window.addEventListener('resize', fit);
    // iOS Safari changes the visible height as its toolbars show and hide, without always firing resize.
    const vv = window.visualViewport;
    vv?.addEventListener('resize', fit);
    api.signPage(token)
      .then((d) => { setInfo(d); setState('ready'); })
      .catch((err) => { setError(err.message); setState('gone'); });
    return () => { root.classList.remove('ps-lock'); mq.removeEventListener('change', fit); window.removeEventListener('resize', fit); vv?.removeEventListener('resize', fit); };
  }, [token]);

  useEffect(() => { document.title = t(`${P}.phone.docTitle`); }, [t, i18n.resolvedLanguage]);

  async function confirm() {
    if (!looksSigned(strokes)) { setError(t(`${P}.phone.errSign`)); return; }
    if (!agree) { setError(t(`${P}.phone.errTickFirst`)); return; }
    if (!approve) { setError(t(`${P}.phone.errTickSecond`)); return; }
    setState('sending'); setError('');
    try { await api.signOnPhone(token, strokes, agree, approve); setState('done'); }
    catch (err) {
      setError(err.message);
      setState(err.status === 410 || err.status === 404 ? 'gone' : 'ready');
    }
  }

  const style = portrait ? { width: box.h, height: box.w } : { width: box.w, height: box.h };
  const numbers = (info?.specific_clauses || []).map((c) => c.split(' ')[0]).join(', ');

  return (
    <div className={`ps ${portrait ? 'is-rotated' : ''}`} style={style}>
      <header className="ps__top">
        <span className="ps__logo"><LogoMark /> <small>{t(`${P}.portal`)}</small></span>
        {info && <span className="ps__who">{t(`${P}.phone.signingFor`)} <b>{info.company}</b>{info.name ? <> {t(`${P}.phone.as`, { name: info.name })}{info.title ? `, ${info.title}` : ''}</> : null}</span>}
        <LangSwitch />
      </header>

      {(state === 'ready' || state === 'sending') && (
        <>
          <div className={`ps__paper ${strokes.length ? 'has-ink' : ''}`}>
            <SignaturePad ref={pad} rotated={portrait} onChange={(s) => { setStrokes(s); setError(''); }} label={t(`${P}.phone.yourSignature`)} />
            <span className="ps__x" aria-hidden="true">×</span>
            {!strokes.length && <span className="ps__hint" aria-hidden="true">{t(`${P}.phone.hint`)}</span>}
            {clauses && (
              <div className="ps__clauses" role="dialog" aria-label={t(`${P}.phone.clausesAria`)}>
                <button type="button" className="ps__ghost" onClick={() => setClauses(false)}>{t(`${P}.phone.close`)}</button>
                <p>{t(`${P}.phone.clausesIntro`)}</p>
                <ul>{(info?.specific_clauses || []).map((c) => <li key={c}>{c}</li>)}</ul>
              </div>
            )}
          </div>
          <footer className="ps__bar">
            <button type="button" className="ps__ghost" onClick={() => pad.current?.clear()} disabled={!strokes.length || state === 'sending'}>{t(`${P}.phone.clear`)}</button>
            <div className="ps__checks">
              <label className="ps__agree">
                <input type="checkbox" checked={agree} onChange={(e) => { setAgree(e.target.checked); setError(''); }} />
                <span>{info ? t(`${P}.phone.agreeLeadVersion`, { version: info.version }) : t(`${P}.phone.agreeLead`)} <b>{info?.company}</b>{t(`${P}.phone.agreeTail`)}</span>
              </label>
              <label className="ps__agree">
                <input type="checkbox" checked={approve} onChange={(e) => { setApprove(e.target.checked); setError(''); }} />
                <span>{t(`${P}.phone.approve`, { numbers })}{' '}
                  (<button type="button" className="ps__more" onClick={(e) => { e.preventDefault(); setClauses(true); }}>{t(`${P}.phone.seeList`)}</button>).</span>
              </label>
              {error && <span className="ps__error" role="alert">{error}</span>}
            </div>
            <button type="button" className="btn ps__go" onClick={confirm} disabled={state === 'sending' || !strokes.length || !agree || !approve}>
              {state === 'sending' ? <span className="pt-spin" /> : t(`${P}.phone.finish`)}
            </button>
          </footer>
        </>
      )}

      {state === 'done' && (
        <div className="ps__msg">
          <span className="ps__tick" aria-hidden="true">✓</span>
          <h1>{t(`${P}.phone.doneTitle`)}</h1>
          <p>{t(`${P}.phone.doneText`)}</p>
        </div>
      )}

      {state === 'gone' && (
        <div className="ps__msg">
          <h1>{t(`${P}.phone.goneTitle`)}</h1>
          <p>{error || t(`${P}.phone.goneDefault`)} {t(`${P}.phone.goneTail`)}</p>
        </div>
      )}

      {state === 'loading' && <div className="ps__msg"><span className="pt-spin" /></div>}
    </div>
  );
}
