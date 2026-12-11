import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import LogoMark from './LogoMark.jsx';
import { scrollTo } from './scroll.js';

const SOCIALS = [
  {
    key: 'x', href: 'https://x.com/yott4games',
    icon: <path d="M18.9 2H22l-6.8 7.8L23.2 22h-6.3l-4.9-6.4L6.4 22H3.3l7.3-8.3L1 2h6.4l4.4 5.9L18.9 2zm-1.1 18.1h1.7L6.3 3.8H4.5l13.3 16.3z" />,
  },
  {
    key: 'facebook', href: 'https://www.facebook.com/yott4',
    icon: <path d="M24 12.07C24 5.4 18.63 0 12 0S0 5.4 0 12.07C0 18.1 4.39 23.1 10.13 24v-8.44H7.08v-3.49h3.05V9.41c0-3.02 1.8-4.7 4.54-4.7 1.31 0 2.68.24 2.68.24v2.97h-1.5c-1.5 0-1.96.93-1.96 1.89v2.26h3.33l-.53 3.49h-2.8V24C19.6 23.1 24 18.1 24 12.07z" />,
  },
];

function Socials() {
  const { t } = useTranslation();
  return (
    <div className="footer__social">
      {SOCIALS.map((s) => (
        <a key={s.key} href={s.href} target="_blank" rel="noopener noreferrer" aria-label={t(`footer.${s.key}`)} title={t(`footer.${s.key}`)}>
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">{s.icon}</svg>
        </a>
      ))}
    </div>
  );
}

const YEAR = new Date().getFullYear();

const COMPANY = [
  { key: 'divisions', hash: '#divisions' },
  { key: 'network', hash: '#network' },
  { key: 'games', hash: '#games' },
  { key: 'process', hash: '#process' },
];

export default function Footer() {
  const { t } = useTranslation();
  const home = location.pathname === '/';
  const ref = useRef(null);

  // The floating header is light glass made for white pages. While the ink footer sits behind it,
  // flag the page so the header turns opaque and its logo and links keep their contrast.
  useEffect(() => {
    const root = document.documentElement;
    let io;
    const watch = () => {
      io?.disconnect();
      const band = Math.max(0, window.innerHeight - 96); // watch the top 96px, where the header floats
      io = new IntersectionObserver(([e]) => root.classList.toggle('nav-over-dark', e.isIntersecting), { rootMargin: `0px 0px -${band}px 0px` });
      io.observe(ref.current);
    };
    watch();
    window.addEventListener('resize', watch);
    return () => { io?.disconnect(); window.removeEventListener('resize', watch); root.classList.remove('nav-over-dark'); };
  }, []);

  // On the home page section links glide; elsewhere they are plain links back to the home page.
  const section = (hash) => ({
    href: home ? hash : `/${hash}`,
    onClick: home ? (e) => { e.preventDefault(); scrollTo(hash); } : undefined,
  });
  const toTop = (e) => {
    e?.preventDefault();
    if (home) { scrollTo('#top'); return; }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
  };

  return (
    <footer ref={ref} className={home ? 'footer footer--home' : 'footer'}>
      {/* The closing call sits on the news pages only: on the home page the contact section right above already says it. */}
      {!home && (
        <div className="footer__lead">
          <div className="footer__pitch">
            <p className="footer__eyebrow">{t('footer.eyebrow')}</p>
            <h2 className="footer__title"><span>{t('footer.title1')}</span> {t('footer.title2')} <em>{t('footer.titleEm')}</em>.</h2>
          </div>
          <div className="footer__actions">
            <a className="btn" {...section('#contact')}>{t('nav.quote')} <span className="btn__arrow" aria-hidden="true">→</span></a>
            <a className="btn btn--ghost" href="/login">{t('footer.apply')}</a>
          </div>
        </div>
      )}

      <div className="footer__grid">
        <div className="footer__brand">
          <a className="logo" href="/" onClick={home ? toTop : undefined} aria-label={t('footer.home')}><LogoMark /></a>
          <p>{t('footer.about')}</p>
        </div>

        <nav className="footer__col" aria-labelledby="footer-company">
          <h3 id="footer-company">{t('footer.company')}</h3>
          <ul>
            {COMPANY.map((l) => <li key={l.key}><a {...section(l.hash)}>{t(`nav.${l.key}`)}</a></li>)}
            <li><a href="/news">{t('nav.news')}</a></li>
            <li className="is-gap"><a href="/login">{t('nav.signIn')}</a></li>
          </ul>
        </nav>

        <div className="footer__col footer__col--contact">
          <h3>{t('footer.contact')}</h3>
          <a className="footer__mail" href="mailto:b2b@yott4.com">b2b@yott4.com</a>
          <address>
            <span>{t('footer.office')}</span>
            Corso Bruno Buozzi 170<br />80147 Napoli, {t('footer.country')}
          </address>
        </div>
      </div>

      <div className="footer__bar">
        <p className="footer__legal">
          <span>© {YEAR} Yotta. {t('footer.rights')}</span>
          <span>P.IVA IT11210021215</span>
          <a href="/privacy.html">{t('footer.privacy')}</a>
        </p>
        <Socials />
        <a className="footer__top" href="#top" onClick={toTop}>
          {t('footer.top')}
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
        </a>
      </div>
    </footer>
  );
}
