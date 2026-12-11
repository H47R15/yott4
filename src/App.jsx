import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import LogoMark from './LogoMark.jsx';
import FilamentFlow from './horizonx/FilamentFlow.jsx';
import PixelBeams from './horizonx/PixelBeams.jsx';
import { startScroll, scrollTo, lockScroll } from './scroll.js';
import { navigate } from './router.js';

const loadLogin = () => import('./portal/Login.jsx');
const Login = lazy(loadLogin);
import LogisticsScene from './LogisticsScene.jsx';
import { MAP_W, MAP_H, UK_PATH, IE_PATH, UK_DOTS, HUB_POS, SHETLAND_PATH, SHETLAND_INSET } from './ukMap.js';

/* ───────────────────────── helpers ───────────────────────── */

function Logo() {
  return (
    <a className="logo" href="#top" onClick={(e) => { e.preventDefault(); scrollTo('#top'); }} aria-label="Green Links Logistics LTD home">
      <LogoMark />
      <span className="logo__text">Green Links<small>Logistics LTD</small></span>
    </a>
  );
}

function Counter({ to, suffix = '', decimals = 0, duration = 2000 }) {
  const ref = useRef(null);
  const [v, setV] = useState(0);
  useEffect(() => {
    const el = ref.current;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      const t0 = performance.now();
      const step = (t) => {
        const k = Math.min(1, (t - t0) / duration);
        setV(to * (1 - Math.pow(1 - k, 4)));
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }, { threshold: 0.6 });
    io.observe(el);
    return () => io.disconnect();
  }, [to, duration]);
  return <span ref={ref}>{v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}{suffix}</span>;
}

function Marquee({ items, reverse, className = '' }) {
  const row = [...items, ...items];
  return (
    <div className={`marquee ${reverse ? 'is-reverse' : ''} ${className}`} aria-hidden="true">
      <div className="marquee__track">
        {row.map((t, i) => (<span key={i}>{t}<i>✦</i></span>))}
      </div>
    </div>
  );
}

function Tilt({ children, className = '' }) {
  const ref = useRef(null);
  const onMove = (e) => {
    const r = ref.current.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    ref.current.style.setProperty('--rx', `${(-y * 10).toFixed(2)}deg`);
    ref.current.style.setProperty('--ry', `${(x * 12).toFixed(2)}deg`);
    ref.current.style.setProperty('--mx', `${((x + 0.5) * 100).toFixed(1)}%`);
    ref.current.style.setProperty('--my', `${((y + 0.5) * 100).toFixed(1)}%`);
  };
  const onLeave = () => {
    ref.current.style.setProperty('--rx', '0deg');
    ref.current.style.setProperty('--ry', '0deg');
  };
  return <div ref={ref} className={`tilt ${className}`} onPointerMove={onMove} onPointerLeave={onLeave}>{children}</div>;
}

/* ───────────────────────── loader + cursor ───────────────────────── */

function Loader({ onReveal }) {
  const [n, setN] = useState(0);
  const [out, setOut] = useState(false);
  const [gone, setGone] = useState(false);
  const reveal = useRef(onReveal);
  useEffect(() => {
    const t0 = performance.now();
    let raf, timer;
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / 1500);
      setN(Math.round(100 * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
      else { setOut(true); reveal.current(); timer = setTimeout(() => setGone(true), 1300); }
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); clearTimeout(timer); };
  }, []);
  if (gone) return null;
  return (
    <div className={`loader ${out ? 'is-out' : ''}`} aria-hidden="true">
      <div className="loader__inner">
        <Logo />
        <div className="loader__bar"><span style={{ transform: `scaleX(${n / 100})` }} /></div>
        <div className="loader__meta"><span>Routing shipments</span><span>{String(n).padStart(3, '0')}</span></div>
      </div>
    </div>
  );
}

function Cursor() {
  const ref = useRef(null);
  useEffect(() => {
    if (window.matchMedia('(pointer: coarse)').matches) return;
    let x = innerWidth / 2, y = innerHeight / 2, cx = x, cy = y, raf;
    const move = (e) => { x = e.clientX; y = e.clientY; };
    const over = (e) => ref.current?.classList.toggle('is-hover', !!e.target.closest('a,button,.tilt'));
    const loop = () => {
      cx += (x - cx) * 0.16; cy += (y - cy) * 0.16;
      if (ref.current) ref.current.style.transform = `translate3d(${cx}px,${cy}px,0)`;
      raf = requestAnimationFrame(loop);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerover', over);
    raf = requestAnimationFrame(loop);
    return () => { removeEventListener('pointermove', move); removeEventListener('pointerover', over); cancelAnimationFrame(raf); };
  }, []);
  return <div ref={ref} className="cursor" aria-hidden="true"><span /></div>;
}

/* ───────────────────────── sections ───────────────────────── */

// On the hero, open the login in place: the shader keeps running, only the content swaps.
function openLogin(e) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
  if (window.scrollY > window.innerHeight * 0.6) return; // scrolled away: normal page load
  e.preventDefault();
  if (window.scrollY > 2) scrollTo('#top');
  loadLogin().then(() => navigate('/login', { from: 'home' }));
}

function Nav() {
  const go = (id) => (e) => { e.preventDefault(); scrollTo(id); };
  return (
    <header className="nav">
      <Logo />
      <nav>
        <a href="#divisions" onClick={go('#divisions')}>Divisions</a>
        <a href="#network" onClick={go('#network')}>Network</a>
        <a href="#games" onClick={go('#games')}>Games</a>
        <a href="#process" onClick={go('#process')}>Process</a>
      </nav>
      <div className="nav__actions">
        <a className="nav__signin" href="/login" onMouseEnter={loadLogin} onFocus={loadLogin} onClick={openLogin}>Sign in</a>
        <a className="btn btn--small" href="#contact" onClick={go('#contact')}>Get a quote</a>
      </div>
    </header>
  );
}

function Hero() {
  return (
    <section className="hero" id="top">
      <div className="hero__bg"><FilamentFlow /></div>
      <div className="hero__vignette" />
      <div className="hero__content">
        <p className="eyebrow hero__eyebrow"><span className="dot" /> Logistics · Merchandise · Video Games</p>
        <h1 className="hero__title">
          <span className="line"><span>We move the</span></span>
          <span className="line"><span><em>things</em> people</span></span>
          <span className="line"><span>love<b>.</b></span></span>
        </h1>
        <div className="hero__foot">
          <p className="hero__lede">
            Green Links connects brands, studios and retailers to every shelf, screen and doorstep,
            from the container yard to launch day.
          </p>
          <div className="hero__cta">
            <a className="btn" href="#contact" onClick={(e) => { e.preventDefault(); scrollTo('#contact'); }}>
              Start shipping <span className="btn__arrow">→</span>
            </a>
            <a className="btn btn--ghost" href="#divisions" onClick={(e) => { e.preventDefault(); scrollTo('#divisions'); }}>
              Explore divisions
            </a>
          </div>
        </div>
      </div>
      <div className="hero__scroll"><span>Scroll</span><i /></div>
    </section>
  );
}

const MANIFESTO = 'Every hoodie, collector box and day-one game key travels a chain of a hundred hands. We make that chain invisible: fast, traceable and green from first mile to last.';

function Manifesto() {
  const words = MANIFESTO.split(' ');
  return (
    <section className="manifesto" data-progress="view">
      <p className="eyebrow">( 01 ) Who we are</p>
      <p className="manifesto__text" style={{ '--n': words.length }}>
        {words.map((w, i) => (
          <span key={i} style={{ '--i': i }} className={/invisible|green|day-one/.test(w) ? 'hl' : ''}>{w} </span>
        ))}
      </p>
    </section>
  );
}

function MerchArt() {
  return (
    <div className="art art--merch" aria-hidden="true">
      {['TEE / 240GSM', 'HOODIE / ORGANIC', 'PIN / ENAMEL', 'CAP / 6-PANEL'].map((t, i) => (
        <div key={t} className="tag" style={{ '--i': i }}>
          <span className="tag__hole" />
          <span className="tag__sku">GL-{(4821 + i * 137).toString()}</span>
          <span className="tag__name">{t}</span>
          <span className="tag__bar">{'|||| || ||| | |||| ||'}</span>
        </div>
      ))}
    </div>
  );
}

function GameArt() {
  return (
    <div className="art art--game" aria-hidden="true">
      <div className="disc"><span /></div>
      <div className="case">
        <span className="case__band">GL&nbsp;EDITION</span>
        <span className="case__title">DAY<br />ONE</span>
      </div>
    </div>
  );
}

const DIVISIONS = [
  {
    no: '02', name: 'Logistics', art: <LogisticsScene />,
    copy: 'Road, rail and port freight with bonded warehousing across the UK. One dashboard, every pallet, live.',
    points: ['Freight forwarding', 'Bonded warehousing', 'Customs brokerage', 'Last-mile delivery'],
  },
  {
    no: '03', name: 'Merchandise', art: <MerchArt />,
    copy: 'Sourcing, production and fulfilment for brands, artists and franchises, sustainably made and shipped on time.',
    points: ['Ethical sourcing', 'Print & production', 'Drop fulfilment', 'Retail replenishment'],
  },
  {
    no: '04', name: 'Video Games', art: <GameArt />,
    copy: 'Physical and digital distribution for publishers of every size. Street-date secure, region-ready, launch-day perfect.',
    points: ['Physical distribution', 'Collector editions', 'Digital key supply', 'Street-date control'],
  },
];

function Divisions() {
  return (
    <section className="divisions" id="divisions" data-progress="pin" data-hscroll>
      <div className="divisions__sticky">
        <div className="divisions__progress"><span /></div>
        <div className="divisions__track" data-track>
          <div className="panel panel--intro">
            <p className="eyebrow">Three divisions</p>
            <h2 className="display">One chain.<br /><em>Three</em> engines.</h2>
            <p className="muted">Scroll to move through what we do →</p>
          </div>
          {DIVISIONS.map((d) => (
            <article className="panel panel--division" key={d.name}>
              <div className="panel__art">{d.art}</div>
              <div className="panel__body">
                <p className="eyebrow">( {d.no} )</p>
                <h3>{d.name}</h3>
                <p className="muted">{d.copy}</p>
                <ul>{d.points.map((p) => <li key={p}>{p}</li>)}</ul>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

const HUBS = Object.fromEntries(HUB_POS.map((h) => [h.name, h]));
// label placement: [dx, dy, anchor]
const LABEL = {
  Birmingham: [-10, 4, 'end'], Manchester: [-10, 4, 'end'], Leeds: [10, -6, 'start'], Newcastle: [10, 4, 'start'],
  Edinburgh: [10, -6, 'start'], Glasgow: [-10, -6, 'end'], Belfast: [-10, -8, 'end'], Cardiff: [-10, 4, 'end'],
  Bristol: [-4, 20, 'end'], London: [10, 14, 'start'], Felixstowe: [0, -14, 'middle'], Southampton: [10, 16, 'start'],
};
const ROUTES = [
  ['Leicester', 'London'], ['Leicester', 'Birmingham'], ['Leicester', 'Manchester'], ['Leicester', 'Leeds'],
  ['Leicester', 'Felixstowe'], ['Leicester', 'Southampton'], ['Leicester', 'Bristol'], ['Bristol', 'Cardiff'],
  ['Leeds', 'Newcastle'], ['Newcastle', 'Edinburgh'], ['Edinburgh', 'Glasgow'], ['Manchester', 'Glasgow'],
  ['Glasgow', 'Belfast', 'sea'],
];
const SEA_LABELS = [
  { t: 'NORTH SEA', x: 470, y: 330 }, { t: 'IRISH SEA', x: 228, y: 500 },
  { t: 'ENGLISH CHANNEL', x: 330, y: 772 }, { t: 'ATLANTIC OCEAN', x: 70, y: 170 },
];

function curve(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const mx = (a.x + b.x) / 2 - dy * 0.14, my = (a.y + b.y) / 2 + dx * 0.14;
  return `M${a.x} ${a.y} Q${mx.toFixed(1)} ${my.toFixed(1)} ${b.x} ${b.y}`;
}

function Network() {
  const hq = HUBS.Leicester;
  const inset = SHETLAND_INSET;
  return (
    <section className="network" id="network" data-progress="pin">
      <div className="network__sticky">
        <div className="network__side">
          <div className="network__head">
            <p className="eyebrow">( 05 ) UK network</p>
            <h2 className="display">Linked across<br /><em>every</em> corner<br />of the UK.</h2>
            <p className="muted">Headquartered in Leicester, at the heart of the UK’s golden logistics triangle. From here our network reaches England, Scotland, Wales and Northern Ireland, with most of the country inside a four-hour drive.</p>
          </div>
          <div className="network__stats">
            <div><strong><Counter to={13} /></strong><span>UK hubs & depots</span></div>
            <div><strong><Counter to={98} suffix="%" /></strong><span>of UK postcodes next-day</span></div>
            <div><strong><Counter to={99.7} decimals={1} suffix="%" /></strong><span>on-time delivery</span></div>
            <div><strong><Counter to={60} suffix="%" /></strong><span>lower-carbon lanes</span></div>
          </div>
        </div>
        <svg className="map" viewBox={`0 0 ${MAP_W} ${MAP_H}`} preserveAspectRatio="xMidYMid meet" aria-label="Map of the UK showing the Green Links headquarters in Leicester and routes to twelve hubs">
          <defs>
            <linearGradient id="land" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#5cff9d" stopOpacity="0.07" />
              <stop offset="100%" stopColor="#5cff9d" stopOpacity="0.03" />
            </linearGradient>
            <radialGradient id="hq-glow">
              <stop offset="0%" stopColor="#5cff9d" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#5cff9d" stopOpacity="0" />
            </radialGradient>
          </defs>

          <g className="map__sea">
            {SEA_LABELS.map((l) => <text key={l.t} x={l.x} y={l.y} textAnchor="middle">{l.t}</text>)}
          </g>
          <path className="map__ireland" d={IE_PATH} />
          <text className="map__country" x="70" y="590">IRELAND</text>
          <path className="map__land" d={UK_PATH} />
          <g className="map__dots">{UK_DOTS.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="1.1" />)}</g>

          <g className="map__inset">
            <rect x={inset.x} y={inset.y} width={inset.w} height={inset.h} rx="6" />
            <path className="map__land" d={SHETLAND_PATH} />
            <text x={inset.x + 8} y={inset.y + inset.h - 8}>SHETLAND</text>
          </g>

          <circle cx={hq.x} cy={hq.y} r="70" fill="url(#hq-glow)" className="map__hqglow" />

          <g className="map__routes">
            {ROUTES.map(([a, b, kind], i) => (
              <path key={i} className={kind === 'sea' ? 'is-sea' : ''} d={curve(HUBS[a], HUBS[b])} pathLength="1" style={{ '--d': (i / ROUTES.length) * 0.55 }} />
            ))}
          </g>
          <g className="map__pulses">
            {ROUTES.slice(0, 8).map(([a, b], i) => (
              <circle key={i} r="2.6">
                <animateMotion dur={`${2.4 + (i % 4) * 0.6}s`} repeatCount="indefinite" path={curve(HUBS[a], HUBS[b])} />
              </circle>
            ))}
          </g>

          <g className="map__hubs">
            {HUB_POS.filter((h) => h.kind !== 'hq').map((h, i) => {
              const [dx, dy, anchor] = LABEL[h.name];
              return (
                <g key={h.name} transform={`translate(${h.x} ${h.y})`} style={{ '--d': 0.1 + i * 0.04 }}>
                  <circle className="ring" r="9" />
                  <circle className="core" r="3.4" />
                  <text x={dx} y={dy} textAnchor={anchor}>{h.name}</text>
                </g>
              );
            })}
          </g>

          <g className="map__hq" transform={`translate(${hq.x} ${hq.y})`}>
            <circle className="ring" r="16" />
            <circle className="ring ring--2" r="16" />
            <circle className="halo" r="9" />
            <circle className="core" r="5" />
            <g transform="translate(14 -44)">
              <rect width="128" height="34" rx="9" />
              <text className="hq-kicker" x="12" y="14">HEADQUARTERS</text>
              <text className="hq-name" x="12" y="27">Leicester · LE7</text>
            </g>
            <path className="hq-leader" d="M5 -5 L14 -14" />
          </g>

          <g className="map__furniture">
            <g transform={`translate(24 ${MAP_H - 34})`}>
              <rect x="0" y="0" width="37" height="4" className="sb-a" />
              <rect x="37" y="0" width="37" height="4" className="sb-b" />
              <text x="0" y="18">0</text><text x="74" y="18" textAnchor="end">100 km</text>
            </g>
            <g transform={`translate(${MAP_W - 34} ${inset.y + inset.h + 34})`}>
              <path d="M0 -14 L6 6 L0 2 L-6 6 Z" />
              <text y="22" textAnchor="middle">N</text>
            </g>
          </g>
        </svg>
      </div>
    </section>
  );
}

const RELEASES = [
  { title: 'Neon Harbor', meta: 'Collector’s Edition · PS5 / Xbox', hue: 145 },
  { title: 'Iron Bloom', meta: 'Standard + Steelbook · Switch 2', hue: 165 },
  { title: 'Skyline Rush', meta: 'Digital keys · PC', hue: 120 },
];

function Games() {
  return (
    <section className="games" id="games">
      <div className="games__bg"><PixelBeams /></div>
      <Marquee className="marquee--outline" items={['Launch day', 'Street date', 'Collector boxes', 'Digital keys']} />
      <div className="games__inner">
        <div className="games__copy" data-reveal>
          <p className="eyebrow">( 06 ) Video games</p>
          <h2 className="display">Launch day,<br /><em>everywhere</em> at once.</h2>
          <p className="muted">
            We hold your stock under lock until the second it drops, then land it in stores and homes
            across all four UK nations at the same moment. Physical, digital and the deluxe box in between.
          </p>
          <div className="platforms">
            {['PlayStation', 'Xbox', 'Nintendo', 'PC / Steam', 'Retail', 'Direct-to-fan'].map((p) => <span key={p}>{p}</span>)}
          </div>
        </div>
        <div className="games__cards">
          {RELEASES.map((r, i) => (
            <div key={r.title} data-reveal style={{ '--delay': `${i * 0.12}s` }}>
              <Tilt className="release">
                <div className="release__cover" style={{ '--h': r.hue }}>
                  <span className="release__badge">Shipping</span>
                  <span className="release__title">{r.title}</span>
                </div>
                <p className="release__meta">{r.meta}</p>
              </Tilt>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

const STEPS = [
  { t: 'Plan', d: 'We map your products, markets and launch dates into one supply plan.' },
  { t: 'Source', d: 'Factories, printers and publishers vetted for quality and footprint.' },
  { t: 'Store', d: 'Bonded, secure, climate-controlled hubs close to your customers.' },
  { t: 'Deliver', d: 'Freight, retail and last-mile, tracked live to the doorstep.' },
];

function Process() {
  return (
    <section className="process" id="process" data-progress="view">
      <div className="process__head" data-reveal>
        <p className="eyebrow">( 07 ) How it works</p>
        <h2 className="display">From factory floor<br />to <em>front door.</em></h2>
      </div>
      <ol className="steps">
        <span className="steps__line"><span /></span>
        {STEPS.map((s, i) => (
          <li key={s.t} data-reveal style={{ '--delay': `${i * 0.1}s` }}>
            <span className="steps__no">0{i + 1}</span>
            <h3>{s.t}</h3>
            <p className="muted">{s.d}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Contact() {
  const [sent, setSent] = useState(false);
  return (
    <section className="contact" id="contact">
      <Marquee items={['Let’s link up', 'Ship smarter', 'Go green']} />
      <div className="contact__inner">
        <div data-reveal>
          <h2 className="display contact__title">Ready to<br /><em>move?</em></h2>
          <p className="muted">Tell us what you ship and where. A specialist replies within one business day.</p>
          <div className="contact__direct">
            <a href="tel:+447456622547"><span>Call us</span>+44 7456 622547</a>
            <a href="mailto:wholesale@greenlinksltd.co.uk"><span>Wholesale</span>wholesale@greenlinksltd.co.uk</a>
          </div>
        </div>
        <form className="form" data-reveal onSubmit={(e) => { e.preventDefault(); setSent(true); }}>
          {sent ? (
            <div className="form__done"><strong>Thanks, we’re on it.</strong><span>Expect a reply within one business day.</span></div>
          ) : (
            <>
              <label><span>Name</span><input required name="name" autoComplete="name" /></label>
              <label><span>Work email</span><input required type="email" name="email" autoComplete="email" /></label>
              <label><span>What do you need?</span>
                <select name="need" defaultValue="Logistics">
                  <option>Logistics</option><option>Merchandise</option><option>Video game distribution</option><option>All of it</option>
                </select>
              </label>
              <label><span>Tell us more</span><textarea name="msg" rows="3" /></label>
              <button className="btn" type="submit">Send request <span className="btn__arrow">→</span></button>
            </>
          )}
        </form>
      </div>
      <footer className="footer">
        <Logo />
        <address className="footer__legal">
          <span>© {new Date().getFullYear()} Green Links Logistics LTD. All rights reserved.</span>
          <span>Registered in England &amp; Wales, company no. 16856885 · Registered office: 8 Sturrock Close, Thurnby, Leicestershire, LE7 9QP</span>
        </address>
        <div className="footer__links"><a href="tel:+447456622547">+44 7456 622547</a><a href="mailto:wholesale@greenlinksltd.co.uk">wholesale@greenlinksltd.co.uk</a><a href="/privacy.html">Privacy</a><a href="#top" onClick={(e) => { e.preventDefault(); scrollTo('#top'); }}>Back to top ↑</a></div>
      </footer>
    </section>
  );
}

/* ───────────────────────── app ───────────────────────── */

export default function App({ login = false }) {
  const [ready, setReady] = useState(login);
  const [loginMounted, setLoginMounted] = useState(login);
  useEffect(() => startScroll(), []);
  useEffect(() => { document.documentElement.classList.toggle('is-ready', ready); }, [ready]);

  // Home <-> login crossfade. Keep the login mounted while it fades out.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('login-anim');
    root.classList.toggle('is-login', login);
    lockScroll(login);
    if (login) { setLoginMounted(true); return undefined; }
    document.title = 'Green Links Logistics LTD';
    const t = setTimeout(() => { setLoginMounted(false); root.classList.remove('login-anim'); }, 900);
    return () => clearTimeout(t);
  }, [login]);
  return (
    <>
      <Loader onReveal={() => setReady(true)} />
      {loginMounted && (
        <Suspense fallback={null}><Login shared active={login} /></Suspense>
      )}
      <Cursor />
      <div className="grain" aria-hidden="true" />
      <Nav />
      <main>
        <Hero />
        <Manifesto />
        <Divisions />
        <Network />
        <Games />
        <Process />
        <Contact />
      </main>
    </>
  );
}
