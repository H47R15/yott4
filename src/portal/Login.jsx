import { useEffect, useRef, useState } from 'react';
import FilamentFlow from '../horizonx/FilamentFlow.jsx';
import LogoMark from '../LogoMark.jsx';
import { api, panelFor } from './api.js';
import './portal.css';

const DEFAULT_DOMAIN = 'greenlinksltd.co.uk';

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

export default function Login() {
  const [cfg, setCfg] = useState({ staffDomain: DEFAULT_DOMAIN, googleClientId: null, devAuth: false });
  const [step, setStep] = useState('email'); // email | google | code | done
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [ready, setReady] = useState(false);
  const googleBtn = useRef(null);

  const staff = email.trim().toLowerCase().endsWith(`@${cfg.staffDomain}`);

  useEffect(() => {
    document.title = 'Sign in · Green Links Logistics LTD';
    const t = setTimeout(() => setReady(true), 60);
    api.me().then((me) => location.replace(panelFor(me.role))).catch(() => {});
    api.config().then(setCfg).catch(() => {});
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!cooldown) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const finish = (redirect) => { setStep('done'); setTimeout(() => location.assign(redirect), 700); };

  // Render Google's official button once we're on the staff step.
  useEffect(() => {
    if (step !== 'google' || !cfg.googleClientId) return;
    let cancelled = false;
    loadGoogle().then(() => {
      if (cancelled || !googleBtn.current) return;
      window.google.accounts.id.initialize({
        client_id: cfg.googleClientId,
        hd: cfg.staffDomain,
        login_hint: email.trim(),
        ux_mode: 'popup',
        callback: async ({ credential }) => {
          setError(''); setBusy(true);
          try { finish((await api.google(credential)).redirect); }
          catch (e) { setError(e.message); setBusy(false); }
        },
      });
      window.google.accounts.id.renderButton(googleBtn.current, {
        theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with', width: 320,
      });
    }).catch((e) => setError(e.message));
    return () => { cancelled = true; };
  }, [step, cfg.googleClientId, cfg.staffDomain, email]);

  async function submitEmail(e) {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      const { method } = await api.start(email);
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
    try { await api.start(email); setCooldown(30); setCode(''); }
    catch (err) { setError(err.message); }
    setBusy(false);
  }

  async function devLogin() {
    setError(''); setBusy(true);
    try { finish((await api.dev(email)).redirect); }
    catch (err) { setError(err.message); setBusy(false); }
  }

  const back = () => { setStep('email'); setError(''); setCode(''); };

  return (
    <div className={`pt-login ${ready ? 'is-in' : ''}`}>
      <div className="pt-login__bg" aria-hidden="true"><FilamentFlow /></div>
      <div className="pt-login__veil" aria-hidden="true" />
      <div className="grain" aria-hidden="true" />

      <header className="pt-login__top">
        <a className="logo" href="/" aria-label="Green Links Logistics LTD home">
          <LogoMark />
          <span className="logo__text">Green Links<small>Logistics LTD</small></span>
        </a>
        <a className="pt-link" href="/">← Back to site</a>
      </header>

      <main className="pt-login__main">
        <section className="pt-login__intro">
          <p className="eyebrow"><span className="dot" /> Client and staff portal</p>
          <h1 className="pt-login__title">
            <span className="line"><span>Welcome</span></span>
            <span className="line"><span><em>back</em><b>.</b></span></span>
          </h1>
          <p className="pt-login__lede">
            Track shipments, orders and invoices in one place. Staff sign in with their
            Green Links Google account.
          </p>
          <ul className="pt-login__trust">
            <li><i /> Encrypted session</li>
            <li><i /> UK hosted</li>
            <li><i /> Verified staff access</li>
          </ul>
        </section>

        <section className="pt-card" aria-live="polite">
          <div className="pt-card__glow" aria-hidden="true" />

          {step === 'email' && (
            <form key="email" className="pt-step" onSubmit={submitEmail} noValidate>
              <h2>Sign in</h2>
              <p className="pt-card__sub">Enter your email and we'll take you to the right place.</p>
              <label className="pt-field">
                <span>Email</span>
                <input
                  type="email" name="email" autoComplete="email" autoFocus required
                  placeholder="name@company.co.uk"
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); setError(''); }}
                />
              </label>
              <div className={`pt-hint ${staff ? 'is-staff' : ''}`}>
                {staff
                  ? <><b>Staff account</b> · you'll continue with Google</>
                  : <>Customers get a one-time code by email. No password needed.</>}
              </div>
              {error && <p className="pt-error" role="alert">{error}</p>}
              <button className="btn pt-btn" type="submit" disabled={busy}>
                {busy ? <span className="pt-spin" /> : <>Continue <span className="btn__arrow">→</span></>}
              </button>
            </form>
          )}

          {step === 'google' && (
            <div key="google" className="pt-step">
              <span className="pt-badge">Staff</span>
              <h2>Staff sign-in</h2>
              <p className="pt-card__sub">
                Continue with the Google account for <b>{email.trim()}</b>. Only verified
                @{cfg.staffDomain} accounts can open the admin panel.
              </p>
              {cfg.googleClientId
                ? <div className="pt-google" ref={googleBtn} />
                : <p className="pt-note">Google sign-in for staff isn't switched on yet. It needs a Google OAuth client ID on the server.</p>}
              {cfg.devAuth && (
                <button className="btn btn--ghost pt-btn" type="button" onClick={devLogin} disabled={busy}>
                  Dev sign-in (local only)
                </button>
              )}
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
              {cfg.devAuth && (
                <button className="btn btn--ghost pt-btn" type="button" onClick={devLogin} disabled={busy}>
                  Dev sign-in (local only)
                </button>
              )}
              <div className="pt-row">
                <button className="pt-link" type="button" onClick={back}>← Change email</button>
                <button className="pt-link" type="button" onClick={resend} disabled={busy || cooldown > 0}>
                  {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
                </button>
              </div>
            </form>
          )}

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
