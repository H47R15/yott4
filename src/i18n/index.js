// i18next setup. English and Italian; the browser language decides on first visit,
// and a choice made with the EN / IT switch is remembered in localStorage.
// Add a key to both locales/en.json and locales/it.json, then use t('key') in a component.
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import en from './locales/en.json';
import it from './locales/it.json';

// The customer portal keeps its text in locales/portal/<area>.<lang>.json (e.g. shop.it.json); each file lands
// under portal.<area>, so a component uses t('portal.shop.addToCart').
const portalFiles = import.meta.glob('./locales/portal/*.json', { eager: true, import: 'default' });
const portal = { en: {}, it: {} };
for (const [path, data] of Object.entries(portalFiles)) {
  const [, area, lang] = path.match(/\/([\w-]+)\.(en|it)\.json$/) || [];
  if (area && portal[lang]) portal[lang][area] = data;
}

export const LANG_KEY = 'yott4.lang';

export const LANGUAGES = [
  { code: 'en', label: 'EN', name: 'English' },
  { code: 'it', label: 'IT', name: 'Italiano' },
];

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: { en: { translation: { ...en, portal: portal.en } }, it: { translation: { ...it, portal: portal.it } } },
    supportedLngs: LANGUAGES.map((l) => l.code),
    nonExplicitSupportedLngs: true, // it-IT, it-CH → it
    load: 'languageOnly',
    fallbackLng: 'en',
    detection: {
      order: ['localStorage', 'navigator', 'htmlTag'],
      lookupLocalStorage: LANG_KEY,
      caches: [], // only an explicit EN / IT click is remembered (see setLanguage)
    },
    interpolation: { escapeValue: false }, // React already escapes
    returnNull: false,
  });

const syncHtml = (lng) => { document.documentElement.lang = lng?.slice(0, 2) || 'en'; };
syncHtml(i18n.resolvedLanguage);
i18n.on('languageChanged', syncHtml);

export function setLanguage(code) {
  try { localStorage.setItem(LANG_KEY, code); } catch { /* private mode */ }
  return i18n.changeLanguage(code);
}

export default i18n;
