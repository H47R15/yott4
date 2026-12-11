import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import LogoMark from './LogoMark.jsx';
import FilamentFlow from './horizonx/FilamentFlow.jsx';
import LaunchRipples from './fx/LaunchRipples.jsx';
import { startScroll, scrollTo, jumpTo, lockScroll } from './scroll.js';
import { useTurnstile } from './portal/turnstile.js';
import { navigate } from './router.js';
import { useTranslation } from 'react-i18next';
import { BRAND_LOGOS } from './brandLogos.js';
const GearScene = lazy(() => import('./GearScene.jsx'));
import LangSwitch from './i18n/LangSwitch.jsx';
import Footer from './Footer.jsx';
import { PostCard } from './news/News.jsx';
import { POSTS } from './news/posts.js';

const loadLogin = () => import('./portal/Login.jsx');
// Warm-up on hover/focus: a failed preload is harmless, the click handles it.
const preloadLogin = () => { loadLogin().catch(() => {}); };
const Login = lazy(loadLogin);
import { MAP_W, MAP_H, IT_PATH, NEIGHBOUR_PATH, IT_DOTS, HUB_POS, SEA_LABELS, COUNTRY_LABELS, KM_100 } from './italyMap.js';

/* ───────────────────────── helpers ───────────────────────── */

function Logo() {
  const { t } = useTranslation();
  return (
    <a className="logo" href="#top" onClick={(e) => { e.preventDefault(); scrollTo('#top'); }} aria-label={t('nav.home')}>
      <LogoMark />
      
    </a>
  );
}

function Counter({ to, suffix = '', decimals = 0, duration = 2000 }) {
  const { i18n } = useTranslation();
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
  return <span ref={ref}>{v.toLocaleString(i18n.resolvedLanguage === 'it' ? 'it-IT' : 'en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}{suffix}</span>;
}

// Each half of the track holds the words REPEAT times, so one half is always wider than
// the widest screen and the -50% loop never runs out of words.
const REPEAT = 4;

function Marquee({ items, reverse, className = '' }) {
  const half = Array.from({ length: REPEAT }, () => items).flat();
  const row = [...half, ...half];
  return (
    <div className={`marquee ${reverse ? 'is-reverse' : ''} ${className}`} aria-hidden="true">
      <div className="marquee__track" style={{ animationDuration: `${18 * REPEAT}s` }}>
        {row.map((t, i) => (<span key={i}>{t}<i>✦</i></span>))}
      </div>
    </div>
  );
}

// Official logos (public/brands), shown in one colour so the band reads as a set.
// w is the logo's width/height ratio: every logo gets its real size before it loads,
// so the scrolling row never shrinks and leaves gaps.
const BRANDS = [
  { src: '/brands/playstation.svg', alt: 'PlayStation', h: 0.62, w: 5.517 },
  { src: '/brands/switch2.svg', alt: 'Nintendo Switch 2', h: 1.15, w: 1.119 },
  { src: '/brands/xbox.svg', alt: 'Xbox', h: 0.78, w: 3.425 },
  { src: '/brands/windows.svg', alt: 'PC', h: 0.7, w: 1, label: 'PC' },
  { src: '/brands/logitech.svg', alt: 'Logitech', h: 0.72, w: 3.287 },
  { src: '/brands/funko.svg', alt: 'Funko', h: 0.9, w: 2.808 },
];

function BrandMarquee() {
  const { t } = useTranslation();
  const row = [...BRANDS, ...BRANDS, ...BRANDS, ...BRANDS];
  return (
    <div className="marquee marquee--brands" role="img" aria-label={t('brands.aria')}>
      <div className="marquee__track" aria-hidden="true">
        {row.map((b, i) => (
          <span key={i} className="brand">
            <img src={b.src} alt="" width={Math.round(b.h * b.w * 100)} height={Math.round(b.h * 100)} style={{ height: `${b.h}em`, width: `${b.h * b.w}em` }} decoding="async" draggable="false" />
            {b.label && <b>{b.label}</b>}
            <i>✦</i>
          </span>
        ))}
      </div>
    </div>
  );
}

/* ───────────────────────── loader + cursor ───────────────────────── */

function Loader({ onReveal }) {
  const { t } = useTranslation();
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
        <div className="loader__meta"><span>{t('loader.routing')}</span><span>{String(n).padStart(3, '0')}</span></div>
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
    const over = (e) => ref.current?.classList.toggle('is-hover', !!e.target.closest('a,button'));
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
  // If the login code can't load (a deploy replaced it, or the dev server stopped), fall back to a normal page load.
  loadLogin().then(() => navigate('/login', { from: 'home' }), () => { window.location.assign('/login'); });
}

const NAV_LINKS = [['#divisions', 'nav.divisions'], ['#network', 'nav.network'], ['#games', 'nav.games'], ['#process', 'nav.process']];

function Nav() {
  const { t } = useTranslation();
  // Under 820px the links don't fit: a menu button opens them in a panel, the same one the portal uses on phones.
  const [menu, setMenu] = useState(false);
  const panel = useRef(null);
  const swipe = useRef(null);
  // Unfreeze scrolling first: the menu holds the page still while it's open, and a stopped Lenis won't scroll.
  const go = (id) => (e) => { e.preventDefault(); if (menu) { setMenu(false); lockScroll(false); } scrollTo(id); };
  useEffect(() => {
    if (!menu) return undefined;
    const esc = (e) => { if (e.key === 'Escape') setMenu(false); };
    const wide = matchMedia('(min-width: 821px)');
    const grow = () => { if (wide.matches) setMenu(false); };
    addEventListener('keydown', esc);
    wide.addEventListener('change', grow);
    lockScroll(true);
    return () => { removeEventListener('keydown', esc); wide.removeEventListener('change', grow); lockScroll(false); };
  }, [menu]);
  // Swipe the panel (or the shaded area beside it) to the left to close it. The panel follows the finger.
  const swipeHandlers = {
    onTouchStart: (e) => { if (menu) swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), drag: false }; },
    onTouchMove: (e) => {
      const st = swipe.current, el = panel.current;
      if (!st || !el) return;
      const dx = e.touches[0].clientX - st.x, dy = e.touches[0].clientY - st.y;
      if (!st.drag) {
        if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return;
        st.drag = true;
        el.style.transition = 'none';
      }
      el.style.transform = `translateX(${Math.min(0, dx)}px)`;
    },
    onTouchEnd: (e) => {
      const st = swipe.current, el = panel.current; swipe.current = null;
      if (!st) return;
      if (el) { el.style.transition = ''; el.style.transform = ''; }
      const dx = e.changedTouches[0].clientX - st.x, dy = e.changedTouches[0].clientY - st.y;
      const fast = dx / Math.max(1, Date.now() - st.t) < -0.4;
      if (st.drag && (dx < -60 || (fast && dx < -20)) && Math.abs(dx) > Math.abs(dy)) setMenu(false);
    },
  };
  swipeHandlers.onTouchCancel = swipeHandlers.onTouchEnd;
  return (
    <>
      <header className="nav">
        <button className="nav__burger" type="button" onClick={() => setMenu(true)} aria-label={t('nav.menuOpen')} aria-expanded={menu} aria-controls="site-menu"><i /><i /></button>
        <Logo />
        <nav>
          {NAV_LINKS.map(([id, key]) => <a key={id} href={id} onClick={go(id)}>{t(key)}</a>)}
          <a href="/news">{t('nav.news')}</a>
        </nav>
        <div className="nav__actions">
          <LangSwitch />
          <a className="nav__signin" href="/login" onMouseEnter={preloadLogin} onFocus={preloadLogin} onClick={openLogin}>{t('nav.signIn')}</a>
          <a className="btn btn--small" href="#contact" onClick={go('#contact')}><span className="nav__long">{t('nav.quote')}</span><span className="nav__short">{t('nav.quoteShort')}</span></a>
        </div>
      </header>
      {/* Outside the header: its backdrop blur would otherwise pin this fixed panel inside the bar. */}
      <div className={`site-menu ${menu ? 'is-open' : ''}`}>
        <button className="site-menu__scrim" type="button" tabIndex={menu ? 0 : -1} aria-label={t('nav.menuClose')} onClick={() => setMenu(false)} {...swipeHandlers} />
        <aside className="site-menu__panel" id="site-menu" ref={panel} aria-hidden={!menu} inert={!menu} data-lenis-prevent {...swipeHandlers}>
          <div className="site-menu__head" onClickCapture={() => setMenu(false)}>
            <Logo />
            <button className="site-menu__close" type="button" onClick={() => setMenu(false)} aria-label={t('nav.menuClose')}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </div>
          <nav className="site-menu__links">
            {NAV_LINKS.map(([id, key]) => <a key={id} href={id} onClick={go(id)}>{t(key)}</a>)}
            <a href="/news" onClick={() => setMenu(false)}>{t('nav.news')}</a>
          </nav>
          <div className="site-menu__actions">
            <div className="site-menu__lang"><LangSwitch /></div>
            <a className="btn" href="#contact" onClick={go('#contact')}>{t('nav.quote')} <span className="btn__arrow">→</span></a>
            <a className="site-menu__signin" href="/login" onMouseEnter={preloadLogin} onClick={(e) => { setMenu(false); lockScroll(false); openLogin(e); }}>{t('nav.signInPortal')}</a>
          </div>
        </aside>
      </div>
    </>
  );
}

function Hero() {
  const { t } = useTranslation();
  return (
    <section className="hero" id="top">
      <div className="hero__bg"><FilamentFlow /></div>
      <div className="hero__vignette" />
      <div className="hero__content">
        <p className="eyebrow hero__eyebrow"><span className="dot" /> {t('hero.eyebrow')}</p>
        <h1 className="hero__title">
          <span className="line"><span>{t('hero.line1')}</span></span>
          <span className="line"><span><em>{t('hero.line2Em')}</em>{t('hero.line2Rest')}</span></span>
          <span className="line"><span>{t('hero.line3')}<b>.</b></span></span>
        </h1>
        <div className="hero__foot">
          <p className="hero__lede">
            {t('hero.lede')}
          </p>
          <div className="hero__cta">
            <a className="btn" href="#contact" onClick={(e) => { e.preventDefault(); scrollTo('#contact'); }}>
              {t('hero.ctaPrimary')} <span className="btn__arrow">→</span>
            </a>
            <a className="btn btn--ghost" href="#divisions" onClick={(e) => { e.preventDefault(); scrollTo('#divisions'); }}>
              {t('hero.ctaSecondary')}
            </a>
          </div>
        </div>
      </div>
      <div className="hero__scroll"><span>{t('hero.scroll')}</span><i /></div>
    </section>
  );
}

// The text lives in the locale files (manifesto.text); words wrapped in *stars* are set in the blue italic serif.
function Manifesto() {
  const { t } = useTranslation();
  const words = t('manifesto.text').split(' ');
  return (
    <section className="manifesto" data-progress="view">
      <p className="eyebrow">{t('manifesto.eyebrow')}</p>
      <p className="manifesto__text" style={{ '--n': words.length }}>
        {words.map((w, i) => {
          const m = w.match(/^\*(.+)\*([^*]*)$/); // *word* with any punctuation after the closing star
          return <span key={i} style={{ '--i': i }} className={m ? 'hl' : ''}>{m ? m[1] + m[2] : w} </span>;
        })}
      </p>
    </section>
  );
}

// Video games, physical and digital: a boxed game whose disc slides out, and a download code that types in and installs.
function GamesArt() {
  const { t } = useTranslation();
  return (
    <div className="art art--games" aria-hidden="true">
      <div className="art__stage">
        <div className="disc"><span /></div>
        <div className="case">
          <span className="case__band">{t('art.band')}</span>
          <span className="case__title">{t('art.day')}<br />{t('art.one')}</span>
        </div>
        <div className="gm-code">
          <span className="art__label">{t('art.code')}</span>
          <span className="gm-code__key">{'Y4K7-9QX2-M3PD'.split('').map((c, i) => <b key={i} style={{ '--i': i }}>{c}</b>)}</span>
          <span className="gm-code__bar"><i /></span>
          <span className="gm-code__state"><em>{t('art.downloading')}</em><em>{t('art.ready')}</em></span>
        </div>
      </div>
    </div>
  );
}

// Consoles, accessories and toys: a console, a controller with live sticks and buttons, a headset and a toy robot.
// The console models are free to use under CC BY 4.0 as long as their authors are credited (shown under the 3D scene)
const GEAR_CREDITS = [
  ['Xbox Series X', 'Abdurhman Aljagthami', 'https://sketchfab.com/3d-models/xbox-series-x-29460c063c7b4046aea8be633f90210e'],
  ['Nintendo Switch 2 Realistic', 'NAIT Studio', 'https://sketchfab.com/3d-models/nintendo-switch-2-realistic-3d-model-03e83c4832fc4cdcacb7724937509908'],
  ['DualSense', 'miwaVV', 'https://sketchfab.com/3d-models/dualsense-14a6fa6d7078463380cc72fe0bc5acb0'],
  ['Funko Pop Vinyl', 'Condo', 'https://sketchfab.com/3d-models/condos-funko-pop-vinyl-f381707cc2514f3daf7fc9e9dbce0c43'],
];

function GearArt() {
  const { t } = useTranslation();
  // the 3D models (and three.js) load only when this panel gets near the screen; the drawn scene shows until they are ready
  const ref = useRef(null);
  const [near, setNear] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); io.disconnect(); } }, { rootMargin: '0px 800px 400px 800px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  return (
    <>
    <div ref={ref} className={`art art--gear${ready ? ' is-3d' : ''}`} aria-hidden="true">
      {near && <Suspense fallback={null}><GearScene onReady={() => setReady(true)} /></Suspense>}
      <div className="art__stage">
        <svg viewBox="0 0 440 420">
          <defs>
            <linearGradient id="gr-body" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#123158" /><stop offset="1" stopColor="#08162a" /></linearGradient>
            <linearGradient id="gr-slab" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#0e2442" /><stop offset="1" stopColor="#060f1d" /></linearGradient>
          </defs>
          <g className="gr-console">
            <rect x="96" y="58" width="248" height="74" rx="14" fill="url(#gr-slab)" stroke="rgba(1,141,255,0.35)" />
            {[0, 1, 2, 3, 4, 5].map((k) => <line key={k} x1={262 + k * 11} y1="74" x2={262 + k * 11} y2="104" className="gr-vent" />)}
            <text x="118" y="86" className="gr-brand">Y4</text>
            <rect x="118" y="116" width="204" height="3" rx="1.5" className="gr-strip" />
          </g>
          <g className="gr-headset">
            <path d="M16 198 v-14 a34 34 0 0 1 68 0 v14" className="gr-stroke" />
            <rect x="8" y="190" width="18" height="30" rx="7" className="gr-cup" />
            <rect x="74" y="190" width="18" height="30" rx="7" className="gr-cup" />
          </g>
          <g className="gr-robot">
            <line x1="384" y1="150" x2="384" y2="164" className="gr-stroke" />
            <circle cx="384" cy="146" r="5" className="gr-ball" />
            <rect x="362" y="164" width="44" height="34" rx="10" className="gr-toy" />
            <circle cx="375" cy="181" r="4" className="gr-eye" />
            <circle cx="393" cy="181" r="4" className="gr-eye" />
            <rect x="368" y="202" width="32" height="30" rx="8" className="gr-toy" />
            <rect x="378" y="212" width="12" height="10" rx="3" className="gr-heart" />
          </g>
          <g className="gr-pad">
            <path d="M150 200 h140 c34 0 52 18 60 52 l14 60 c6 28 -14 44 -34 30 l-36 -30 h-148 l-36 30 c-20 14 -40 -2 -34 -30 l14 -60 c8 -34 26 -52 60 -52 z"
              fill="url(#gr-body)" stroke="rgba(1,141,255,0.5)" strokeWidth="1.5" />
            <rect x="206" y="218" width="28" height="4" rx="2" className="gr-light" />
            <g className="gr-dpad">
              <rect x="143" y="232" width="14" height="40" rx="3" /><rect x="130" y="245" width="40" height="14" rx="3" />
            </g>
            {[[290, 232], [304, 246], [290, 260], [276, 246]].map(([x, y], k) => <circle key={k} cx={x} cy={y} r="7" className="gr-btn" style={{ '--i': k }} />)}
            <circle cx="186" cy="292" r="17" className="gr-well" /><circle cx="254" cy="292" r="17" className="gr-well" />
            <circle cx="186" cy="292" r="10" className="gr-stick" /><circle cx="254" cy="292" r="10" className="gr-stick gr-stick--r" />
          </g>
        </svg>
      </div>
    </div>
    {ready && (
      <p className="art__credit">
        {t('art.credits')}{' '}
        {GEAR_CREDITS.map(([name, by, url], i) => (
          <span key={url}>{i ? ', ' : ''}<a href={url} target="_blank" rel="noreferrer noopener" title={t('art.creditTitle', { name, by })}>{by}</a></span>
        ))}
      </p>
    )}
    </>
  );
}

// Gift cards: the store cards we stock, in a stack that keeps shuffling, with a light sweep across each.
const GIFT_CARDS = [
  { brand: 'apple', label: 'Apple Gift Card', value: '€25' },
  { brand: 'amazon', label: 'Amazon Gift Card', value: '€50' },
  { brand: 'xbox', label: 'Xbox Gift Card', value: '€25' },
  { brand: 'switch', label: 'Nintendo eShop Card', value: '€25' },
  { brand: 'playstation', label: 'PlayStation Store', value: '€50' },
];

function CardsArt() {
  return (
    <div className="art art--cards" aria-hidden="true">
      <div className="art__stage">
        {GIFT_CARDS.map((c, i) => (
          <div key={c.brand} className={`gc gc--${c.brand}`} style={{ '--i': i }}>
            <svg className="gc__logo" viewBox="0 0 24 24"><path d={BRAND_LOGOS[c.brand]} /></svg>
            <span className="gc__foot"><span>{c.label}</span><strong>{c.value}</strong></span>
          </div>
        ))}
      </div>
    </div>
  );
}

// Copy lives in the "divisions" block of the locale files; points is an array there.
const DIVISIONS = [
  { id: 'games', no: '02', art: <GamesArt /> },
  { id: 'gear', no: '03', art: <GearArt /> },
  { id: 'cards', no: '04', art: <CardsArt /> },
];

function Divisions() {
  const { t } = useTranslation();
  return (
    <section className="divisions" id="divisions" data-progress="pin" data-hscroll>
      <div className="divisions__sticky">
        <div className="divisions__progress"><span /></div>
        <div className="divisions__track" data-track>
          <div className="panel panel--intro">
            <p className="eyebrow">{t('sell.eyebrow')}</p>
            <h2 className="display">{t('sell.title1')}<br /><em>{t('sell.titleEm')}</em> {t('sell.title2')}</h2>
            <p className="muted">{t('sell.scroll')} →</p>
          </div>
          {DIVISIONS.map((d) => (
            <article className="panel panel--division" key={d.id}>
              <div className="panel__art">{d.art}</div>
              <div className="panel__body">
                <p className="eyebrow">( {d.no} )</p>
                <h3>{t(`divisions.${d.id}.name`)}</h3>
                <p className="muted">{t(`divisions.${d.id}.copy`)}</p>
                <ul>{t(`divisions.${d.id}.points`, { returnObjects: true }).map((p) => <li key={p}>{p}</li>)}</ul>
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
  Roma: [-10, 4, 'end'], Milano: [-10, -8, 'end'], Torino: [-10, 4, 'end'], Verona: [10, -6, 'start'],
  Genova: [-8, 16, 'end'], Bologna: [10, 4, 'start'], Firenze: [-10, 4, 'end'], Bari: [10, -6, 'start'],
  'Gioia Tauro': [10, 4, 'start'], Catania: [10, 12, 'start'], Palermo: [-8, -10, 'end'], Cagliari: [-10, 4, 'end'],
};
// routes out of the Napoli HQ come first: they carry the animated pulses
const ROUTES = [
  ['Napoli', 'Roma'], ['Napoli', 'Bari'], ['Napoli', 'Gioia Tauro'], ['Napoli', 'Bologna'],
  ['Napoli', 'Palermo', 'sea'], ['Roma', 'Firenze'], ['Roma', 'Cagliari', 'sea'], ['Bologna', 'Milano'],
  ['Firenze', 'Bologna'], ['Bologna', 'Verona'], ['Milano', 'Torino'], ['Milano', 'Genova'],
  ['Gioia Tauro', 'Catania'], ['Catania', 'Palermo'],
];

function curve(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const mx = (a.x + b.x) / 2 - dy * 0.14, my = (a.y + b.y) / 2 + dx * 0.14;
  return `M${a.x} ${a.y} Q${mx.toFixed(1)} ${my.toFixed(1)} ${b.x} ${b.y}`;
}

// Sea and country names on the map: the English label in italyMap.js -> its key under network.map.
const MAP_KEYS = {
  'TYRRHENIAN SEA': 'tyrrhenian', 'ADRIATIC SEA': 'adriatic', 'IONIAN SEA': 'ionian', 'LIGURIAN SEA': 'ligurian',
  'MEDITERRANEAN SEA': 'mediterranean', FRANCE: 'france', SWITZERLAND: 'switzerland', AUSTRIA: 'austria',
  SLOVENIA: 'slovenia', CROATIA: 'croatia', CORSICA: 'corsica',
};

function Network() {
  const { t } = useTranslation();
  const place = (label) => (MAP_KEYS[label] ? t(`network.map.${MAP_KEYS[label]}`) : label);
  const hq = HUBS.Napoli;
  return (
    <section className="network" id="network" data-progress="pin">
      <div className="network__sticky">
        <div className="network__side">
          <div className="network__head">
            <p className="eyebrow">( 05 ) {t('network.eyebrow')}</p>
            <h2 className="display">{t('network.title1')}<br /><em>{t('network.titleEm')}</em> {t('network.title2')}<br />{t('network.title3')}</h2>
            <p className="muted">{t('network.lede')}</p>
          </div>
          <div className="network__stats">
            <div><strong><Counter to={24} suffix="h" /></strong><span>{t('network.stats.dispatch')}</span></div>
            <div><strong><Counter to={48} suffix="h" /></strong><span>{t('network.stats.delivery')}</span></div>
            <div><strong><Counter to={99.7} decimals={1} suffix="%" /></strong><span>{t('network.stats.accuracy')}</span></div>
            <div><strong><Counter to={1} /></strong><span>{t('network.stats.minimum')}</span></div>
          </div>
        </div>
        <svg className="map" viewBox={`0 0 ${MAP_W} ${MAP_H}`} preserveAspectRatio="xMidYMid meet" aria-label={t('network.mapAria')}>
          <defs>
            <linearGradient id="land" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#018dff" stopOpacity="0.07" />
              <stop offset="100%" stopColor="#018dff" stopOpacity="0.03" />
            </linearGradient>
            <radialGradient id="hq-glow">
              <stop offset="0%" stopColor="#018dff" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#018dff" stopOpacity="0" />
            </radialGradient>
          </defs>

          <g className="map__sea">
            {SEA_LABELS.map((l) => <text key={l.t} x={l.x} y={l.y} textAnchor="middle">{place(l.t)}</text>)}
          </g>
          <path className="map__neighbours" d={NEIGHBOUR_PATH} />
          <g className="map__country">
            {COUNTRY_LABELS.map((l) => <text key={l.t} x={l.x} y={l.y} textAnchor="middle">{place(l.t)}</text>)}
          </g>
          <path className="map__land" d={IT_PATH} />
          <g className="map__dots">{IT_DOTS.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="1.1" />)}</g>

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
            <g transform="translate(-152 16)">
              <rect width="128" height="34" rx="9" />
              <text className="hq-kicker" x="12" y="14">{t('network.hq')}</text>
              <text className="hq-name" x="12" y="27">Napoli · 80147</text>
            </g>
            <path className="hq-leader" d="M-5 5 L-24 18" />
          </g>

          <g className="map__furniture">
            <g transform={`translate(24 ${MAP_H - 34})`}>
              <rect x="0" y="0" width={KM_100 / 2} height="4" className="sb-a" />
              <rect x={KM_100 / 2} y="0" width={KM_100 / 2} height="4" className="sb-b" />
              <text x="0" y="18">0</text><text x={KM_100} y="18" textAnchor="end">100 km</text>
            </g>
            <g transform={`translate(${MAP_W - 34} 44)`}>
              <path d="M0 -14 L6 6 L0 2 L-6 6 Z" />
              <text y="22" textAnchor="middle">N</text>
            </g>
          </g>
        </svg>
      </div>
    </section>
  );
}

// How a release moves through the warehouse. Copy lives in the "games" block of the locale files.
const STAGES = ['pre', 'street', 'stock'];
const PLATFORMS = ['PlayStation 5', 'Xbox Series X|S', 'Nintendo Switch 2', 'PC'];

function Games() {
  const { t } = useTranslation();
  return (
    <section className="games" id="games">
      <div className="games__bg"><LaunchRipples /></div>
      <div className="games__inner">
        <header className="games__head" data-reveal>
          <p className="eyebrow">( 06 ) {t('games.eyebrow')}</p>
          <h2 className="display">{t('games.title1')} <em>{t('games.titleEm')}</em> {t('games.title2')}</h2>
          <p className="muted">{t('games.lede')}</p>
        </header>

        <div className="games__gate" data-reveal aria-hidden="true">
          <span className="games__gate-side">
            <span className="games__gate-label">{t('games.held')}</span>
            <span className="games__gate-line games__gate-line--held" />
          </span>
          <span className="games__gate-mark">
            <i data-ripple-origin />
            <b>{t('games.streetDate')}</b>
          </span>
          <span className="games__gate-side">
            <span className="games__gate-line games__gate-line--out" />
            <span className="games__gate-label games__gate-label--out">{t('games.out')}</span>
          </span>
        </div>

        <div className="games__board" data-reveal>
          <div className="games__board-head">
            <span>{t('games.boardTitle')}</span>
            <span>{t('games.boardNote')}</span>
          </div>
          <ol className="games__rows">
            {STAGES.map((k, i) => (
              <li className="release" key={k}>
                <span className="release__no" aria-hidden="true">0{i + 1}</span>
                <span className="release__title">{t(`games.stages.${k}.title`)}</span>
                <span className="release__copy">{t(`games.stages.${k}.copy`)}</span>
                <span className={`release__badge release__badge--${k}`}>{t(`games.stages.${k}.status`)}</span>
              </li>
            ))}
          </ol>
          <div className="games__board-foot">
            <div>
              <span className="games__label" id="games-platforms">{t('games.platforms')}</span>
              <ul className="platforms" aria-labelledby="games-platforms">
                {PLATFORMS.map((p) => <li key={p}>{p}</li>)}
              </ul>
            </div>
            <a className="btn btn--ghost btn--small" href="#contact" onClick={(e) => { e.preventDefault(); scrollTo('#contact'); }}>
              {t('games.cta')} <span className="btn__arrow" aria-hidden="true">→</span>
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}

// Copy lives in the "process" block of the locale files.
const STEPS = ['apply', 'order', 'pack', 'deliver'];

function Process() {
  const { t } = useTranslation();
  return (
    <section className="process" id="process" data-progress="view">
      <div className="process__head" data-reveal>
        <p className="eyebrow">( 07 ) {t('process.eyebrow')}</p>
        <h2 className="display">{t('process.title1')}<br />{t('process.title2')} <em>{t('process.titleEm')}</em></h2>
      </div>
      <ol className="steps">
        <span className="steps__line"><span /></span>
        {STEPS.map((k, i) => (
          <li key={k} data-reveal style={{ '--delay': `${i * 0.1}s` }}>
            <span className="steps__no">0{i + 1}</span>
            <h3>{t(`process.steps.${k}.title`)}</h3>
            <p className="muted">{t(`process.steps.${k}.copy`)}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function NewsTeaser() {
  const { t } = useTranslation();
  return (
    <section className="news-teaser" id="news">
      <div className="news-teaser__head" data-reveal>
        <div>
          <p className="eyebrow">( 08 ) {t('nav.news')}</p>
          <h2 className="display">{t('news.teaserTitle')}<br /><em>{t('news.teaserEm')}</em></h2>
        </div>
        <a className="btn btn--ghost" href="/news">{t('news.all')} <span className="btn__arrow">→</span></a>
      </div>
      <div className="post-grid" data-reveal>
        {POSTS.slice(0, 3).map((p) => <PostCard key={p.slug} post={p} />)}
      </div>
    </section>
  );
}

function Contact() {
  const { t } = useTranslation();
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [siteKey, setSiteKey] = useState(null);
  const human = useTurnstile(siteKey, 'contact');
  useEffect(() => {
    fetch('/api/config').then((r) => r.json()).then((c) => setSiteKey(c.turnstileSiteKey || null)).catch(() => {});
  }, []);

  async function submit(e) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true); setError('');
    try {
      const res = await fetch('/api/contact', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
        body: JSON.stringify({ ...data, turnstile: await human.getToken() }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || t('contact.errorGeneric'));
      setSent(true);
    } catch (err) {
      setError(err.message || t('contact.errorGeneric'));
    }
    setBusy(false);
  }

  return (
    <section className="contact" id="contact">
      <Marquee items={[t('marquee.stock'), t('marquee.ship'), t('marquee.sell')]} />
      <div className="contact__inner">
        <div data-reveal>
          <h2 className="display contact__title">{t('contact.title1')}<br /><em>{t('contact.titleEm')}</em></h2>
          <p className="muted">{t('contact.lede')}</p>
          <div className="contact__direct">
            <a href="mailto:info@yott4.com">
              <i aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4.5 13.5v-1.5a7.5 7.5 0 0 1 15 0v1.5M4.5 13.5h2v5h-2a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1Zm15 0h-2v5h2a1 1 0 0 0 1-1v-3a1 1 0 0 0-1-1Zm0 5c0 1.5-1.5 2.5-4 2.5h-2" /></svg></i>
              <span>{t('contact.support')}</span>info@yott4.com
            </a>
            <a href="mailto:b2b@yott4.com">
              <i aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M4.5 7h15A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-9A1.5 1.5 0 0 1 4.5 7ZM3 12.5h18" /></svg></i>
              <span>{t('contact.b2b')}</span>b2b@yott4.com
            </a>
          </div>
        </div>
        <form className="form" data-reveal onSubmit={submit}>
          {sent ? (
            <div className="form__done" role="status"><strong>{t('contact.doneTitle')}</strong><span>{t('contact.doneSub')}</span></div>
          ) : (
            <>
              <div className="form__row">
                <label><span>{t('contact.name')}</span><input required name="name" autoComplete="name" minLength={2} maxLength={80} /></label>
                <label><span>{t('contact.company')} <i>{t('contact.optional')}</i></span><input name="company" autoComplete="organization" maxLength={120} /></label>
              </div>
              <label><span>{t('contact.email')}</span><input required type="email" name="email" autoComplete="email" maxLength={254} /></label>
              <label><span>{t('contact.need')}</span>
                <select name="need" defaultValue="Video games">
                  {/* The value stays in English: it is what the team reads in the request email. */}
                  <option value="Video games">{t('contact.needGames')}</option>
                  <option value="Consoles, accessories & toys">{t('contact.needGear')}</option>
                  <option value="Gift cards">{t('contact.needCards')}</option>
                  <option value="All of it">{t('contact.needAll')}</option>
                </select>
              </label>
              <label><span>{t('contact.more')}</span><textarea name="body" rows="3" maxLength={4000} /></label>
              <label className="form__hp" aria-hidden="true"><span>{t('contact.website')}</span><input name="website" tabIndex={-1} autoComplete="off" /></label>
              <div className="form__ts" ref={human.box} />
              {error && <p className="form__error" role="alert">{error} {t('contact.errorAlso', { email: 'b2b@yott4.com' })}</p>}
              <button className="btn" type="submit" disabled={busy}>{busy ? t('contact.sending') : t('contact.send')} <span className="btn__arrow">→</span></button>
            </>
          )}
        </form>
      </div>
    </section>
  );
}

/* ───────────────────────── app ───────────────────────── */

export default function App({ login = false }) {
  const [ready, setReady] = useState(login);
  const [loginMounted, setLoginMounted] = useState(login);
  useEffect(() => startScroll(), []);
  useEffect(() => { document.documentElement.classList.toggle('is-ready', ready); }, [ready]);

  // Arriving with a hash (footer links on the news pages point at /#games, /#contact ...):
  // land on that section once the loader has revealed the page.
  useEffect(() => {
    if (!ready || login || location.hash.length < 2) return undefined;
    const id = requestAnimationFrame(() => jumpTo(location.hash));
    return () => cancelAnimationFrame(id);
  }, [ready, login]);

  // Home <-> login crossfade. Keep the login mounted while it fades out.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('login-anim');
    root.classList.toggle('is-login', login);
    lockScroll(login);
    if (login) { setLoginMounted(true); return undefined; }
    document.title = 'Yotta';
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
        <BrandMarquee />
        <Manifesto />
        <Divisions />
        <Network />
        <Games />
        <Process />
        <NewsTeaser />
        <Contact />
      </main>
      <Footer />
    </>
  );
}
