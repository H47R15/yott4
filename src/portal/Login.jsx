import { useCallback, useEffect, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import LangSwitch from '../i18n/LangSwitch.jsx';
import FilamentFlow from '../horizonx/FilamentFlow.jsx';
import LogoMark from '../LogoMark.jsx';
import { api, panelFor } from './api.js';
import { navigate } from '../router.js';
import { useTurnstile } from './turnstile.js';
import './portal.css';

function loadGoogle() {
  if (window.google?.accounts?.id) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = resolve;
    s.onerror = () => reject(Object.assign(new Error("Couldn't load Google sign-in"), { code: 'google-load' }));
    document.head.append(s);
  });
}

const G_LOGO = (
  <svg viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.2l7.9 6.2C12.5 13.6 17.8 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z" />
    <path fill="#FBBC05" d="M10.6 28.6A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.6l-7.9-6.2A24 24 0 0 0 0 24c0 3.9.9 7.5 2.7 10.8l7.9-6.2z" />
    <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.2 0-11.5-4.1-13.4-9.9l-7.9 6.2C6.6 42.6 14.6 48 24 48z" />
  </svg>
);

// Our own button design, always. When Google is configured, Google's real button is
// rendered invisibly on top and stretched to fit, so the click (and the popup) still
// come from Google's widget; in local dev without a client ID it simulates Google.
function GoogleButton({ clientId, devAuth, hint, attempt, onCredential, onDev, onError, disabled }) {
  const { t, i18n } = useTranslation();
  const wrap = useRef(null);
  const slot = useRef(null);
  const [live, setLive] = useState(false);
  const cb = useRef(onCredential);
  cb.current = onCredential;
  useEffect(() => {
    if (!clientId) return undefined;
    let cancelled = false;
    let ro;
    // A fresh one-time nonce per attempt: the API rejects Google tokens without it (replay protection).
    Promise.all([loadGoogle(), api.nonce()]).then(([, { nonce }]) => {
      if (cancelled || !slot.current) return;
      window.google.accounts.id.initialize({
        client_id: clientId,
        nonce,
        login_hint: hint || undefined,
        ux_mode: 'popup',
        callback: ({ credential }) => cb.current(credential),
      });
      slot.current.innerHTML = '';
      window.google.accounts.id.renderButton(slot.current, {
        theme: 'filled_black', size: 'large', shape: 'pill', text: 'signin_with', width: 400, locale: i18n.resolvedLanguage,
      });
      // Stretch Google's (max 400px) button over ours so the whole pill is clickable.
      const fit = () => {
        const el = slot.current;
        const box = wrap.current;
        if (!el || !box) return;
        el.style.transform = 'none';
        const w = el.offsetWidth || 400;
        const h = el.offsetHeight || 44;
        el.style.transform = `scale(${box.offsetWidth / w}, ${box.offsetHeight / h})`;
      };
      fit();
      setTimeout(fit, 300);
      ro = new ResizeObserver(fit);
      ro.observe(wrap.current);
      setLive(true);
    }).catch((e) => onError(e.code === 'google-load' ? t('login.googleLoad') : e.message));
    return () => { cancelled = true; ro?.disconnect(); };
  }, [clientId, hint, attempt, onError, i18n.resolvedLanguage, t]);

  const face = <>{G_LOGO} {t('login.google')}{devAuth && !clientId && <small>dev</small>}</>;
  if (clientId) {
    return (
      <div className={`pt-gwrap${disabled ? ' is-disabled' : ''}`} ref={wrap}>
        <div className="pt-gbtn" aria-hidden="true">{face}</div>
        <div className="pt-gslot" ref={slot} style={{ visibility: live ? 'visible' : 'hidden' }} />
      </div>
    );
  }
  return (
    <button
      type="button" className="pt-gbtn" disabled={disabled}
      onClick={() => (devAuth ? onDev() : onError(t('login.googleOff')))}
    >
      {face}
    </button>
  );
}

// Touch phones: once the keyboard has slid up, bring the focused field back into what is still
// visible (the login can sit in a fixed overlay, where iOS doesn't always do it). One shared timer,
// so quick focus changes don't queue several scrolls, and nothing happens when the field is in view.
let keepTimer = 0;
function keepInView(e) {
  const el = e.currentTarget;
  if (!window.matchMedia('(max-width: 900px) and (pointer: coarse)').matches) return;
  clearTimeout(keepTimer);
  keepTimer = setTimeout(() => {
    if (!el.isConnected || document.activeElement !== el) return;
    const vv = window.visualViewport;
    const r = el.getBoundingClientRect();
    const top = vv ? vv.offsetTop : 0, bottom = top + (vv ? vv.height : window.innerHeight);
    if (r.top >= top + 16 && r.bottom <= bottom - 16) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, 320);
}

// Primary button: the label never disappears; while busy it reads "Sending..." next to a spinner.
function SubmitButton({ busy, label, busyLabel }) {
  return (
    <button className={`btn pt-btn${busy ? ' is-busy' : ''}`} type="submit" disabled={busy} aria-busy={busy}>
      {busy
        ? <><span className="pt-spin" aria-hidden="true" /> {busyLabel}</>
        : <>{label} <span className="btn__arrow" aria-hidden="true">→</span></>}
    </button>
  );
}

function CodeInput({ value, onChange, onComplete, disabled }) {
  const { t } = useTranslation();
  const refs = useRef([]);
  const digits = value.padEnd(6, ' ').slice(0, 6).split('');
  const set = (next) => {
    const clean = next.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    onChange(clean);
    if (clean.length === 6) onComplete(clean);
    refs.current[Math.min(clean.length, 5)]?.focus();
  };
  // First box on arrival, and again after a wrong code clears the row (the inputs were disabled while checking).
  useEffect(() => { if (!disabled && !value) refs.current[0]?.focus(); }, [disabled, value]);
  return (
    <div className="pt-code" onPaste={(e) => { e.preventDefault(); set(e.clipboardData.getData('text')); }}>
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => (refs.current[i] = el)}
          inputMode="text"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          enterKeyHint={i === 5 ? 'done' : 'next'}
          onFocus={i === 0 ? keepInView : undefined}
          aria-label={t('login.digit', { n: i + 1 })}
          maxLength={6}
          disabled={disabled}
          value={d.trim()}
          onChange={(e) => {
            const v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
            if (v.length > 1) return set(value.slice(0, i) + v);
            set(value.slice(0, i) + v + value.slice(i + 1));
          }}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !d.trim() && i > 0) { set(value.slice(0, i - 1)); e.preventDefault(); }
            if (e.key === 'ArrowLeft' && i > 0) refs.current[i - 1]?.focus();
            if (e.key === 'ArrowRight' && i < 5) refs.current[i + 1]?.focus();
          }}
        />
      ))}
    </div>
  );
}

export default function Login({ shared = false, active = true }) {
  const { t, i18n } = useTranslation();
  const [cfg, setCfg] = useState({ googleClientId: null, devAuth: false, turnstileSiteKey: null });
  const [attempt, setAttempt] = useState(0);
  const human = useTurnstile(cfg.turnstileSiteKey, 'login');
  const [step, setStep] = useState('email'); // email | google | code | done
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [cooldown, setCooldown] = useState(0);
  // Sent here because the session ended on a signed-in page: say so once, then drop ?expired from the address.
  const [notice, setNotice] = useState(() => {
    const p = new URLSearchParams(location.search);
    if (!p.has('expired')) return '';
    p.delete('expired');
    history.replaceState(history.state, '', location.pathname + (p.toString() ? `?${p}` : '') + location.hash);
    return t('login.expired');
  });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (active) document.title = t('login.docTitle');
  }, [active, t, i18n.resolvedLanguage]);

  // Shared mode: back to the hero by reversing the crossfade (Esc works too).
  const leave = (e) => {
    if (!shared) return;
    e?.preventDefault();
    if (history.state?.from === 'home') history.back(); else navigate('/');
  };
  useEffect(() => {
    if (!shared || !active) return undefined;
    const onKey = (e) => { if (e.key === 'Escape' && !document.activeElement?.matches('input')) leave(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    const t = setTimeout(() => setReady(true), 60);
    api.me().then((me) => location.replace(me.home || panelFor(me.role, me.status))).catch(() => {});
    api.config().then(setCfg).catch(() => {});
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!cooldown) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const finish = (redirect) => { setStep('done'); setTimeout(() => location.assign(redirect), 700); };

  const onGoogle = async (credential) => {
    setError(''); setBusy(true);
    try { finish((await api.google(credential, await human.getToken())).redirect); }
    catch (e) { setError(e.message); setBusy(false); setAttempt((a) => a + 1); }
  };
  const showError = useCallback((msg) => setError(msg), []);

  async function submitEmail(e) {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      const { method } = await api.start(email, await human.getToken());
      setCode('');
      if (method === 'code') setCooldown(30);
      setStep(method === 'google' ? 'google' : 'code');
    } catch (err) { setError(err.message); }
    setBusy(false);
  }

  async function submitCode(value = code) {
    if (value.length !== 6) { setError(t('login.allDigits')); return; }
    setError(''); setBusy(true);
    try { finish((await api.code(email, value)).redirect); }
    catch (err) { setError(err.message); setCode(''); setBusy(false); }
  }

  async function resend() {
    setError(''); setNotice(''); setBusy(true);
    try { await api.start(email, await human.getToken()); setCooldown(30); setCode(''); setNotice(t('login.resent')); }
    catch (err) { setError(err.message); }
    setBusy(false);
  }

  async function devLogin() {
    if (!email.trim()) { setError(t('login.devNeedsEmail')); return; }
    setError(''); setBusy(true);
    try { finish((await api.dev(email)).redirect); }
    catch (err) { setError(err.message); setBusy(false); }
  }

  const back = () => { setStep('email'); setError(''); setNotice(''); setCode(''); };

  return (
    // data-lenis-prevent: on the home page Lenis is stopped while this overlay is open, and a
    // stopped Lenis cancels every wheel and touchmove it sees, which froze the overlay on phones.
    <div data-lenis-prevent className={`pt-login ${shared ? 'pt-login--shared' : ''} ${ready && active ? 'is-in' : ''} ${shared && !active ? 'is-out' : ''}`}>
      {!shared && <div className="pt-login__bg" aria-hidden="true"><FilamentFlow /></div>}
      <div className="pt-login__veil" aria-hidden="true" />
      {!shared && <div className="grain" aria-hidden="true" />}

      <header className="pt-login__top">
        <a className="logo" href="/" onClick={leave} aria-label={t('login.home')}>
          <LogoMark />
        </a>
        <div className="pt-login__top-right">
          <LangSwitch />
          <a className="pt-link" href="/" onClick={leave}>{t('login.back')}</a>
        </div>
      </header>

      <main className="pt-login__main">
        <section className="pt-login__intro">
          <p className="eyebrow"><span className="dot" /> {t('login.eyebrow')}</p>
          <h1 className="pt-login__title">
            <span className="line"><span>{t('login.title1')}</span></span>
            <span className="line"><span><em>{t('login.title2Em')}</em><b>.</b></span></span>
          </h1>
          <p className="pt-login__lede">
            {t('login.lede')}
          </p>
          <ul className="pt-login__trust">
            <li><i /> {t('login.trust.encrypted')}</li>
            <li><i /> {t('login.trust.hosted')}</li>
            <li><i /> {t('login.trust.trade')}</li>
          </ul>
        </section>

        <section className={`pt-card pt-card--${step}`} aria-live="polite">
          <div className="pt-card__glow" aria-hidden="true" />

          {step === 'email' && (
            <form key="email" className="pt-step" onSubmit={submitEmail} noValidate>
              <h2>{t('login.signIn')}</h2>
              <p className="pt-card__sub">{t('login.sub')}</p>
              <GoogleButton
                clientId={cfg.googleClientId} devAuth={cfg.devAuth} disabled={busy} attempt={attempt}
                onCredential={onGoogle} onDev={devLogin} onError={showError}
              />
              <div className="pt-or"><span>{t('login.or')}</span></div>
              <label className="pt-field">
                <span>{t('login.email')}</span>
                <input
                  type="email" name="email" id="pt-email" autoComplete="email" required
                  inputMode="email" enterKeyHint="send" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                  placeholder={t('login.emailPlaceholder')}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? 'pt-login-error' : undefined}
                  value={email}
                  onFocus={keepInView}
                  onChange={(e) => { setEmail(e.target.value); setError(''); }}
                />
              </label>
              {error && <p className="pt-error" id="pt-login-error" role="alert">{error}</p>}
              {notice && !error && <p className="pt-ok" role="status">{notice}</p>}
              <SubmitButton busy={busy} label={t('login.sendCode')} busyLabel={t('login.sending')} />
              <p className="pt-fine">{t('login.fine')}</p>
            </form>
          )}

          {step === 'google' && (
            <div key="google" className="pt-step">
              <h2>{t('login.googleTitle')}</h2>
              <p className="pt-card__sub"><Trans i18nKey="login.googleSub" values={{ email: email.trim() }} components={{ b: <b /> }} /></p>
              <GoogleButton
                clientId={cfg.googleClientId} devAuth={cfg.devAuth} hint={email.trim()} disabled={busy} attempt={attempt}
                onCredential={onGoogle} onDev={devLogin} onError={showError}
              />
              {error && <p className="pt-error" role="alert">{error}</p>}
              <button className="pt-link pt-back" type="button" onClick={back}>{t('login.differentEmail')}</button>
            </div>
          )}

          {step === 'code' && (
            <form key="code" className="pt-step" onSubmit={(e) => { e.preventDefault(); submitCode(); }}>
              <h2>{t('login.codeTitle')}</h2>
              <p className="pt-card__sub"><Trans i18nKey="login.codeSub" values={{ email: email.trim() }} components={{ b: <b /> }} /></p>
              <CodeInput value={code} onChange={(v) => { setCode(v); setError(''); setNotice(''); }} onComplete={submitCode} disabled={busy} />
              {error && <p className="pt-error" role="alert">{error}</p>}
              {notice && !error && <p className="pt-ok" role="status">{notice}</p>}
              <SubmitButton busy={busy} label={t('login.verify')} busyLabel={t('login.verifying')} />
              <div className="pt-row">
                <button className="pt-link" type="button" onClick={back}>{t('login.changeEmail')}</button>
                <button className="pt-link" type="button" onClick={resend} disabled={busy || cooldown > 0}>
                  {cooldown > 0 ? t('login.resendIn', { s: cooldown }) : t('login.resend')}
                </button>
              </div>
            </form>
          )}

          <div className="pt-ts" ref={human.box} />

          {step === 'done' && (
            <div key="done" className="pt-step pt-done">
              <span className="pt-check" aria-hidden="true">
                <svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
              </span>
              <h2>{t('login.doneTitle')}</h2>
              <p className="pt-card__sub">{t('login.doneSub')}</p>
            </div>
          )}
        </section>
      </main>

      <footer className="pt-login__foot">
        <span>{t('login.legal', { year: new Date().getFullYear() })}</span>
        <a className="pt-link" href="mailto:b2b@yott4.com">{t('login.help')} b2b@yott4.com</a>
      </footer>
    </div>
  );
}
