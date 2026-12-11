import { useTranslation } from 'react-i18next';
import { LANGUAGES, setLanguage } from './index.js';

export default function LangSwitch({ className = '' }) {
  const { t, i18n } = useTranslation();
  const current = i18n.resolvedLanguage;
  return (
    <div className={`lang ${className}`} role="group" aria-label={t('lang.switch')}>
      {LANGUAGES.map((l) => (
        <button
          key={l.code} type="button" lang={l.code} title={l.name}
          className={current === l.code ? 'is-on' : ''} aria-pressed={current === l.code}
          onClick={() => setLanguage(l.code)}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
}
