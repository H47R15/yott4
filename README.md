# Yotta website

Vite + React site.

## Develop

```bash
npm install
npm run dev
```

## How deploys work

1. Push to `main`.
2. GitHub Actions (`.github/workflows/build.yml`) runs `npm ci && npm run build` and force-pushes the contents of `dist/` to the `build` branch.
3. The server (`ssh yott4`) holds a read-only deploy key for this repo. A systemd timer (`yott4-pull.timer`) runs every minute and resets `/var/www/yott4` to `origin/build`.
4. nginx serves `/var/www/yott4`.

Pull requests are built but not published.

## UK map

`src/ukMap.js` is generated from Natural Earth data. To change hubs, edit `scripts/build-uk-map.mjs` and run `node scripts/build-uk-map.mjs`.

## Languages (English / Italian)

Translations use [react-i18next](https://react.i18next.com/). Copy lives in `src/i18n/locales/en.json` and `src/i18n/locales/it.json`.

- The language comes from the browser on first visit (`it-*` → Italian, anything else → English). Clicking EN / IT saves the choice in `localStorage` (`yott4.lang`).
- Translated so far: nav, hero, loading screen and the whole login. The rest of the homepage is still hard-coded English, ready to move to keys as the new copy is written.
- To translate a string: add the same key to both JSON files, then in the component use `const { t } = useTranslation();` and `{t('section.key')}`. For text with markup, use `<Trans i18nKey="…" components={{ b: <b /> }} />`.
