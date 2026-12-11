// Staff wholesale table. WSP (our buying price) is staff only; customers see SRP.
import { useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import i18n from '../i18n/index.js';
import { api } from './api.js';
import { Empty, Icon, ListToolbar, Stat, fmtDate, money } from './ui.jsx';

const CSV_COLS = ['sku', 'name', 'platform', 'region', 'wsp', 'srp', 'quantity', 'delivery', 'visible'];
const BLANK = { sku: '', name: '', platform: '', region: '', wsp: '', srp: '', stock: '0', lead_time: '', active: true };
const REGIONS = ['EU', 'PEGI', 'IT', 'UK', 'US', 'Asia', 'Region free'];

// Money in euro cents. Accepts '19,99', '19.99', '1.234,50', '1,234.50', '€ 12,5'.
// A lone separator followed by exactly three digits ('1.234', '1,234') is ambiguous: NaN.
const toPence = (v) => {
  const t = String(v ?? '').replace(/[£€$\s\u00a0]/g, '').replace(/^EUR/i, '').replace(/EUR$/i, '');
  if (t === '') return null;
  if (!/^\d[\d.,]*$/.test(t) || /[.,]$/.test(t)) return NaN;
  const dots = (t.match(/\./g) || []).length;
  const commas = (t.match(/,/g) || []).length;
  let int = t; let dec = '';
  const grouped = (s, sep) => new RegExp(`^\\d{1,3}(\\${sep}\\d{3})+$`).test(s);
  if (dots && commas) {
    const decSep = t.lastIndexOf(',') > t.lastIndexOf('.') ? ',' : '.';
    const thouSep = decSep === ',' ? '.' : ',';
    const at = t.lastIndexOf(decSep);
    int = t.slice(0, at); dec = t.slice(at + 1);
    if (int.includes(decSep) || !grouped(int, thouSep)) return NaN;
    int = int.split(thouSep).join('');
  } else if (dots + commas === 1) {
    const sep = dots ? '.' : ',';
    [int, dec] = t.split(sep);
    if (dec.length === 3) return NaN;
  } else if (dots + commas > 1) {
    const sep = dots ? '.' : ',';
    if (!grouped(t, sep)) return NaN;
    int = t.split(sep).join('');
  }
  if (dec.length > 2) return NaN;
  const n = Number(`${int}.${dec || '0'}`);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN;
};
const toEuros = (p) => (p == null ? '' : (p / 100).toFixed(2));
const yes = (v) => !/^(0|no|n|false|hidden|off)$/i.test(String(v ?? '').trim());
const margin = (p) => (p.cost_pence == null ? null : p.price_pence - p.cost_pence);
const pct = (p) => (p.cost_pence && p.price_pence ? Math.round(((p.price_pence - p.cost_pence) / p.price_pence) * 100) : null);

function fromForm(f) {
  return {
    sku: f.sku.trim(), name: f.name.trim(), platform: f.platform.trim(), region: f.region.trim(),
    cost_pence: toPence(f.wsp), price_pence: toPence(f.srp), stock: Number(String(f.stock || 0).replace(/,/g, '')),
    lead_time: f.lead_time.trim(), active: f.active,
  };
}

function checkProduct(p) {
  if (p.sku && !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,39}$/.test(p.sku)) return i18n.t('portal.shop.ws.errors.sku');
  if (p.name.length < 2) return i18n.t('portal.shop.ws.errors.name');
  if (p.price_pence == null || Number.isNaN(p.price_pence)) return i18n.t('portal.shop.ws.errors.srp');
  if (Number.isNaN(p.cost_pence)) return i18n.t('portal.shop.ws.errors.wsp');
  if (!Number.isInteger(p.stock) || p.stock < 0) return i18n.t('portal.shop.ws.errors.qty');
  return '';
}

// Small RFC 4180 parser: quotes, escaped quotes, delimiters and new lines inside quotes.
// The delimiter is picked once from the header line: tab, ';' (Italian Excel) or ','.
function csvDelimiter(text) {
  const head = text.slice(0, text.search(/\r|\n|$/));
  const count = (ch) => head.split(ch).length - 1;
  if (count('\t')) return '\t';
  return count(';') > count(',') ? ';' : ',';
}

function parseCsv(text) {
  const d = csvDelimiter(text);
  const rows = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === d) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

// Export for Italian Excel: ';' between columns, a comma for decimals (19,99) and a UTF-8 BOM, so it opens
// in columns with prices as numbers. The import reads it back as it is, or after Excel saves it again.
// Text that starts with = + - @ could run as a formula in Excel: prefix it with '. Prices are built by csvEuros
// and passed with raw=true, so a negative or comma-decimal number still opens as a number.
const csvCell = (v, raw = false) => {
  let t = String(v ?? '');
  if (!raw && typeof v === 'string' && /^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[";\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
const csvEuros = (p) => toEuros(p).replace('.', ',');

function downloadCsv(items) {
  const lines = [CSV_COLS.join(';')].concat(items.map((p) =>
    [csvCell(p.sku), csvCell(p.name), csvCell(p.platform), csvCell(p.region), csvCell(csvEuros(p.cost_pence), true),
      csvCell(csvEuros(p.price_pence), true), csvCell(p.stock, true), csvCell(p.lead_time), p.active ? 'yes' : 'no'].join(';')));
  const url = URL.createObjectURL(new Blob([`﻿${lines.join('\r\n')}\r\n`], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `yott4-wholesale-${new Date().toISOString().slice(0, 10)}.csv` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ProductForm({ initial, platforms, regions, onSave, onDelete, onCancel }) {
  const { t } = useTranslation();
  const [f, setF] = useState(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const live = fromForm(f);
  const m = !Number.isNaN(live.cost_pence) && live.cost_pence != null && live.price_pence != null && !Number.isNaN(live.price_pence)
    ? live.price_pence - live.cost_pence : null;

  async function submit(e) {
    e.preventDefault();
    const problem = checkProduct(live);
    if (problem) { setError(problem); return; }
    setBusy(true); setError('');
    try { await onSave(live); } catch (err) { setError(err.message); setBusy(false); }
  }

  async function remove() {
    if (!sure) { setSure(true); return; }
    setBusy(true);
    try { await onDelete(); } catch (err) { setError(err.message); setBusy(false); }
  }

  return (
    <form className="pt-pform" onSubmit={submit} noValidate>
      <div className="pt-pform__grid">
        <label className="pt-field pt-pform__name"><span>{t('portal.shop.ws.form.name')} <i>*</i></span>
          <input value={f.name} onChange={set('name')} maxLength={160} placeholder={t('portal.shop.ws.form.namePlaceholder')} autoFocus={!initial.id} /></label>
        <label className="pt-field"><span>{t('portal.shop.ws.form.platform')} <small>{t('portal.shop.ws.form.optional')}</small></span>
          <input value={f.platform} onChange={set('platform')} maxLength={40} list="pt-plats" placeholder={t('portal.shop.ws.form.platformPlaceholder')} /></label>
        <label className="pt-field"><span>{t('portal.shop.ws.form.region')}</span>
          <input value={f.region} onChange={set('region')} maxLength={40} list="pt-regions" placeholder={t('portal.shop.ws.form.regionPlaceholder')} /></label>
        <label className="pt-field pt-field--staff"><span>WSP € <small>{t('portal.shop.ws.form.wspHint')}</small></span>
          <input value={f.wsp} onChange={set('wsp')} inputMode="decimal" placeholder="0.00" /></label>
        <label className="pt-field"><span>SRP € <i>*</i> <small>{t('portal.shop.ws.form.srpHint')}</small></span>
          <input value={f.srp} onChange={set('srp')} inputMode="decimal" placeholder="0.00" /></label>
        <label className="pt-field"><span>{t('portal.shop.ws.form.quantity')} <small>{initial?.on_hold > 0 ? t('portal.shop.ws.form.qtyHintHold', { n: initial.on_hold }) : t('portal.shop.ws.form.qtyHint')}</small></span>
          <input value={f.stock} onChange={set('stock')} inputMode="numeric" placeholder="0" /></label>
        <label className="pt-field"><span>{t('portal.shop.ws.form.delivery')}</span>
          <input value={f.lead_time} onChange={set('lead_time')} maxLength={60} list="pt-leads" placeholder={t('portal.shop.ws.form.deliveryPlaceholder')} /></label>
        <label className="pt-field"><span>SKU <small>{t('portal.shop.ws.form.skuHint')}</small></span>
          <input value={f.sku} onChange={set('sku')} maxLength={40} placeholder={t('portal.shop.ws.form.skuPlaceholder')} /></label>
        <div className="pt-margin">
          <span>{t('portal.shop.ws.form.margin')}</span>
          <strong className={m != null && m < 0 ? 'is-neg' : ''}>{m == null ? t('portal.shop.ws.form.marginMissing') : `${money(m)}${live.price_pence ? ` · ${Math.round((m / live.price_pence) * 100)}%` : ''}`}</strong>
        </div>
        <label className="pt-toggle">
          <input type="checkbox" checked={f.active} onChange={set('active')} />
          <span><strong>{t('portal.shop.ws.form.visible')}</strong><small>{t('portal.shop.ws.form.visibleHint')}</small></span>
        </label>
      </div>
      <datalist id="pt-plats">{platforms.map((c) => <option key={c} value={c} />)}</datalist>
      <datalist id="pt-regions">{regions.map((c) => <option key={c} value={c} />)}</datalist>
      <datalist id="pt-leads">{['nextDay', 'd23', 'd35', 'w12', 'preorder'].map((k) => t(`portal.shop.ws.form.leads.${k}`)).map((c) => <option key={c} value={c} />)}</datalist>
      {error && <p className="pt-error">{error}</p>}
      <div className="pt-actions">
        <button className="btn btn--small" disabled={busy}><Icon name="check" /> {initial.id ? t('portal.shop.ws.form.save') : t('portal.shop.ws.form.add')}</button>
        <button type="button" className="btn btn--small btn--ghost" disabled={busy} onClick={onCancel}>{t('portal.shop.common.cancel')}</button>
        {initial.id && (
          <button type="button" className={`btn btn--small btn--ghost pt-danger ${sure ? 'is-armed' : ''}`} disabled={busy} onClick={remove}
            onBlur={() => setSure(false)}>
            <Icon name="x" /> {sure ? t('portal.shop.ws.form.deleteSure') : t('portal.shop.ws.form.delete')}
          </button>
        )}
      </div>
    </form>
  );
}

function ImportPanel({ existing, onDone, onCancel }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState(null);
  const [problems, setProblems] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const skus = new Set(existing.map((p) => p.sku));

  async function pick(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(''); setRows(null); setProblems([]);
    if (file.size > 2_000_000) { setError(t('portal.shop.ws.import.tooBig')); return; }
    const table = parseCsv((await file.text()).replace(/^﻿/, ''));
    const head = (table.shift() || []).map((h) => h.trim().toLowerCase().replace(/[^a-z]/g, ''));
    const col = (...names) => names.map((n) => head.indexOf(n)).find((i) => i >= 0) ?? -1;
    const at = {
      sku: col('sku', 'code'), name: col('name', 'productname', 'product', 'title'), platform: col('platform'), region: col('region'),
      wsp: col('wsp', 'cost', 'buyingprice'), srp: col('srp', 'price', 'sellingprice'), stock: col('quantity', 'qty', 'stock'),
      lead: col('delivery', 'deliverytime', 'leadtime'), visible: col('visible', 'active', 'live'),
    };
    if (at.name < 0 || at.srp < 0) { setError(t('portal.shop.ws.import.needCols')); return; }
    const out = []; const bad = []; const seen = new Set();
    table.forEach((r, i) => {
      const v = (k) => (at[k] >= 0 ? (r[at[k]] ?? '').trim() : '');
      const p = {
        sku: v('sku').toUpperCase(), name: v('name').replace(/\s+/g, ' '), platform: v('platform'), region: v('region'),
        cost_pence: toPence(v('wsp')), price_pence: toPence(v('srp')),
        stock: v('stock') === '' ? 0 : Number(v('stock').replace(/,/g, '')), lead_time: v('lead'),
        active: at.visible < 0 ? true : yes(v('visible')),
      };
      const problem = checkProduct(p) || (p.sku && seen.has(p.sku) ? t('portal.shop.ws.import.dupSku') : '');
      if (p.sku) seen.add(p.sku);
      if (problem) bad.push(p.name ? t('portal.shop.ws.import.rowNamed', { row: i + 2, name: p.name.slice(0, 40), problem }) : t('portal.shop.ws.import.row', { row: i + 2, problem })); else out.push(p);
    });
    if (!out.length && !bad.length) { setError(t('portal.shop.ws.import.noProducts')); return; }
    setRows(out); setProblems(bad);
  }

  async function run() {
    setBusy(true); setError('');
    try { const r = await api.importProducts(rows); onDone(t('portal.shop.ws.import.result', { added: r.added, updated: r.updated })); }
    catch (err) { setError(err.message); setBusy(false); }
  }

  const updates = rows ? rows.filter((p) => p.sku && skus.has(p.sku)).length : 0;
  return (
    <div className="pt-pform">
      <p className="pt-note">
        <Trans i18nKey="portal.shop.ws.import.help" components={[<code key="c0" />, <code key="c1" />]} />
      </p>
      <label className="pt-file">
        <input type="file" accept=".csv,text/csv" onChange={pick} />
        <Icon name="upload" /> <span>{t('portal.shop.ws.import.choose')}</span>
      </label>
      {error && <p className="pt-error">{error}</p>}
      {rows && (
        <p className="pt-note pt-note--ok">
          {rows.length ? <Trans i18nKey="portal.shop.ws.import.ready" values={{ fresh: rows.length - updates, updates }} components={{ b: <strong /> }} /> : t('portal.shop.ws.import.nothing')}
          {problems.length > 0 && ` ${t('portal.shop.ws.import.skipped', { count: problems.length })}`}
        </p>
      )}
      {problems.length > 0 && (
        <ul className="pt-problems">{problems.slice(0, 8).map((m) => <li key={m}>{m}</li>)}{problems.length > 8 && <li>{t('portal.shop.ws.import.more', { count: problems.length - 8 })}</li>}</ul>
      )}
      <div className="pt-actions">
        {rows?.length > 0 && <button className="btn btn--small" disabled={busy} onClick={run}><Icon name="upload" /> {t('portal.shop.ws.import.run', { count: rows.length })}</button>}
        <button type="button" className="btn btn--small btn--ghost" disabled={busy} onClick={onCancel}>{t('portal.shop.common.cancel')}</button>
      </div>
    </div>
  );
}

const VIEWS = [['all', 'All'], ['live', 'Visible'], ['hidden', 'Hidden'], ['out', 'Out of stock']];

export default function Wholesale() {
  const { t } = useTranslation();
  const [items, setItems] = useState(null);
  const [q, setQ] = useState('');
  const [view, setView] = useState('all');
  const [edit, setEdit] = useState(null); // null, 'new', 'import' or a product id
  const [flash, setFlash] = useState('');
  const [error, setError] = useState('');

  const load = () => api.products().then(setItems).catch((e) => { setItems([]); setError(e.message); });
  useEffect(() => { load(); }, []);
  useEffect(() => { if (!flash) return undefined; const timer = setTimeout(() => setFlash(''), 4000); return () => clearTimeout(timer); }, [flash]);

  const all = items || [];
  const uniq = (k, extra = []) => [...new Set([...all.map((p) => p[k]), ...extra].filter(Boolean))].sort();
  const platforms = uniq('platform');
  const regions = uniq('region', REGIONS);
  const live = all.filter((p) => p.active).length;
  // stock is free to sell; on_hold is promised to open orders but still in the warehouse.
  const stockValue = all.reduce((sum, p) => sum + (p.cost_pence || 0) * (p.stock + (p.on_hold || 0)), 0);
  const onHold = all.reduce((s, p) => s + (p.on_hold || 0), 0);
  const sold = all.reduce((s, p) => s + (p.sold || 0), 0);
  const shown = all
    .filter((p) => (view === 'live' ? p.active : view === 'hidden' ? !p.active : view === 'out' ? p.stock <= 0 : true))
    .filter((p) => `${p.name} ${p.sku} ${p.platform} ${p.region}`.toLowerCase().includes(q.trim().toLowerCase()));

  const done = (msg) => { setEdit(null); setFlash(msg); load(); };
  const save = async (p) => {
    if (edit === 'new') { await api.createProduct(p); done(t('portal.shop.ws.flash.added', { name: p.name })); }
    else { await api.updateProduct(edit, p); done(t('portal.shop.ws.flash.saved', { name: p.name })); }
  };
  const toggle = async (p) => {
    setError('');
    try { await api.updateProduct(p.id, { ...p, active: !p.active }); setFlash(t(p.active ? 'portal.shop.ws.flash.nowHidden' : 'portal.shop.ws.flash.nowVisible', { name: p.name })); load(); }
    catch (e) { setError(e.message); }
  };
  const editing = typeof edit === 'number' ? all.find((p) => p.id === edit) : null;

  return (
    <>
      <div className="pt-stats">
        <Stat label={t('portal.shop.ws.stats.products')} value={items ? all.length : null} note={items ? t('portal.shop.ws.stats.productsNote', { live, hidden: all.length - live }) : ''} />
        <Stat label={t('portal.shop.ws.stats.units')} value={items ? all.reduce((s, p) => s + p.stock + (p.on_hold || 0), 0).toLocaleString('it-IT', { useGrouping: 'always' }) : null}
          note={items ? t('portal.shop.ws.stats.unitsNote', { hold: onHold.toLocaleString('it-IT', { useGrouping: 'always' }), sold: sold.toLocaleString('it-IT', { useGrouping: 'always' }) }) : ''} />
        <Stat label={t('portal.shop.ws.stats.value')} value={items ? money(stockValue) : null} note={t('portal.shop.ws.stats.valueNote')} />
      </div>

      {(edit === 'new' || editing) && (
        <section className="pt-panel pt-panel--edit">
          <header><h3>{editing ? t('portal.shop.ws.editTitle', { name: editing.name }) : t('portal.shop.ws.addTitle')}</h3>{editing && <span className="pt-chip">{editing.sku} · {t('portal.shop.ws.updated', { date: fmtDate(editing.updated_at) })}</span>}</header>
          <ProductForm
            key={edit}
            initial={editing
              ? { ...editing, wsp: toEuros(editing.cost_pence).replace('.', ','), srp: toEuros(editing.price_pence).replace('.', ','), stock: String(editing.stock) }
              : BLANK}
            platforms={platforms} regions={regions}
            onSave={save}
            onDelete={async () => { await api.deleteProduct(editing.id); done(t('portal.shop.ws.flash.deleted', { name: editing.name })); }}
            onCancel={() => setEdit(null)}
          />
        </section>
      )}
      {edit === 'import' && (
        <section className="pt-panel pt-panel--edit">
          <header><h3>{t('portal.shop.ws.import.title')}</h3></header>
          <ImportPanel existing={all} onDone={(m) => done(t('portal.shop.ws.import.finished', { result: m }))} onCancel={() => setEdit(null)} />
        </section>
      )}

      <section className="pt-panel">
        <ListToolbar q={q} onQ={setQ} placeholder={t('portal.shop.ws.searchPlaceholder')} filters={VIEWS.map(([k]) => [k, t(`portal.shop.ws.views.${k}`)])} filter={view} onFilter={setView}>
            <button className="btn btn--small" onClick={() => setEdit('new')} aria-label={t('portal.shop.ws.addProduct')} title={t('portal.shop.ws.addProduct')}><Icon name="plus" /><span className="pt-btnlabel">{t('portal.shop.ws.addProduct')}</span></button>
            <button className="btn btn--small btn--ghost" onClick={() => setEdit('import')} aria-label={t('portal.shop.ws.importCsv')} title={t('portal.shop.ws.importCsv')}><Icon name="upload" /><span className="pt-btnlabel">{t('portal.shop.ws.importLabel')}</span></button>
            <button className="btn btn--small btn--ghost" disabled={!all.length} onClick={() => downloadCsv(all)} aria-label={t('portal.shop.ws.exportCsv')} title={t('portal.shop.ws.exportCsv')}><Icon name="download" /><span className="pt-btnlabel">{t('portal.shop.ws.export')}</span></button>
        </ListToolbar>
        {flash && <p className="pt-flash" role="status"><Icon name="check" /> {flash}</p>}
        {error && <p className="pt-error">{error}</p>}
        {!items ? <Empty icon="wholesale" title={t('portal.shop.common.loading')} text="" /> : !all.length ? (
          <Empty icon="wholesale" title={t('portal.shop.ws.emptyTitle')}
            text={t('portal.shop.ws.emptyText')}
            action={<button className="btn btn--small" onClick={() => setEdit('new')}><Icon name="plus" /> {t('portal.shop.ws.addFirst')}</button>} />
        ) : !shown.length ? (
          <Empty icon="wholesale" title={t('portal.shop.common.nothingMatches')} text={t('portal.shop.common.tryAnother')} />
        ) : (
          <div className="pt-table" role="table">
            <div className="pt-tr pt-tr--ws pt-th" role="row">
              {['product', 'platform', 'region', 'wsp', 'srp', 'margin', 'qty', 'delivery', 'status'].map((k) => <span key={k}>{t(`portal.shop.ws.cols.${k}`)}</span>)}<span />
            </div>
            {shown.map((p) => (
              <div className={`pt-tr pt-tr--ws ${edit === p.id ? 'is-sel' : ''}`} role="row" key={p.id}>
                <button className="pt-td-main pt-linkcell" onClick={() => setEdit(p.id)} title={p.name}>{p.name}<small>{p.sku}</small></button>
                <span>{p.platform || t('portal.shop.ws.any')}</span>
                <span>{p.region || t('portal.shop.ws.any')}</span>
                <span className="pt-staffcell">{p.cost_pence == null ? t('portal.shop.common.notSet') : money(p.cost_pence)}</span>
                <span className="pt-td-main">{money(p.price_pence)}</span>
                <span className={margin(p) != null && margin(p) < 0 ? 'pt-neg' : ''}>{margin(p) == null ? '' : <>{money(margin(p))}<small>{pct(p)}%</small></>}</span>
                <span className={p.stock <= 0 ? 'pt-warn' : ''} title={t('portal.shop.ws.stockTitle', { free: p.stock, hold: p.on_hold || 0, sold: p.sold || 0 })}>
                  {p.stock > 0 ? p.stock.toLocaleString('it-IT', { useGrouping: 'always' }) : t('portal.shop.ws.out')}
                  {(p.on_hold > 0 || p.sold > 0) && <small>{[p.on_hold > 0 && t('portal.shop.ws.onHold', { n: p.on_hold.toLocaleString('it-IT', { useGrouping: 'always' }) }), p.sold > 0 && t('portal.shop.ws.sold', { n: p.sold.toLocaleString('it-IT', { useGrouping: 'always' }) })].filter(Boolean).join(' · ')}</small>}
                </span>
                <span title={p.lead_time}>{p.lead_time || t('portal.shop.common.notSet')}</span>
                <span><i className={`pt-role pt-role--${p.active ? 'approved' : 'new'}`}>{p.active ? t('portal.shop.ws.visible') : t('portal.shop.ws.hidden')}</i></span>
                <span className="pt-rowbtns">
                  <button className="pt-iconbtn" title={p.active ? t('portal.shop.ws.hideTitle') : t('portal.shop.ws.showTitle')}
                    aria-label={p.active ? t('portal.shop.ws.hideName', { name: p.name }) : t('portal.shop.ws.showName', { name: p.name })} onClick={() => toggle(p)}>
                    <Icon name={p.active ? 'eye' : 'eyeoff'} />
                  </button>
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
