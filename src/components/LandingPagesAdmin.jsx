// Landing Pages editor (Evan 17 Dec 2026), used in two places:
//   Admin → Landing Pages (Owner / Manager): the main store's pages, shop = '' (Dorzi price, optional offer price)
//   Seller dashboard → Landing Pages (Pro / Premium): one of the seller's shops, the seller's price; an offer is never
//   under the Dorzi price (it comes out of the markup)
// Pick a product → the page fills itself (headline, text, "Why buy" lines, link); price and end date are optional.
import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Copy, ExternalLink, Pencil, Trash2, X, Search, Check } from 'lucide-react';
import Img from './Img';
import { askConfirm } from './AlertCenter';
import { totalStock } from '../data/catalog';
import { watchLandings, saveLanding, deleteLanding, setLandingActive, landingSlugFree, slugify, landingUrl, landingOfferOn, LANDING_ACCENTS, LANDING_SLUG_RE } from '../landingPages';
import { pointsFromDescription } from './LandingPage';

const taka = (n) => `৳${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const firstLine = (d) => String(d || '').split('\n').map((x) => x.trim()).find((x) => x && !/^[✓✔•\-*🚚]/.test(x)) || '';
const toLocalInput = (ms) => { if (!ms) return ''; const d = new Date(ms); const z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`; };
const fmtDate = (ms) => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

// shops: [{ slug, link, name }] (seller: the shops whose plan has landing pages; main store: [{ slug: '', link: '', name: 'Dorzi' }])
// products: the products the shop sells, each with price (what the customer pays) and basePrice (the Dorzi price)
// costs: productCosts (Owner / Manager on the main store only) to show the profit of an offer
export default function LandingPagesAdmin({ shops = [], products: allProducts = [], productsFor = null, costs = null, byName = '', isDarkMode = false, readOnly = false, seller = false }) {
  const [shopSlug, setShopSlug] = useState((shops[0] && shops[0].slug) || '');
  const shop = shops.find((s) => s.slug === shopSlug) || shops[0] || { slug: '', link: '', name: 'Dorzi' };
  // a seller with 2 / 3 shops: each shop has its own products and prices
  const products = useMemo(() => (productsFor ? productsFor(shop.slug) : allProducts), [productsFor, shop.slug, allProducts]);
  const [pages, setPages] = useState(null);
  useEffect(() => watchLandings(shop.slug, setPages), [shop.slug]);
  const [form, setForm] = useState(null); // the page being made / edited
  const [isNew, setIsNew] = useState(false);
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState('');
  const byId = useMemo(() => Object.fromEntries(products.map((p) => [String(p.id), p])), [products]);
  const card = `rounded-xl border p-4 ${isDarkMode ? 'border-gray-800 bg-[#151515]' : 'border-gray-200 bg-white'}`;
  const input = `w-full rounded-lg border px-3 py-2 text-sm ${isDarkMode ? 'bg-[#0f0f0f] border-gray-700' : 'bg-white border-gray-300'}`;

  const picks = useMemo(() => {
    const t = q.trim().toLowerCase();
    return products.filter((p) => totalStock(p) > 0 && (!t || `${p.name} ${p.category}`.toLowerCase().includes(t))).slice(0, 30);
  }, [products, q]);

  const startNew = () => { setIsNew(true); setForm({ productId: '', slug: '', headline: '', sub: '', points: '', accent: 'gold', offerPrice: '', endsAt: 0, active: true }); setQ(''); setMsg(null); };
  const pick = (p) => setForm((f) => ({
    ...f,
    productId: String(p.id),
    slug: isNew ? slugify(p.name) : f.slug,
    headline: p.name,
    sub: firstLine(p.description).slice(0, 240),
    points: pointsFromDescription(p.description).join('\n'),
  }));
  const edit = (l) => { setIsNew(false); setForm({ ...l, points: (l.points || []).join('\n'), offerPrice: l.offerPrice ? String(l.offerPrice) : '' }); setMsg(null); };

  const prod = form && byId[form.productId];
  const normal = prod ? Number(prod.price) || 0 : 0;
  const base = prod ? Number(prod.basePrice ?? prod.price) || 0 : 0;
  const offer = Math.round(Number(form && form.offerPrice) || 0);
  const cost = costs && prod && costs[String(prod.id)] && Number(costs[String(prod.id)].supplierCost);
  const offerErr = !form || !offer ? '' : seller && offer < base ? `At least ${taka(base)} (the Dorzi price). Your offer comes out of your markup.`
    : offer >= normal ? `Lower than the normal price ${taka(normal)}, or leave it empty.` : '';

  const save = async () => {
    if (!prod) { setMsg({ err: true, text: 'Pick a product first.' }); return; }
    if (offerErr) { setMsg({ err: true, text: offerErr }); return; }
    let slug = slugify(form.slug || prod.name);
    if (slug.length < 3) slug = `offer-${slug}`.slice(0, 40);
    if (!LANDING_SLUG_RE.test(slug)) { setMsg({ err: true, text: 'Link: a-z, 0-9 and -, 3 to 40 letters.' }); return; }
    setBusy(true); setMsg(null);
    try {
      if (isNew) {
        // the link is for the whole site: a taken one gets -2, -3 …
        let n = 1; let s = slug;
        while (!(await landingSlugFree(s))) { n += 1; s = `${slug.slice(0, 36)}-${n}`; if (n > 30) throw new Error('Pick another link.'); }
        slug = s;
      }
      await saveLanding({ ...form, slug, shop: shop.slug, offerPrice: offer, endsAt: Number(form.endsAt) || 0 }, isNew, byName);
      setForm(null);
      setMsg({ text: `Saved: ${landingUrl(slug, shop.link)}` });
    } catch (e) {
      setMsg({ err: true, text: e.code === 'permission-denied' ? 'Could not save (your plan must have Landing pages, and an offer can not be under the Dorzi price).' : e.message });
    }
    setBusy(false);
  };
  const copy = async (url) => { try { await navigator.clipboard.writeText(url); setCopied(url); setTimeout(() => setCopied(''), 1500); } catch (e) { window.prompt('Copy this link:', url); } };
  const remove = async (l) => {
    if (!(await askConfirm(`Delete the landing page "${l.headline || l.slug}"? Its link stops working.`, { danger: true, confirmText: 'Delete' }))) return;
    try { await deleteLanding(l.slug); } catch (e) { alert(e.message); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Landing Pages</h2>
          <p className="text-sm text-gray-500">One product on its own page for your ads: big photos, price, a countdown and the order box. Pick a product and the page is made for you.</p>
        </div>
        {!readOnly && !form && <button type="button" onClick={startNew} className="flex items-center gap-1.5 bg-[#D4AF37] text-black font-bold rounded-lg px-4 py-2 text-sm"><Plus size={16} /> New landing page</button>}
      </div>

      {shops.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-gray-500">Shop:</span>
          {shops.map((s) => (
            <button key={s.slug} type="button" onClick={() => { setShopSlug(s.slug); setForm(null); }} className={`px-3 py-1.5 rounded-full border font-bold ${s.slug === shop.slug ? 'border-[#D4AF37] bg-[#D4AF37] text-black' : isDarkMode ? 'border-gray-700' : 'border-gray-300'}`}>{s.name}</button>
          ))}
        </div>
      )}

      {msg && <p className={`text-sm font-semibold ${msg.err ? 'text-red-500' : 'text-green-600'}`}>{msg.text}</p>}

      {form && (
        <div className={`${card} space-y-4`}>
          <div className="flex justify-between items-center">
            <h3 className="font-bold">{isNew ? 'New landing page' : 'Edit landing page'}</h3>
            <button type="button" onClick={() => setForm(null)} aria-label="Close"><X size={18} /></button>
          </div>

          {/* product */}
          {prod ? (
            <div className="flex items-center gap-3">
              <Img src={prod.image} w={64} alt="" className="w-12 h-14 rounded object-cover" />
              <div className="flex-1 min-w-0 text-sm">
                <p className="font-semibold truncate">{prod.name}</p>
                <p className="text-gray-500">{seller ? <>Your price {taka(normal)} · Dorzi price {taka(base)}</> : <>Price {taka(normal)}{cost ? <> · Cost {taka(cost)}</> : null}</>} · {totalStock(prod)} in stock</p>
              </div>
              {isNew && <button type="button" onClick={() => setForm((f) => ({ ...f, productId: '' }))} className="text-xs font-semibold underline">Change</button>}
            </div>
          ) : (
            <div className="space-y-2">
              <div className="relative"><Search size={15} className="absolute left-3 top-2.5 text-gray-400" /><input className={`${input} pl-9`} placeholder="Search a product" value={q} onChange={(e) => setQ(e.target.value)} autoFocus /></div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 max-h-80 overflow-y-auto">
                {picks.map((p) => (
                  <button key={p.id} type="button" onClick={() => pick(p)} className={`text-left rounded-lg border p-2 hover:border-[#D4AF37] ${isDarkMode ? 'border-gray-800' : 'border-gray-200'}`}>
                    <Img src={p.image} w={160} alt="" className="w-full aspect-[4/5] object-cover rounded" />
                    <p className="text-xs font-semibold mt-1 line-clamp-2">{p.name}</p>
                    <p className="text-xs text-gray-500">{taka(p.price)}</p>
                  </button>
                ))}
                {!picks.length && <p className="text-sm text-gray-500 col-span-full">No product found{seller ? ' in this shop (add it in Products first)' : ''}.</p>}
              </div>
            </div>
          )}

          {prod && (
            <>
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="text-xs font-semibold text-gray-500 sm:col-span-2">Headline (big text on top)
                  <input className={`${input} mt-1`} maxLength={80} value={form.headline} onChange={(e) => setForm((f) => ({ ...f, headline: e.target.value }))} placeholder="Winter's best deal, ends today!" />
                </label>
                <label className="text-xs font-semibold text-gray-500 sm:col-span-2">Short text under it
                  <textarea className={`${input} mt-1`} rows={2} maxLength={240} value={form.sub} onChange={(e) => setForm((f) => ({ ...f, sub: e.target.value }))} />
                </label>
                <label className="text-xs font-semibold text-gray-500 sm:col-span-2">Why buy (one per line, up to 6)
                  <textarea className={`${input} mt-1`} rows={4} value={form.points} onChange={(e) => setForm((f) => ({ ...f, points: e.target.value }))} placeholder={'Premium quality fabric\nExactly like the photos'} />
                </label>
                <label className="text-xs font-semibold text-gray-500">Offer price (empty = {taka(normal)})
                  <input type="number" min="0" className={`${input} mt-1`} value={form.offerPrice} onChange={(e) => setForm((f) => ({ ...f, offerPrice: e.target.value }))} placeholder={String(normal)} />
                  {offer > 0 && !offerErr && (
                    <span className="block mt-1 font-normal">
                      {Math.round(((normal - offer) / normal) * 100)}% off ·{' '}
                      {seller ? <>your markup {taka(offer - base)}</> : cost ? <span className={offer - cost < 0 ? 'text-red-500 font-bold' : offer - cost < offer * 0.15 ? 'text-amber-600 font-bold' : 'text-green-600'}>profit {taka(offer - cost)}{offer - cost < 0 ? ' (LOSS)' : ''}</span> : null}
                    </span>
                  )}
                  {offerErr && <span className="block mt-1 text-red-500 font-semibold">{offerErr}</span>}
                </label>
                <label className="text-xs font-semibold text-gray-500">Offer ends (empty = no end, no countdown)
                  <input type="datetime-local" className={`${input} mt-1`} value={toLocalInput(form.endsAt)} onChange={(e) => setForm((f) => ({ ...f, endsAt: e.target.value ? new Date(e.target.value).getTime() : 0 }))} />
                  <span className="flex gap-1.5 mt-1.5">
                    {[['24 hours', 1], ['3 days', 3], ['7 days', 7], ['No end', 0]].map(([l, d]) => (
                      <button key={l} type="button" onClick={() => setForm((f) => ({ ...f, endsAt: d ? Date.now() + d * 86400000 : 0 }))} className={`px-2 py-0.5 rounded-full border font-semibold ${isDarkMode ? 'border-gray-700' : 'border-gray-300'}`}>{l}</button>
                    ))}
                  </span>
                </label>
                <label className="text-xs font-semibold text-gray-500">Link
                  <span className="flex items-center mt-1 text-sm font-normal">
                    <span className="text-gray-400 shrink-0">{shop.link ? `/${shop.link}` : ''}/offer/</span>
                    <input className={`${input} ml-1`} maxLength={40} disabled={!isNew} value={form.slug} onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') }))} />
                  </span>
                  {!isNew && <span className="block mt-1 font-normal">The link can not change (ads may use it).</span>}
                </label>
                <div className="text-xs font-semibold text-gray-500">Colour
                  <div className="flex gap-2 mt-1">
                    {Object.entries(LANDING_ACCENTS).map(([k, a]) => (
                      <button key={k} type="button" onClick={() => setForm((f) => ({ ...f, accent: k }))} title={a.name} className={`w-8 h-8 rounded-full border-2 ${form.accent === k ? 'border-gray-900 scale-110' : 'border-transparent'}`} style={{ background: a.bg }} />
                    ))}
                  </div>
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={form.active !== false} onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))} /> Page is ON (customers can open it)</label>
              <div className="flex gap-2">
                <button type="button" disabled={busy} onClick={save} className="bg-[#D4AF37] text-black font-bold rounded-lg px-5 py-2 text-sm disabled:opacity-50">{busy ? 'Saving…' : 'Save page'}</button>
                <button type="button" onClick={() => setForm(null)} className="px-4 py-2 text-sm font-semibold">Cancel</button>
              </div>
            </>
          )}
        </div>
      )}

      {pages === null ? <p className="text-sm text-gray-500">Loading…</p> : !pages.length && !form ? (
        <div className={`${card} text-center text-sm text-gray-500`}>No landing page yet. Press <b>New landing page</b>, pick a product and share the link in your ad.</div>
      ) : (
        <div className="space-y-2">
          {pages.map((l) => {
            const p = byId[String(l.productId)];
            const url = landingUrl(l.slug, shop.link);
            const ended = Number(l.endsAt) > 0 && Date.now() > Number(l.endsAt);
            const offerOn = landingOfferOn(l);
            return (
              <div key={l.slug} className={`${card} flex flex-wrap items-center gap-3`}>
                {p ? <Img src={p.image} w={64} alt="" className="w-12 h-14 rounded object-cover" /> : <div className="w-12 h-14 rounded bg-gray-200" />}
                <div className="flex-1 min-w-[180px] text-sm">
                  <p className="font-bold">{l.headline || (p && p.name) || l.slug}</p>
                  <p className="text-gray-500 text-xs">{p ? p.name : 'Product not sold here any more'}{p && totalStock(p) <= 0 ? ' · SOLD OUT' : ''}</p>
                  <p className="text-xs mt-0.5">
                    {Number(l.offerPrice) > 0
                      ? <><b className={offerOn ? 'text-green-600' : 'text-gray-400 line-through'}>Offer {taka(l.offerPrice)}</b>{p ? <span className="text-gray-500"> · normal {taka(p.price)}</span> : null}</>
                      : <span className="text-gray-500">Normal price{p ? ` ${taka(p.price)}` : ''}</span>}
                    {Number(l.endsAt) > 0 && <span className={ended ? 'text-red-500 font-semibold' : 'text-gray-500'}> · {ended ? 'ended' : 'ends'} {fmtDate(Number(l.endsAt))}</span>}
                  </p>
                  <a href={url} target="_blank" rel="noreferrer" className="text-xs text-[#B8921F] underline break-all">{url.replace(/^https?:\/\//, '')}</a>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button type="button" disabled={readOnly} onClick={() => setLandingActive(l.slug, l.active === false).catch((e) => alert(e.message))}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold ${l.active === false ? 'bg-gray-200 text-gray-600' : 'bg-green-600 text-white'}`}>{l.active === false ? 'OFF' : 'ON'}</button>
                  <button type="button" onClick={() => copy(url)} className="p-2 rounded-lg border" title="Copy link">{copied === url ? <Check size={15} className="text-green-600" /> : <Copy size={15} />}</button>
                  <a href={url} target="_blank" rel="noreferrer" className="p-2 rounded-lg border" title="Open"><ExternalLink size={15} /></a>
                  {!readOnly && <button type="button" onClick={() => edit(l)} className="p-2 rounded-lg border" title="Edit"><Pencil size={15} /></button>}
                  {!readOnly && <button type="button" onClick={() => remove(l)} className="p-2 rounded-lg border text-red-500" title="Delete"><Trash2 size={15} /></button>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
