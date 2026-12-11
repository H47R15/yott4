# Green Links Logistics LTD website

Vite + React site.

## Develop

```bash
npm install
npm run dev
```

## How deploys work

1. Push to `main`.
2. GitHub Actions (`.github/workflows/build.yml`) runs `npm ci && npm run build` and force-pushes the contents of `dist/` to the `build` branch.
3. The server (`ssh greenlinks`) holds a read-only deploy key for this repo. A systemd timer (`greenlinks-pull.timer`) runs every minute and resets `/var/www/greenlinks` to `origin/build`.
4. nginx serves `/var/www/greenlinks`.

Pull requests are built but not published.

## UK map

`src/ukMap.js` is generated from Natural Earth data. To change hubs, edit `scripts/build-uk-map.mjs` and run `node scripts/build-uk-map.mjs`.
