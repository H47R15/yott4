import { useCallback, useEffect, useRef, useState } from 'react';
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
    s.onerror = () => reject(new Error("Couldn't load Google sign-in"));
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
        theme: 'filled_black', size: 'large', shape: 'pill', text: 'signin_with', width: 400,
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
    }).catch((e) => onError(e.message));
    return () => { cancelled = true; ro?.disconnect(); };
  }, [clientId, hint, attempt, onError]);

  const face = <>{G_LOGO} Sign in with Google{devAuth && !clientId && <small>dev</small>}</>;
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
      onClick={() => (devAuth ? onDev() : onError("Google sign-in is temporarily disabled. Please use your email for now."))}
    >
      {face}
    </button>
  );
}

function CodeInput({ value, onChange, onComplete, disabled }) {
  const refs = useRef([]);
  const digits = value.padEnd(6, ' ').slice(0, 6).split('');
  const set = (next) => {
    const clean = next.replace(/\D/g, '').slice(0, 6);
    onChange(clean);
    if (clean.length === 6) onComplete(clean);
    refs.current[Math.min(clean.length, 5)]?.focus();
  };
  useEffect(() => { refs.current[0]?.focus(); }, []);
  return (
    <div className="pt-code" onPaste={(e) => { e.preventDefault(); set(e.clipboardData.getData('text')); }}>
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => (refs.current[i] = el)}
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          aria-label={`Digit ${i + 1}`}
          maxLength={6}
          disabled={disabled}
          value={d.trim()}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, '');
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
  const [cfg, setCfg] = useState({ googleClientId: null, devAuth: false, turnstileSiteKey: null });
  const [attempt, setAttempt] = useState(0);
  const human = useTurnstile(cfg.turnstileSiteKey, 'login');
  const [step, setStep] = useState('email'); // email | google | code | done
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (active) document.title = 'Sign in · Green Links Logistics LTD';
  }, [active]);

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
    if (value.length !== 6) { setError('Enter all 6 digits'); return; }
    setError(''); setBusy(true);
    try { finish((await api.code(email, value)).redirect); }
    catch (err) { setError(err.message); setCode(''); setBusy(false); }
  }

  async function resend() {
    setError(''); setBusy(true);
    try { await api.start(email, await human.getToken()); setCooldown(30); setCode(''); }
    catch (err) { setError(err.message); }
    setBusy(false);
  }

  async function devLogin() {
    if (!email.trim()) { setError('Dev mode: type an email first, then press the Google button'); return; }
    setError(''); setBusy(true);
    try { finish((await api.dev(email)).redirect); }
    catch (err) { setError(err.message); setBusy(false); }
  }

  const back = () => { setStep('email'); setError(''); setCode(''); };

  return (
    <div className={`pt-login ${shared ? 'pt-login--shared' : ''} ${ready && active ? 'is-in' : ''} ${shared && !active ? 'is-out' : ''}`}>
      {!shared && <div className="pt-login__bg" aria-hidden="true"><FilamentFlow /></div>}
      <div className="pt-login__veil" aria-hidden="true" />
      {!shared && <div className="grain" aria-hidden="true" />}

      <header className="pt-login__top">
        <a className="logo" href="/" onClick={leave} aria-label="Green Links Logistics LTD home">
          <LogoMark />
          <span className="logo__text">Green Links<small>Logistics LTD</small></span>
        </a>
        <a className="pt-link" href="/" onClick={leave}>← Back to site</a>
      </header>

      <main className="pt-login__main">
        <section className="pt-login__intro">
          <p className="eyebrow"><span className="dot" /> Client portal</p>
          <h1 className="pt-login__title">
            <span className="line"><span>Welcome</span></span>
            <span className="line"><span><em>back</em><b>.</b></span></span>
          </h1>
          <p className="pt-login__lede">
            Browse our trade catalogue and price list, place orders and track every
            shipment in one place.
          </p>
          <ul className="pt-login__trust">
            <li><i /> Encrypted session</li>
            <li><i /> UK hosted</li>
            <li><i /> Trade accounts</li>
          </ul>
        </section>

        <section className="pt-card" aria-live="polite">
          <div className="pt-card__glow" aria-hidden="true" />

          {step === 'email' && (
            <form key="email" className="pt-step" onSubmit={submitEmail} noValidate>
              <h2>Sign in</h2>
              <p className="pt-card__sub">Welcome to the Green Links client portal.</p>
              <GoogleButton
                clientId={cfg.googleClientId} devAuth={cfg.devAuth} disabled={busy} attempt={attempt}
                onCredential={onGoogle} onDev={devLogin} onError={showError}
              />
              <div className="pt-or"><span>or use your email</span></div>
              <label className="pt-field">
                <span>Email</span>
                <input
                  type="email" name="email" autoComplete="email" required
                  placeholder="name@company.co.uk"
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); setError(''); }}
                />
              </label>
              {error && <p className="pt-error" role="alert">{error}</p>}
              <button className="btn pt-btn" type="submit" disabled={busy}>
                {busy ? <span className="pt-spin" /> : <>Email me a sign-in code <span className="btn__arrow">→</span></>}
              </button>
              <p className="pt-fine">New here? Sign in either way and we'll ask for your company details.</p>
            </form>
          )}

          {step === 'google' && (
            <div key="google" className="pt-step">
              <h2>Continue with Google</h2>
              <p className="pt-card__sub"><b>{email.trim()}</b> signs in with Google.</p>
              <GoogleButton
                clientId={cfg.googleClientId} devAuth={cfg.devAuth} hint={email.trim()} disabled={busy} attempt={attempt}
                onCredential={onGoogle} onDev={devLogin} onError={showError}
              />
              {error && <p className="pt-error" role="alert">{error}</p>}
              <button className="pt-link pt-back" type="button" onClick={back}>← Use a different email</button>
            </div>
          )}

          {step === 'code' && (
            <form key="code" className="pt-step" onSubmit={(e) => { e.preventDefault(); submitCode(); }}>
              <h2>Check your inbox</h2>
              <p className="pt-card__sub">We sent a 6-digit code to <b>{email.trim()}</b>. It expires in 10 minutes.</p>
              <CodeInput value={code} onChange={(v) => { setCode(v); setError(''); }} onComplete={submitCode} disabled={busy} />
              {error && <p className="pt-error" role="alert">{error}</p>}
              <button className="btn pt-btn" type="submit" disabled={busy}>
                {busy ? <span className="pt-spin" /> : <>Verify and sign in <span className="btn__arrow">→</span></>}
              </button>
              <div className="pt-row">
                <button className="pt-link" type="button" onClick={back}>← Change email</button>
                <button className="pt-link" type="button" onClick={resend} disabled={busy || cooldown > 0}>
                  {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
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
              <h2>You're in</h2>
              <p className="pt-card__sub">Opening your dashboard…</p>
            </div>
          )}
        </section>
      </main>

      <footer className="pt-login__foot">
        <span>© {new Date().getFullYear()} Green Links Logistics LTD · Company no. 16856885</span>
        <a className="pt-link" href="mailto:wholesale@greenlinksltd.co.uk">Need help? wholesale@greenlinksltd.co.uk</a>
      </footer>
    </div>
  );
}
