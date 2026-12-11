import { useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import FilamentFlow from '../horizonx/FilamentFlow.jsx';
import LogoMark from '../LogoMark.jsx';
import LangSwitch from '../i18n/LangSwitch.jsx';
import { api } from './api.js';
import './portal.css';

// Unknown pages, and documents that aren't on the signed-in account (the server sends those here
// as /not-found?doc=invoice and so on). Kinds: agreement, invoice, proforma, kyc, file (an order's download).
const KINDS = ['agreement', 'invoice', 'proforma', 'kyc', 'file'];

export default function NotFound() {
  const { t, i18n } = useTranslation();
  const kind = new URLSearchParams(location.search).get('doc');
  // [word in the heading, how the sentence names it]
  const [doc, noun] = KINDS.includes(kind) ? t(`notFound.doc.${kind}`, { returnObjects: true }) : ['', ''];
  const [me, setMe] = useState(undefined); // undefined while checking, null when signed out
  const [ready, setReady] = useState(false);

  useEffect(() => { document.title = t('notFound.docTitle'); }, [t, i18n.resolvedLanguage]);

  useEffect(() => {
    const robots = Object.assign(document.createElement('meta'), { name: 'robots', content: 'noindex' });
    document.head.append(robots);
    api.me().then(setMe).catch(() => setMe(null));
    const timer = setTimeout(() => setReady(true), 60);
    return () => { clearTimeout(timer); robots.remove(); };
  }, []);

  const switchAccount = async () => { try { await api.logout(); } finally { location.assign('/login'); } };

  return (
    <div className={`pt-welcome pt-404 ${ready && me !== undefined ? 'is-in' : ''}`}>
      <div className="pt-welcome__bg" aria-hidden="true"><FilamentFlow /></div>
      <div className="pt-welcome__veil" aria-hidden="true" />
      <div className="grain" aria-hidden="true" />

      <header className="pt-login__top pt-welcome__top">
        <a className="logo" href="/" aria-label={t('notFound.home')}>
          <LogoMark />
          {doc && <span className="logo__text"><small>{t('notFound.portal')}</small></span>}
        </a>
        <div className="pt-welcome__me">
          {me && <span>{me.email}</span>}
          <LangSwitch />
        </div>
      </header>

      <main className="pt-404__main">
        <p className="eyebrow"><span className="dot" /> {doc ? t('notFound.eyebrowDoc') : t('notFound.eyebrow')}</p>
        <h1 className="pt-welcome__title">
          {doc ? <>{t('notFound.titleDoc')} <em>{doc}</em></> : <>{t('notFound.title')} <em>{t('notFound.titleEm')}</em></>}<b>.</b>
        </h1>
        <p className="pt-login__lede">
          {doc
            ? me
              ? <Trans i18nKey="notFound.ledeDocMe" values={{ email: me.email, noun }} components={{ b: <b /> }} />
              : t('notFound.ledeDoc', { noun })
            : t('notFound.lede')}
        </p>
        <div className="pt-404__actions">
          {doc && me && <button type="button" className="btn pt-btn" onClick={switchAccount}>{t('notFound.switch')} <span className="btn__arrow">→</span></button>}
          {doc && me === null && <a className="btn pt-btn" href="/login">{t('notFound.signIn')} <span className="btn__arrow">→</span></a>}
          {!doc && <a className="btn pt-btn" href="/">{t('notFound.toHome')} <span className="btn__arrow">→</span></a>}
          {me ? <a className="pt-404__alt" href={me.home}>{t('notFound.toPortal')}</a>
            : !doc && <a className="pt-404__alt" href="/login">{t('notFound.portalSignIn')}</a>}
        </div>
      </main>
    </div>
  );
}
