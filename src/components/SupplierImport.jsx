// Admin > Supplier Import (Owner only: it shows buying prices). Lists dropshipping.com.bd products through our server
// (api/_plan/supplierapi.js) and adds the chosen ones as "pending": customers see nothing until the Owner approves them
// in Products. "Edit" opens the normal product form (photos, background remove) and comes back here after saving.
// Nothing is ordered from here.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, ExternalLink, Check, Pencil, Store } from 'lucide-react';
import { auth } from '../firebase';
import Img from './Img';
import { saveProduct, saveProductCost, setProductCommission } from '../productsStore';
import { linkKey } from '../data/supplierLink';
import { BRAND_WORDS } from '../sellers';
import { IMPORT_COMMISSION, MORE_BRANDS, SUPPLIER_NAME, buildImport, guessPlace, importCategories, importProblem, importSections, isFashion, minPrice, startPrice } from '../data/supplierImport';

const PAGE_GAP_MS = 13000; // the supplier allows 5 requests a minute
const taka = (n) => `৳${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const brandIn = (name) => [...BRAND_WORDS, ...MORE_BRANDS].find((b) => new RegExp(`\\b${String(b).replace(/[^a-z0-9 ]/gi, '.')}\\b`, 'i').test(name));

// kept while the Admin tab is open, so leaving this page and coming back does not ask the supplier again
const loaded = { pages: {}, last: 0, askedAt: 0, q: '', fashionOnly: true, shown: 60 };
let lastId = 0;
const newId = () => { lastId = Math.max(Date.now(), lastId + 1); return lastId; };

async function loadPage(page) {
  const user = auth.currentUser;
  const r = await fetch('/api/plan?action=supplier', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(user ? { Authorization: `Bearer ${await user.getIdToken()}` } : {}) },
    body: JSON.stringify({ page }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Could not reach the supplier. Please try again.'), { status: r.status });
  return j;
}

export default function SupplierImport({ products = [], productCosts = {}, productCommissions = {}, isDarkMode = false, staff, onOpenProducts, onEdit }) {
  const [, redraw] = useState(0);
  const [running, setRunning] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [q, setQ] = useState(loaded.q);
  const [fashionOnly, setFashionOnly] = useState(loaded.fashionOnly);
  const [shown, setShown] = useState(loaded.shown);
  Object.assign(loaded, { q, fashionOnly, shown });
  const [edits, setEdits] = useState({}); // code -> {name, gender, category, price}
  const [busy, setBusy] = useState({});
  const [done, setDone] = useState({});
  const [toEdit, setToEdit] = useState(null); // {id, commission}: added a moment ago, its form opens once everything saved is back
  useEffect(() => {
    if (!toEdit) return;
    const p = products.find((x) => String(x.id) === toEdit.id);
    // the form saves what it was opened with, so it must not open before the cost and the commission are here
    if (!p || !productCosts[toEdit.id] || (toEdit.commission && !productCommissions[toEdit.id])) return;
    setToEdit(null);
    onEdit(p);
  }, [toEdit, products, productCosts, productCommissions]);
  const stop = useRef(false);
  useEffect(() => { stop.current = false; return () => { stop.current = true; }; }, []);

  const all = useMemo(() => Object.keys(loaded.pages).map(Number).sort((a, b) => b - a).flatMap((n) => [...loaded.pages[n]].reverse()), [Object.keys(loaded.pages).length]);
  // supplier link -> the Dorzi product that already uses it
  const have = useMemo(() => {
    const byId = new Map(products.map((p) => [String(p.id), p]));
    const map = new Map();
    Object.entries(productCosts || {}).forEach(([id, c]) => {
      if (!byId.has(id)) return;
      [c.supplierLink, ...Object.values(c.colorLinks || {}), ...(c.extraSuppliers || []).map((x) => x && x.link)].filter(Boolean).forEach((u) => map.set(linkKey(u), byId.get(id)));
    });
    return map;
  }, [productCosts, products]);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return all.filter((p) => (!fashionOnly || isFashion(p)) && (!t || `${p.name} ${p.code} ${p.category}`.toLowerCase().includes(t)));
  }, [all, q, fashionOnly]);

  // the newest products are on the last page, so it goes from the last page backwards
  const nextPage = () => { if (!loaded.last) return 1; for (let n = loaded.last; n >= 1; n -= 1) if (!loaded.pages[n]) return n; return 0; };
  const load = async (count) => {
    setRunning(true); setError(''); stop.current = false;
    let left = count;
    while (left > 0 && !stop.current) {
      const n = nextPage();
      if (!n) break;
      const pause = loaded.askedAt + PAGE_GAP_MS - Date.now();
      if (loaded.askedAt && pause > 0) { setMsg(`Next page in ${Math.ceil(pause / 1000)} s (the supplier allows 5 pages a minute)…`); await wait(Math.min(pause, 1000)); continue; }
      setMsg('Loading…');
      loaded.askedAt = Date.now();
      try {
        const d = await loadPage(n);
        loaded.pages[n] = d.products;
        loaded.last = d.lastPage || loaded.last || 1;
        left -= 1;
        redraw((x) => x + 1);
      } catch (e) {
        if (e.status === 429) { loaded.askedAt = Date.now() + 60000 - PAGE_GAP_MS; continue; }
        setError(e.message); break;
      }
    }
    setMsg(''); setRunning(false);
  };

  const valuesOf = (p) => ({ name: p.name.slice(0, 150), ...guessPlace(p), price: startPrice(p), ...(edits[p.code] || {}) });
  const change = (p, patch) => setEdits((m) => ({ ...m, [p.code]: { ...(m[p.code] || {}), ...patch } }));

  const add = async (p, thenEdit = false) => {
    const v = valuesOf(p);
    if (busy[p.code]) return;
    setBusy((m) => ({ ...m, [p.code]: true })); setError('');
    const { product, cost, profit } = buildImport(p, { id: newId(), ...v }, staff);
    try {
      // the private part first: a product never exists without its supplier link and buying price
      await saveProductCost(product.id, cost, staff);
      await saveProduct(product);
      setDone((m) => ({ ...m, [p.code]: true }));
      let commission = true;
      try { await setProductCommission(product.id, IMPORT_COMMISSION, { profit }); }
      catch (e) { commission = false; setError(`"${product.name}" was added, but its commission could not be saved: ${e.message}`); }
      if (thenEdit) setToEdit({ id: String(product.id), commission });
    } catch (e) {
      setError(`"${product.name}" could not be added: ${e.code === 'permission-denied' ? 'no permission (sign in as the Owner).' : e.message}`);
    }
    setBusy((m) => ({ ...m, [p.code]: false }));
  };

  const box = `rounded-xl border ${isDarkMode ? 'border-gray-800 bg-[#151515]' : 'border-gray-200 bg-white'}`;
  const input = `w-full min-w-0 rounded-lg border px-2 py-1.5 text-sm ${isDarkMode ? 'bg-[#0f0f0f] border-gray-700' : 'bg-white border-gray-300'}`;
  const soft = isDarkMode ? 'text-gray-400' : 'text-gray-600';
  const pages = Object.keys(loaded.pages).length;

  return (
    <div>
      <h2 className="text-xl font-bold">Supplier Import</h2>
      <p className={`text-sm mt-1 ${soft}`}>Products from dropshipping.com.bd. Added products wait in Products as PENDING; customers see them only after you approve.</p>

      <div className={`${box} p-3 mt-4 flex flex-wrap items-center gap-2`}>
        {running
          ? <button type="button" onClick={() => { stop.current = true; }} className="px-4 py-2 rounded-lg text-sm font-bold border border-gray-400">Stop</button>
          : <>
            <button type="button" disabled={pages > 0 && !nextPage()} onClick={() => load(pages ? 4 : 2)} className="px-4 py-2 rounded-lg text-sm font-bold bg-[#D4AF37] text-black disabled:opacity-40">{pages ? 'Load 200 more' : 'Load products'}</button>
            {pages > 0 && nextPage() > 0 && <button type="button" onClick={() => load(Infinity)} className="px-4 py-2 rounded-lg text-sm font-bold border border-gray-400">Load all (about {Math.ceil(((loaded.last - pages) * PAGE_GAP_MS) / 60000)} min)</button>}
          </>}
        <span role="status" className={`text-sm ${soft}`}>{msg || (pages ? `${all.length} products loaded (${pages} of ${loaded.last} pages)` : '')}</span>
      </div>
      {error && <p role="alert" className="mt-3 text-sm font-semibold text-red-600">{error}</p>}

      {pages > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className="relative flex-1 min-w-[200px]">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
            <input value={q} onChange={(e) => { setQ(e.target.value); setShown(60); }} placeholder="Search the loaded products" aria-label="Search the loaded products" className={`${input} pl-9 py-2`} />
          </label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={fashionOnly} onChange={(e) => { setFashionOnly(e.target.checked); setShown(60); }} /> Fashion and winter only</label>
          {Object.keys(done).length > 0 && <button type="button" onClick={onOpenProducts} className="text-sm font-bold underline">{Object.keys(done).length} added: open Products</button>}
        </div>
      )}
      {pages > 0 && !list.length && <p className={`mt-6 text-sm ${soft}`}>Nothing here matches. Load more products or change the search.</p>}

      <div className="mt-4 grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3">
        {list.slice(0, shown).map((p) => {
          const v = valuesOf(p);
          const problem = importProblem(p);
          const mine = have.get(linkKey(p.link));
          const already = done[p.code] || !!mine;
          const min = minPrice(p.cost);
          const priceOk = Number(v.price) >= min;
          const brand = brandIn(p.name);
          const off = !!problem || !priceOk || !v.category || !v.name.trim() || !!busy[p.code];
          return (
            <div key={p.code} id={mine ? `prod-row-${mine.id}` : undefined} className={`${box} p-3 flex flex-col gap-2`}>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-[#D4AF37]/20 px-2.5 py-1 text-xs font-bold"><Store size={12} /> {SUPPLIER_NAME}</span>
                {mine && <span className={`text-xs font-bold ${mine.status === 'approved' ? 'text-green-700' : 'text-yellow-700'}`}>{mine.status === 'approved' ? 'LIVE' : mine.status === 'hidden' ? 'HIDDEN' : 'PENDING'}</span>}
              </div>
              <div className="flex gap-3">
                <Img src={p.images[0]} w={110} alt="" loading="lazy" className="w-[110px] h-[130px] object-cover rounded-lg flex-shrink-0 bg-gray-200" />
                <div className="min-w-0 text-sm">
                  <p className={soft}>{p.code} · {p.category} · {p.images.length} photo{p.images.length === 1 ? '' : 's'}</p>
                  <p className="mt-1">Buy <b>{taka(p.cost)}</b> · suggested {taka(p.suggested)}</p>
                  {p.variants.length > 0 && <p className={`mt-1 break-words ${soft}`}>{p.variants.map((x) => x.value).join(', ')}</p>}
                  <a href={p.link} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 underline">Supplier page <ExternalLink size={12} /></a>
                </div>
              </div>
              <input value={v.name} maxLength={150} disabled={already} onChange={(e) => change(p, { name: e.target.value })} aria-label="Product name" className={input} />
              <div className="grid grid-cols-2 gap-2">
                <select value={v.gender} disabled={already} onChange={(e) => change(p, { gender: e.target.value, category: importCategories(e.target.value)[0] })} aria-label="Section" className={input}>{!v.gender && <option value="">Choose section</option>}{importSections.map((g) => <option key={g}>{g}</option>)}</select>
                <select value={v.category} disabled={already} onChange={(e) => change(p, { category: e.target.value })} aria-label="Category" className={input}>{!v.gender && <option value="">Choose category</option>}{v.gender && importCategories(v.gender).map((c) => <option key={c}>{c}</option>)}</select>
              </div>
              <label className="flex items-center gap-2 text-sm">Price ৳
                <input type="number" min={min} value={v.price} disabled={already} onChange={(e) => change(p, { price: e.target.value })} className={`${input} !w-28`} />
                <span className={priceOk ? 'text-green-700' : 'text-red-600'}>{priceOk ? `profit ${taka(v.price - p.cost)}` : `at least ${taka(min)}`}</span>
              </label>
              {brand && <p className="text-sm font-semibold text-red-600">Brand name "{brand}": likely a copy. Better not to sell it.</p>}
              {problem && !already && <p className="text-sm font-semibold text-red-600">{problem}</p>}
              {already ? (
                <div className="mt-auto flex items-center gap-2">
                  <span className="flex-1 inline-flex items-center gap-1 text-sm font-semibold text-green-700"><Check size={15} /> In your products</span>
                  {mine && <button type="button" onClick={() => onEdit(mine)} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-400 px-4 py-2 text-sm font-bold"><Pencil size={14} /> Edit</button>}
                </div>
              ) : (
                <div className="mt-auto grid grid-cols-2 gap-2">
                  <button type="button" disabled={off} onClick={() => add(p)} className="rounded-lg border border-gray-400 px-2 py-2 text-sm font-bold disabled:opacity-40">{busy[p.code] ? 'Adding…' : 'Add as pending'}</button>
                  <button type="button" disabled={off} onClick={() => add(p, true)} className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#D4AF37] bg-black px-2 py-2 text-sm font-bold text-[#D4AF37] disabled:opacity-40"><Pencil size={14} /> Add and edit</button>
                  {!v.category && !problem && <p className={`col-span-2 text-xs ${soft}`}>Choose a section first.</p>}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {list.length > shown && <button type="button" onClick={() => setShown(shown + 60)} className="mt-4 w-full py-2 rounded-lg border border-gray-400 text-sm font-bold">Show more ({list.length - shown} left)</button>}
    </div>
  );
}
