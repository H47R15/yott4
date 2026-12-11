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

const toTop = (e) => { e.preventDefault(); scrollTo('#top'); };

export default function Footer() {
  const home = location.pathname === '/';
  return (
    <footer className="footer">
      <a className="logo" href="/" onClick={home ? toTop : undefined} aria-label="Yott4 home"><LogoMark /></a>
      <address className="footer__legal">
        <span>© {new Date().getFullYear()} Yott4. All rights reserved.</span>
        <span>Registered office: Corso Bruno Buozzi 170, 80147 Napoli, Italy</span>
      </address>
      <div className="footer__links"><a href="mailto:b2b@yott4.com">b2b@yott4.com</a><a href="/news">News</a><a href="/privacy.html">Privacy</a><a href="#top" onClick={toTop}>Back to top ↑</a></div>
      <Socials />
    </footer>
  );
}
