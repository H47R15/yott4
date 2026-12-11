// Staff wholesale table. WSP (our buying price) is staff only; customers see SRP.
import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { Empty, Icon, Stat, fmtDate, money } from './ui.jsx';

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
  if (p.sku && !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,39}$/.test(p.sku)) return 'SKU: letters, numbers and . _ / - only (or leave it empty)';
  if (p.name.length < 2) return 'Add a product name';
  if (p.price_pence == null || Number.isNaN(p.price_pence)) return 'Add the SRP (the price customers pay)';
  if (Number.isNaN(p.cost_pence)) return 'WSP must be a number';
  if (!Number.isInteger(p.stock) || p.stock < 0) return 'Quantity must be a whole number';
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
const csvCell = (v) => (/[";\r\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const csvEuros = (p) => toEuros(p).replace('.', ',');

function downloadCsv(items) {
  const lines = [CSV_COLS.join(';')].concat(items.map((p) =>
    [p.sku, p.name, p.platform, p.region, csvEuros(p.cost_pence), csvEuros(p.price_pence), p.stock, p.lead_time, p.active ? 'yes' : 'no']
      .map(csvCell).join(';')));
  const url = URL.createObjectURL(new Blob([`﻿${lines.join('\r\n')}\r\n`], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `yott4-wholesale-${new Date().toISOString().slice(0, 10)}.csv` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ProductForm({ initial, platforms, regions, onSave, onDelete, onCancel }) {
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
        <label className="pt-field pt-pform__name"><span>Product name <i>*</i></span>
          <input value={f.name} onChange={set('name')} maxLength={160} placeholder="Product name as customers see it" autoFocus={!initial.id} /></label>
        <label className="pt-field"><span>Platform <small>(optional)</small></span>
          <input value={f.platform} onChange={set('platform')} maxLength={40} list="pt-plats" placeholder="e.g. PS5" /></label>
        <label className="pt-field"><span>Region</span>
          <input value={f.region} onChange={set('region')} maxLength={40} list="pt-regions" placeholder="e.g. EU, PEGI" /></label>
        <label className="pt-field pt-field--staff"><span>WSP € <small>(our buying price, staff only)</small></span>
          <input value={f.wsp} onChange={set('wsp')} inputMode="decimal" placeholder="0.00" /></label>
        <label className="pt-field"><span>SRP € <i>*</i> <small>(customers pay)</small></span>
          <input value={f.srp} onChange={set('srp')} inputMode="decimal" placeholder="0.00" /></label>
        <label className="pt-field"><span>Quantity <small>(free to sell{initial?.on_hold > 0 ? `, ${initial.on_hold} more on hold for orders` : ''})</small></span>
          <input value={f.stock} onChange={set('stock')} inputMode="numeric" placeholder="0" /></label>
        <label className="pt-field"><span>Delivery time</span>
          <input value={f.lead_time} onChange={set('lead_time')} maxLength={60} list="pt-leads" placeholder="e.g. 3-5 working days" /></label>
        <label className="pt-field"><span>SKU <small>(optional, made for you)</small></span>
          <input value={f.sku} onChange={set('sku')} maxLength={40} placeholder="Auto" /></label>
        <div className="pt-margin">
          <span>Margin</span>
          <strong className={m != null && m < 0 ? 'is-neg' : ''}>{m == null ? 'Add WSP and SRP' : `${money(m)}${live.price_pence ? ` · ${Math.round((m / live.price_pence) * 100)}%` : ''}`}</strong>
        </div>
        <label className="pt-toggle">
          <input type="checkbox" checked={f.active} onChange={set('active')} />
          <span><strong>Visible to customers</strong><small>Hidden products stay saved but don't show in the customer catalogue</small></span>
        </label>
      </div>
      <datalist id="pt-plats">{platforms.map((c) => <option key={c} value={c} />)}</datalist>
      <datalist id="pt-regions">{regions.map((c) => <option key={c} value={c} />)}</datalist>
      <datalist id="pt-leads">{['Next working day', '2-3 working days', '3-5 working days', '1-2 weeks', 'Pre-order'].map((c) => <option key={c} value={c} />)}</datalist>
      {error && <p className="pt-error">{error}</p>}
      <div className="pt-actions">
        <button className="btn btn--small" disabled={busy}><Icon name="check" /> {initial.id ? 'Save changes' : 'Add product'}</button>
        <button type="button" className="btn btn--small btn--ghost" disabled={busy} onClick={onCancel}>Cancel</button>
        {initial.id && (
          <button type="button" className={`btn btn--small btn--ghost pt-danger ${sure ? 'is-armed' : ''}`} disabled={busy} onClick={remove}
            onBlur={() => setSure(false)}>
            <Icon name="x" /> {sure ? 'Click again to delete for good' : 'Delete'}
          </button>
        )}
      </div>
    </form>
  );
}

function ImportPanel({ existing, onDone, onCancel }) {
  const [rows, setRows] = useState(null);
  const [problems, setProblems] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const skus = new Set(existing.map((p) => p.sku));

  async function pick(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(''); setRows(null); setProblems([]);
    if (file.size > 2_000_000) { setError('That file is over 2 MB. Split it into smaller files.'); return; }
    const table = parseCsv((await file.text()).replace(/^﻿/, ''));
    const head = (table.shift() || []).map((h) => h.trim().toLowerCase().replace(/[^a-z]/g, ''));
    const col = (...names) => names.map((n) => head.indexOf(n)).find((i) => i >= 0) ?? -1;
    const at = {
      sku: col('sku', 'code'), name: col('name', 'productname', 'product', 'title'), platform: col('platform'), region: col('region'),
      wsp: col('wsp', 'cost', 'buyingprice'), srp: col('srp', 'price', 'sellingprice'), stock: col('quantity', 'qty', 'stock'),
      lead: col('delivery', 'deliverytime', 'leadtime'), visible: col('visible', 'active', 'live'),
    };
    if (at.name < 0 || at.srp < 0) { setError('The first row needs at least these columns: name, srp'); return; }
    const out = []; const bad = []; const seen = new Set();
    table.forEach((r, i) => {
      const v = (k) => (at[k] >= 0 ? (r[at[k]] ?? '').trim() : '');
      const p = {
        sku: v('sku').toUpperCase(), name: v('name').replace(/\s+/g, ' '), platform: v('platform'), region: v('region'),
        cost_pence: toPence(v('wsp')), price_pence: toPence(v('srp')),
        stock: v('stock') === '' ? 0 : Number(v('stock').replace(/,/g, '')), lead_time: v('lead'),
        active: at.visible < 0 ? true : yes(v('visible')),
      };
      const problem = checkProduct(p) || (p.sku && seen.has(p.sku) ? 'SKU appears twice in the file' : '');
      if (p.sku) seen.add(p.sku);
      if (problem) bad.push(`Row ${i + 2}${p.name ? ` (${p.name.slice(0, 40)})` : ''}: ${problem}`); else out.push(p);
    });
    if (!out.length && !bad.length) { setError('No products found in that file'); return; }
    setRows(out); setProblems(bad);
  }

  async function run() {
    setBusy(true); setError('');
    try { const r = await api.importProducts(rows); onDone(`${r.added} added, ${r.updated} updated`); }
    catch (err) { setError(err.message); setBusy(false); }
  }

  const updates = rows ? rows.filter((p) => p.sku && skus.has(p.sku)).length : 0;
  return (
    <div className="pt-pform">
      <p className="pt-note">
        Upload a CSV (Excel: Save as CSV) with the columns <code>name, platform, region, wsp, srp, quantity, delivery</code>.
        Optional: <code>sku, visible</code>. Prices in euro, e.g. 19,99 or 19.99. Rows with a known SKU update that product; everything else is added.
        Tip: export first to get a ready-made template.
      </p>
      <label className="pt-file">
        <input type="file" accept=".csv,text/csv" onChange={pick} />
        <Icon name="upload" /> <span>Choose a CSV file</span>
      </label>
      {error && <p className="pt-error">{error}</p>}
      {rows && (
        <p className="pt-note pt-note--ok">
          {rows.length ? <>Ready: <strong>{rows.length - updates} new</strong> and <strong>{updates} updates</strong>.</> : 'Nothing to import.'}
          {problems.length > 0 && ` ${problems.length} row${problems.length > 1 ? 's' : ''} skipped:`}
        </p>
      )}
      {problems.length > 0 && (
        <ul className="pt-problems">{problems.slice(0, 8).map((m) => <li key={m}>{m}</li>)}{problems.length > 8 && <li>and {problems.length - 8} more</li>}</ul>
      )}
      <div className="pt-actions">
        {rows?.length > 0 && <button className="btn btn--small" disabled={busy} onClick={run}><Icon name="upload" /> Import {rows.length} product{rows.length > 1 ? 's' : ''}</button>}
        <button type="button" className="btn btn--small btn--ghost" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

const VIEWS = [['all', 'All'], ['live', 'Visible'], ['hidden', 'Hidden'], ['out', 'Out of stock']];

// Phones only (CSS): the product filter as one button that opens a short list, instead of a row of tabs.
function FilterMenu({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const label = VIEWS.find(([k]) => k === value)?.[1];
  return (
    <div className="pt-filter" ref={ref}>
      <button type="button" className={`btn btn--small btn--ghost${value !== 'all' ? ' is-set' : ''}`} aria-haspopup="menu" aria-expanded={open}
        aria-label={`Filter: ${label}`} onClick={() => setOpen((o) => !o)}>
        <Icon name="filter" /><span>{label}</span><Icon name="chevron" />
      </button>
      {open && (
        <div className="pt-filter__menu" role="menu">
          {VIEWS.map(([k, l]) => (
            <button key={k} type="button" role="menuitemradio" aria-checked={value === k} className={value === k ? 'is-on' : ''}
              onClick={() => { onChange(k); setOpen(false); }}>
              {l}{value === k && <Icon name="check" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Wholesale() {
  const [items, setItems] = useState(null);
  const [q, setQ] = useState('');
  const [view, setView] = useState('all');
  const [edit, setEdit] = useState(null); // null, 'new', 'import' or a product id
  const [flash, setFlash] = useState('');
  const [error, setError] = useState('');

  const load = () => api.products().then(setItems).catch((e) => { setItems([]); setError(e.message); });
  useEffect(() => { load(); }, []);
  useEffect(() => { if (!flash) return undefined; const t = setTimeout(() => setFlash(''), 4000); return () => clearTimeout(t); }, [flash]);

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
    if (edit === 'new') { await api.createProduct(p); done(`${p.name} added`); }
    else { await api.updateProduct(edit, p); done(`${p.name} saved`); }
  };
  const toggle = async (p) => {
    setError('');
    try { await api.updateProduct(p.id, { ...p, active: !p.active }); setFlash(`${p.name} is now ${p.active ? 'hidden' : 'visible'}`); load(); }
    catch (e) { setError(e.message); }
  };
  const editing = typeof edit === 'number' ? all.find((p) => p.id === edit) : null;

  return (
    <>
      <div className="pt-stats">
        <Stat label="Products" value={items ? all.length : null} note={items ? `${live} visible, ${all.length - live} hidden` : ''} />
        <Stat label="Units in stock" value={items ? all.reduce((s, p) => s + p.stock + (p.on_hold || 0), 0).toLocaleString('it-IT', { useGrouping: 'always' }) : null}
          note={items ? `${onHold.toLocaleString('it-IT', { useGrouping: 'always' })} on hold for orders · ${sold.toLocaleString('it-IT', { useGrouping: 'always' })} sold` : ''} />
        <Stat label="Stock at WSP" value={items ? money(stockValue) : null} note="Units in stock × buying price" />
      </div>

      {(edit === 'new' || editing) && (
        <section className="pt-panel pt-panel--edit">
          <header><h3>{editing ? `Edit ${editing.name}` : 'Add a product'}</h3>{editing && <span className="pt-chip">{editing.sku} · updated {fmtDate(editing.updated_at)}</span>}</header>
          <ProductForm
            key={edit}
            initial={editing
              ? { ...editing, wsp: toEuros(editing.cost_pence).replace('.', ','), srp: toEuros(editing.price_pence).replace('.', ','), stock: String(editing.stock) }
              : BLANK}
            platforms={platforms} regions={regions}
            onSave={save}
            onDelete={async () => { await api.deleteProduct(editing.id); done(`${editing.name} deleted`); }}
            onCancel={() => setEdit(null)}
          />
        </section>
      )}
      {edit === 'import' && (
        <section className="pt-panel pt-panel--edit">
          <header><h3>Import from CSV</h3></header>
          <ImportPanel existing={all} onDone={(m) => done(`Import finished: ${m}`)} onCancel={() => setEdit(null)} />
        </section>
      )}

      <section className="pt-panel">
        <header className="pt-phead pt-phead--tools">
          <div className="pt-tabs" role="tablist">
            {VIEWS.map(([k, label]) => (
              <button key={k} role="tab" aria-selected={view === k} className={view === k ? 'is-on' : ''} onClick={() => setView(k)}>{label}</button>
            ))}
          </div>
          <input className="pt-search" type="search" placeholder="Search name, SKU, platform, region" aria-label="Search products" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="pt-actions">
            {/* phones: the filter tabs fold into this menu */}
            <FilterMenu value={view} onChange={setView} />
            <button className="btn btn--small" onClick={() => setEdit('new')} aria-label="Add product" title="Add product"><Icon name="plus" /><span className="pt-btnlabel">Add product</span></button>
            <button className="btn btn--small btn--ghost" onClick={() => setEdit('import')} aria-label="Import from CSV" title="Import from CSV"><Icon name="upload" /><span className="pt-btnlabel">Import</span></button>
            <button className="btn btn--small btn--ghost" disabled={!all.length} onClick={() => downloadCsv(all)} aria-label="Export to CSV" title="Export to CSV"><Icon name="download" /><span className="pt-btnlabel">Export</span></button>
          </div>
        </header>
        {flash && <p className="pt-flash" role="status"><Icon name="check" /> {flash}</p>}
        {error && <p className="pt-error">{error}</p>}
        {!items ? <Empty icon="wholesale" title="Loading…" text="" /> : !all.length ? (
          <Empty icon="wholesale" title="Your wholesale table is empty"
            text="Add products one by one, or import your whole list from a CSV. Approved customers see visible products with the SRP, never the WSP."
            action={<button className="btn btn--small" onClick={() => setEdit('new')}><Icon name="plus" /> Add the first product</button>} />
        ) : !shown.length ? (
          <Empty icon="wholesale" title="Nothing matches" text="Try another search or filter." />
        ) : (
          <div className="pt-table" role="table">
            <div className="pt-tr pt-tr--ws pt-th" role="row">
              <span>Product</span><span>Platform</span><span>Region</span><span>WSP</span><span>SRP</span><span>Margin</span><span>Qty</span><span>Delivery</span><span>Status</span><span />
            </div>
            {shown.map((p) => (
              <div className={`pt-tr pt-tr--ws ${edit === p.id ? 'is-sel' : ''}`} role="row" key={p.id}>
                <button className="pt-td-main pt-linkcell" onClick={() => setEdit(p.id)} title={p.name}>{p.name}<small>{p.sku}</small></button>
                <span>{p.platform || 'Any'}</span>
                <span>{p.region || 'Any'}</span>
                <span className="pt-staffcell">{p.cost_pence == null ? 'Not set' : money(p.cost_pence)}</span>
                <span className="pt-td-main">{money(p.price_pence)}</span>
                <span className={margin(p) != null && margin(p) < 0 ? 'pt-neg' : ''}>{margin(p) == null ? '' : <>{money(margin(p))}<small>{pct(p)}%</small></>}</span>
                <span className={p.stock <= 0 ? 'pt-warn' : ''} title={`${p.stock} free to sell, ${p.on_hold || 0} on hold for open orders, ${p.sold || 0} sold`}>
                  {p.stock > 0 ? p.stock.toLocaleString('it-IT', { useGrouping: 'always' }) : 'Out'}
                  {(p.on_hold > 0 || p.sold > 0) && <small>{[p.on_hold > 0 && `${p.on_hold.toLocaleString('it-IT', { useGrouping: 'always' })} on hold`, p.sold > 0 && `${p.sold.toLocaleString('it-IT', { useGrouping: 'always' })} sold`].filter(Boolean).join(' · ')}</small>}
                </span>
                <span title={p.lead_time}>{p.lead_time || 'Not set'}</span>
                <span><i className={`pt-role pt-role--${p.active ? 'approved' : 'new'}`}>{p.active ? 'Visible' : 'Hidden'}</i></span>
                <span className="pt-rowbtns">
                  <button className="pt-iconbtn" title={p.active ? 'Hide from customers' : 'Show to customers'}
                    aria-label={p.active ? `Hide ${p.name}` : `Show ${p.name}`} onClick={() => toggle(p)}>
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
