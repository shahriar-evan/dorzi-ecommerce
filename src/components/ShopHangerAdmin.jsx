import React, { useEffect, useMemo, useState } from 'react';
import Img from './Img';
import { GripVertical, X, Plus, ChevronLeft, ChevronRight, Pencil, Search } from 'lucide-react';
import ShowcasePhotoField, { aiKind } from './ShowcasePhotoField';
import { collectionRailItems, railCandidates, railUsesCutouts, railMax, colorKey } from './HomeShowcase';
import { loadShowcase, setRailPins, setRailOff, applyShowcaseChange, bagSideOn, setBagSide, saveColourPiece, colourRoom, colourFullMsg, RAIL_LIMIT_DOC, saveRailLimit } from '../showcaseStore';
import { totalStock, productColors, colorOfPhoto } from '../data/catalog';

// Admin → Shop the Look → Hanger Look (Owner / Manager): the pieces hanging on the home page rails (Men's / Women's
// Collection, Bags), as cards like the Character Look. Drag a card (or ‹ ›) to change its place (showcase/{id}.pin 1..N),
// ✎ makes / changes the hanger photo (same tool as Edit Product → Home page photo, ✨ AI included), × takes it off the
// rail (showcase off), + Add piece (removed ones too) puts another product on the rail. Out-of-stock pieces leave by themselves.
const TABS = [
  { key: 'Men', label: "Men's" },
  { key: 'Women', label: "Women's" },
  { key: 'Bags', label: 'Bags' },
];
// only="Shoes" (Shop the Look → Shoes tab): the same page for the home Shoes wheel, without the rail tabs
const CHECKER = { backgroundColor: '#f1f1f0' };
// a piece on the rail: a product, or one colour of it with its own photo (pieceKey = showcase doc id)
const keyOf = (p) => String(p.pieceKey || p.id);
// the product's photos for the photo maker; a colour's own photos first
const photosFor = (p, color) => {
  const own = color ? [(p.colorImages || {})[color], ...(((p.colorGallery || {})[color]) || [])] : [];
  return [...new Set([...own, ...photosOf(p)].filter((u) => typeof u === 'string' && u))];
};
const photosOf = (p) => [...new Set([p.image, ...Object.values(p.colorImages || {}), ...(p.extraImages || []),
  ...Object.values(p.colorGallery || {}).flat()].filter((u) => typeof u === 'string' && u))];
const namesOf = (p) => Object.fromEntries([
  ...Object.entries(p.colorImages || {}).map(([c, u]) => [u, c]),
  ...Object.entries(p.colorGallery || {}).flatMap(([c, list]) => (list || []).map((u) => [u, c])),
].filter(([u]) => typeof u === 'string' && u));

export default function ShopHangerAdmin({ products, isDarkMode, formatPrice, staff, only = null }) {
  const [tab, setTab] = useState(only || 'Men');
  const [uploaded, setUploaded] = useState(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(null);
  const [over, setOver] = useState(null);
  const [order, setOrder] = useState(null);
  const [edit, setEdit] = useState(null); // { product, value, adding }
  const [picking, setPicking] = useState(false);
  const [q, setQ] = useState('');
  const [pickGender, setPickGender] = useState('');
  const [pickCat, setPickCat] = useState('');

  const reload = () => loadShowcase(true).then(setUploaded).catch(() => setUploaded((x) => x || {}));
  useEffect(() => { reload(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setQ(''); setPickGender(''); setPickCat(''); }, [tab]);

  const items = useMemo(() => (uploaded ? collectionRailItems(products, tab, null, uploaded) : []), [products, tab, uploaded]);
  const cutouts = useMemo(() => (uploaded ? railUsesCutouts(products, tab, uploaded) : false), [products, tab, uploaded]);
  const candidates = useMemo(() => (uploaded && picking ? railCandidates(products, tab, uploaded) : []), [products, tab, uploaded, picking]);
  const placeOf = useMemo(() => Object.fromEntries(items.map((p, i) => [String(p.id), i + 1])), [items]);
  useEffect(() => { setOrder(null); }, [items]);
  const list = order ? order.map((id) => items.find((p) => keyOf(p) === id)).filter(Boolean) : items;
  const by = staff ? (staff.email || staff.name || '') : '';
  const max = railMax(tab, uploaded);
  // Men / Women / Bags: no limit unless one is set here (Evan 17 Dec 2026); empty or 0 = no limit
  const [limitText, setLimitText] = useState('');
  useEffect(() => { setLimitText(Number.isFinite(max) && RAIL_LIMIT_DOC[tab] ? String(max) : ''); }, [tab, max]);
  const saveLimit = async () => {
    const n = Math.max(0, Math.round(Number(limitText) || 0));
    setBusy(true);
    try { await saveRailLimit(tab, n, by); await reload(); } catch (e) { alert(e.message); }
    setBusy(false);
  };

  const saveOrder = async (ids) => {
    setOrder(ids);
    const pins = {};
    ids.forEach((id, i) => { if ((Number((uploaded[id] || {}).pin) || 0) !== i + 1) pins[id] = i + 1; });
    if (!Object.keys(pins).length) return;
    setBusy(true);
    try { await setRailPins(pins, by); await reload(); } catch (e) { alert(e.message); setOrder(null); }
    setBusy(false);
  };
  const move = (from, to) => {
    if (to < 0 || to >= list.length || from === to) return;
    const ids = list.map(keyOf);
    const [x] = ids.splice(from, 1);
    ids.splice(to, 0, x);
    saveOrder(ids);
  };
  const toggleOff = async (p, off) => {
    setBusy(true);
    try { await setRailOff(keyOf(p), off, by); await reload(); } catch (e) { alert(e.message); }
    setBusy(false);
  };
  // a new piece: Bags just take their place at the end; Men / Women need a hanger photo first
  const add = async (p) => {
    if (list.length >= max) { alert(`This rail is full (${max} pieces). Take one off first (×).`); return; }
    if (tab === 'Bags' || !cutouts || (uploaded[String(p.id)] || {}).image) {
      setBusy(true);
      try { if ((uploaded[String(p.id)] || {}).off) await setRailOff(p.id, false, by); await setRailPins({ [p.id]: list.length + 1 }, by); await reload(); } catch (e) { alert(e.message); }
      setBusy(false);
      return;
    }
    setEdit({ product: p, value: null, adding: true });
  };
  // an AI photo made from another colour's photo: saved straight away as that colour's own piece (front, or side once it has a front)
  const [notice, setNotice] = useState('');
  // Bags rail: side view ON = bags with a side photo hang side-on (front on hover / tap), OFF = front only
  const [sideMsg, setSideMsg] = useState('');
  const toggleBagSide = async (on) => {
    setBusy(true);
    try { await setBagSide(on, by); await reload(); setSideMsg(on ? 'Saved ✓ bags hang side-on' : 'Saved ✓ bags show the front'); }
    catch (e) { setSideMsg('Could not save: ' + (e.message || e)); }
    finally { setBusy(false); }
  };
  const saveForColor = async (product, color, view, image) => {
    // the main photo's own colour is the Main piece, not a second copy
    const docId = color === colorOfPhoto(product, product.image) ? String(product.id) : colorKey(product.id, color);
    // read fresh: several colours confirmed in one go (front then side) must see the pieces saved a moment ago
    const up = await loadShowcase(true).catch(() => uploaded);
    const cur = up[docId] || {};
    if (view === 'side' && !cur.image) throw new Error(`Make the ${color} front photo first, then its side.`);
    if (!cur.image && list.length >= max) throw new Error(`This rail is full (${max} pieces). Take one off first (×), then confirm again.`);
    if (docId === String(product.id)) {
      const old = view === 'side' ? cur.side : cur.image;
      const extra = [...(cur.extra || [])];
      if (old && old !== image && !extra.includes(old) && extra.length < 3) extra.push(old);
      await applyShowcaseChange(docId, view === 'side'
        ? { image: cur.image, side: image, hanger: cur.hanger !== false, extra, pin: Number(cur.pin) || 0 }
        : { image, side: cur.side || null, hanger: true, extra, pin: Number(cur.pin) || (cur.image ? 0 : list.length + 1) }, by);
    } else {
      await saveColourPiece(product.id, color, view, image, up, by, { mainHangs: !!(up[String(product.id)] || {}).image, pin: list.length + 1 });
    }
    await reload();
    setNotice(`Saved as the ${color} piece ✓`);
  };
  useEffect(() => { setNotice(''); }, [edit && edit.product && edit.product.id, edit && edit.color]);
  // a photo dragged from the box onto a colour button: it becomes that colour's front (the old one goes to its More photos)
  const moveToColor = async (product, color, src) => {
    if (!src || !/^data:image\/(png|webp);base64,/.test(src)) { alert('Only a background-free photo (FRONT / SIDE / More) can be moved to a colour.'); return; }
    setBusy(true);
    try { await saveForColor(product, color, 'front', src); } catch (e) { alert(e.message); }
    setBusy(false);
  };
  const savePhoto = async () => {
    const { product, value, adding, color } = edit;
    if (!value) { setEdit(null); return; }
    const docId = color ? colorKey(product.id, color) : String(product.id);
    const isNew = !(uploaded[docId] || {}).image;
    if ((adding || (color && isNew)) && value.image && list.length >= max) { alert(`This rail is full (${max} pieces). Take one off first (×).`); return; }
    if (color && isNew && value.image && !colourRoom(product.id, color, uploaded, !!(uploaded[String(product.id)] || {}).image)) { alert(colourFullMsg); return; }
    setBusy(true);
    try {
      const pin = Number(value.pin) || Number((uploaded[docId] || {}).pin) || (adding || (color && isNew) ? list.length + 1 : 0);
      await applyShowcaseChange(docId, value.image ? { ...value, pin } : value, by);
      await reload();
      setEdit(null);
    } catch (e) { alert(e.message); }
    setBusy(false);
  };

  const card = `rounded-lg border p-5 sm:p-6 space-y-4 ${isDarkMode ? 'bg-[#161616] border-gray-800' : 'bg-white border-gray-200 shadow-sm'}`;
  const tile = isDarkMode ? 'bg-[#1d1d1d] border-gray-800' : 'bg-white border-gray-200';
  const iconBtn = `h-9 w-9 shrink-0 rounded border flex items-center justify-center disabled:opacity-30 ${isDarkMode ? 'border-gray-700' : 'border-gray-300'}`;
  const price = (p) => (formatPrice ? formatPrice(p.price) : `৳${p.price}`);
  // picker like the Character Look: collection (Men's / Winter …), then its categories; typing searches them all
  const genders = [...new Set(candidates.map((p) => p.gender).filter(Boolean))];
  const gender = genders.includes(pickGender) ? pickGender : (genders[0] || '');
  const inGender = candidates.filter((p) => !gender || p.gender === gender);
  const cats = [...new Set(inGender.map((p) => p.category).filter(Boolean))];
  const term = q.trim().toLowerCase();
  const shown = term ? candidates.filter((p) => `${p.name} ${p.category} ${p.gender}`.toLowerCase().includes(term))
    : inGender.filter((p) => !pickCat || p.category === pickCat);
  const GENDER_LABEL = { Men: "Men's", Women: "Women's" };

  return (
    <div className="space-y-5">
      <div className={card}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex-1 min-w-[16rem]">
            <h3 className="text-lg font-bold">{only ? 'Shoes wheel' : 'Shop Hanger Look'}</h3>
            {only ? <p className="text-xs text-gray-500 mt-1">The shoes on the home page wheel, in the order customers see them. Drag a card (or ‹ ›) to change its place, ✎ Photo changes the shoe photo (Remove background / Flip), × takes it off the wheel (+ Add piece brings it back). Out-of-stock shoes leave by themselves.</p> : <p className="text-xs text-gray-500 mt-1">The pieces hanging on the home page rails, in the order customers see them. Drag a card (or ‹ ›) to change its place, ✎ makes or changes its hanger photo (✨ AI or upload), × takes it off the rail (+ Add piece brings it back). Out-of-stock pieces leave the rail by themselves and come back when stock is in.</p>}
          </div>
          {uploaded && (
            <div className="flex flex-col items-end gap-2">
              <button type="button" disabled={busy} onClick={() => setPicking((x) => !x)}
                className="px-4 py-2 rounded bg-[#D4AF37] text-black text-xs font-bold uppercase flex items-center gap-1.5 disabled:opacity-50"><Plus size={14} /> Add piece</button>
              {tab === 'Bags' && (() => {
                const on = bagSideOn(uploaded);
                return (
                  <>
                  <button type="button" role="switch" aria-checked={on} disabled={busy} onClick={() => toggleBagSide(!on)}
                    title={on ? 'Bags with a side photo hang side-on and turn to the front on hover' : 'Every bag hangs showing its front'}
                    className="flex items-center gap-2 text-xs font-semibold disabled:opacity-50">
                    <span className={isDarkMode ? 'text-gray-300' : 'text-gray-700'}>Side view</span>
                    <span className={`relative inline-block h-5 w-9 rounded-full transition-colors ${on ? 'bg-[#D4AF37]' : isDarkMode ? 'bg-gray-600' : 'bg-gray-300'}`}>
                      <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? 'left-[18px]' : 'left-0.5'}`} />
                    </span>
                    <span className="text-gray-500 w-10 text-left">{on ? 'ON' : 'OFF'}</span>
                  </button>
                  {sideMsg && <span className="text-[11px] font-semibold text-green-600">{sideMsg}</span>}
                  <span className="text-[11px] text-gray-500 max-w-[14rem] text-right">{on ? 'Bags with a side photo hang side-on and turn to the front on hover.' : 'Every bag hangs showing its front.'}</span>
                  </>
                );
              })()}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!only && TABS.map((t) => (
            <button key={t.key} type="button" onClick={() => setTab(t.key)}
              className={`px-4 py-2 rounded text-xs font-bold uppercase border ${tab === t.key ? 'bg-[#D4AF37] text-black border-[#D4AF37]' : isDarkMode ? 'border-gray-700 text-gray-300' : 'border-gray-300 text-gray-700'}`}>
              {t.label}
            </button>
          ))}
          {uploaded && <span className="text-xs text-gray-500 ml-1">{list.length}{Number.isFinite(max) ? ` / ${max}` : ''} on the {only ? 'wheel' : 'rail'}{list.length < 3 ? ' · a rail needs at least 3 pieces to show' : ''}</span>}
          {uploaded && !only && RAIL_LIMIT_DOC[tab] && (
            <span className="ml-auto inline-flex items-center gap-2 text-xs">
              <label className="font-semibold text-gray-500" htmlFor="rail-limit">Limit</label>
              <input id="rail-limit" type="number" min="0" max="999" inputMode="numeric" value={limitText} placeholder="No limit"
                onChange={(e) => setLimitText(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveLimit(); } }}
                className={`w-24 rounded border px-2 py-1.5 text-sm ${isDarkMode ? 'bg-[#111] border-gray-700 text-white' : 'border-gray-300'}`} />
              <button type="button" onClick={saveLimit} disabled={busy || String(Number.isFinite(max) ? max : '') === String(Number(limitText) || '')}
                className="rounded bg-[#D4AF37] px-3 py-1.5 font-bold text-black disabled:opacity-40">Save</button>
              <span className="text-gray-500">{Number.isFinite(max) ? `first ${max} show` : 'all show'}</span>
            </span>
          )}
          {busy && <span className="text-xs text-gray-500">Saving…</span>}
        </div>

        {picking && (
          <div className={`rounded-lg border p-3 space-y-3 ${tile}`}>
            <div className="flex items-center gap-2">
              <Search size={14} className="text-gray-400" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Or search every product of this rail…"
                className={`flex-1 bg-transparent text-sm outline-none ${isDarkMode ? 'text-white' : 'text-gray-900'}`} />
              <button type="button" onClick={() => setPicking(false)} className="text-gray-500"><X size={16} /></button>
            </div>
            {/* the rail to add to (same as the tabs above; the box stays open when you switch) */}
            <div className="flex flex-wrap gap-1.5">
              {!only && TABS.map((t) => (
                <button key={t.key} type="button" onClick={() => setTab(t.key)}
                  className={`px-4 py-1.5 rounded-lg border text-xs font-bold uppercase ${tab === t.key ? 'bg-[#D4AF37] text-black border-[#D4AF37]' : 'border-gray-400 hover:border-[#D4AF37]'}`}>{t.label}</button>
              ))}
            </div>
            {genders.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {genders.map((g) => (
                  <button key={g} type="button" onClick={() => { setPickGender(g); setPickCat(''); setQ(''); }}
                    className={`px-3 py-1 rounded-full border text-[11px] font-bold ${gender === g && !term ? 'bg-[#D4AF37] text-black border-[#D4AF37]' : 'border-gray-400 hover:border-[#D4AF37]'}`}>{GENDER_LABEL[g] || g}</button>
                ))}
              </div>
            )}
            {!term && cats.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {['', ...cats].map((c) => (
                  <button key={c || 'all'} type="button" onClick={() => setPickCat(c)}
                    className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold ${pickCat === c ? 'bg-black text-white border-black dark:bg-white dark:text-black dark:border-white' : 'border-gray-300 dark:border-gray-700'}`}>{c || 'All'}</button>
                ))}
              </div>
            )}
            {tab !== 'Bags' && cutouts && <p className="text-[11px] text-gray-500">A piece without a hanger photo opens the photo maker first; it goes on the rail after you save the photo.</p>}
            <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2 max-h-[460px] overflow-y-auto">
              {shown.slice(0, 150).map((p) => { const at = placeOf[String(p.id)]; return (
                <button key={p.id} type="button" disabled={busy} onClick={() => (at ? setEdit({ product: p, value: null, color: null }) : add(p))} title={at ? `On the rail (place ${at}) · click to edit its hanger photo` : p.name}
                  className={`relative text-left rounded-lg border overflow-hidden ${at ? 'border-[#D4AF37] ring-2 ring-[#D4AF37]' : `hover:border-[#D4AF37] ${isDarkMode ? 'border-gray-800' : 'border-gray-200'}`}`}>
                  {at && <span className="absolute top-1 left-1 z-10 h-6 min-w-6 px-1 rounded-full bg-[#D4AF37] text-black text-xs font-bold flex items-center justify-center">{at}</span>}
                  <div className="aspect-square bg-gray-100">{p.image && <Img src={p.image} w={200} alt="" loading="lazy" className="h-full w-full object-cover" />}</div>
                  <span className="block p-1.5">
                    <span className="block text-[11px] font-semibold leading-tight line-clamp-2">{p.name}</span>
                    <span className="block text-[11px] text-gray-500">{price(p)}</span>
                    {at ? <span className="block text-[10px] text-[#B8921F] font-semibold">✓ On the rail · ✎ Edit photo</span>
                      : (uploaded[String(p.id)] || {}).image && <span className="block text-[10px] text-gray-500 font-semibold">Has hanger photo</span>}
                  </span>
                </button>
              ); })}
              {shown.length === 0 && <p className="col-span-full text-xs text-gray-500">No other in-stock product for this rail.</p>}
            </div>
          </div>
        )}

        {!uploaded ? <p className="text-sm text-gray-500">Loading…</p> : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {list.map((p, i) => (
                <div key={keyOf(p)} draggable={!busy}
                  onDragStart={(e) => { setDrag(i); e.dataTransfer.effectAllowed = 'move'; }}
                  onDragOver={(e) => { e.preventDefault(); if (over !== i) setOver(i); }}
                  onDragLeave={() => setOver((o) => (o === i ? null : o))}
                  onDrop={(e) => { e.preventDefault(); if (drag != null) move(drag, i); setDrag(null); setOver(null); }}
                  onDragEnd={() => { setDrag(null); setOver(null); }}
                  className={`rounded-lg border p-2.5 space-y-2 cursor-grab ${tile} ${drag === i ? 'opacity-40' : ''} ${over === i && drag !== i ? 'ring-2 ring-[#D4AF37]' : ''}`}>
                  <div className={`relative ${tab === 'Shoes' ? 'aspect-[4/3]' : 'aspect-[3/4]'} rounded overflow-hidden flex items-center justify-center`} style={CHECKER}>
                    {(p.cutout || p.image) && <Img src={p.cutout || p.image} w={400} alt={p.name} draggable={false} className={`h-full w-full ${p.cutout ? 'object-contain p-2' : 'object-cover'}`} />}
                    <span className="absolute left-2 top-2 h-7 min-w-7 px-1.5 rounded-full bg-black/75 text-white text-xs font-bold flex items-center justify-center">{i + 1}</span>
                    <GripVertical size={18} className="absolute right-2 top-2 text-gray-500" />
                    {(tab === 'Bags' || cutouts) && !p.cutout && <span className="absolute bottom-2 left-2 right-2 text-center text-[10px] font-bold bg-amber-400 text-black rounded px-1 py-0.5">{tab === 'Shoes' ? 'No photo' : 'No hanger photo'}</span>}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate" title={p.name}>{p.pieceKey && p.cutoutColor && <span className="mr-1 rounded bg-[#D4AF37]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#9A7A1A] dark:text-[#D4AF37]">{p.cutoutColor}</span>}{p.name}</p>
                    <p className="text-xs text-gray-500 truncate">{p.category} · {price(p)} · stock {totalStock(p)}</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button type="button" title="Move left" disabled={busy || i === 0} onClick={() => move(i, i - 1)} className={iconBtn}><ChevronLeft size={16} /></button>
                    <button type="button" title="Move right" disabled={busy || i === list.length - 1} onClick={() => move(i, i + 1)} className={iconBtn}><ChevronRight size={16} /></button>
                    {(
                      <button type="button" title="Hanger photo" disabled={busy} onClick={() => setEdit({ product: p, value: null, color: p.pieceKey ? p.cutoutColor : null })}
                        className={`flex-1 h-9 rounded border text-xs font-bold flex items-center justify-center gap-1 disabled:opacity-30 ${isDarkMode ? 'border-gray-700' : 'border-gray-300'}`}><Pencil size={13} /> Photo</button>
                    )}
                    <button type="button" title="Take off the rail" disabled={busy} onClick={() => toggleOff(p, true)}
                      className={`${iconBtn} border-red-300 text-red-500 hover:bg-red-500/10`}><X size={16} /></button>
                  </div>
                </div>
              ))}
            </div>
            {list.length === 0 && <p className="text-sm text-gray-500">Nothing on this rail yet.</p>}

          </>
        )}
      </div>

      {edit && (
        <div className="fixed inset-0 z-[150] bg-black/60 flex items-start justify-center overflow-y-auto p-4" onClick={() => !busy && setEdit(null)}>
          <div onClick={(e) => e.stopPropagation()} className={`w-full max-w-3xl my-8 rounded-lg p-5 space-y-4 ${isDarkMode ? 'bg-[#161616] text-white' : 'bg-white text-gray-900'}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h4 className="font-bold">{tab === 'Shoes' ? (edit.adding ? 'Add to the wheel: shoe photo' : 'Shoe photo') : edit.adding ? 'Add to the rail: hanger photo' : 'Hanger photo'}{edit.color ? ` · ${edit.color}` : ''}</h4>
                <p className="text-xs text-gray-500 truncate">{edit.product.name}</p>
              </div>
              <button type="button" disabled={busy} onClick={() => setEdit(null)} className="text-gray-500"><X size={18} /></button>
            </div>
            {tab !== 'Shoes' && productColors(edit.product).length > 1 && (
              <div className="space-y-1.5">
                <p className="text-xs text-gray-500">Each colour can hang as its own piece: pick a colour, make its photo, Save. Main = the product&apos;s own piece. A photo made on the wrong one: drag it onto its colour button to move it there.</p>
                <div className="flex flex-wrap gap-1.5">
                  {[null, ...productColors(edit.product)].map((c) => {
                    const has = !!(uploaded[c ? colorKey(edit.product.id, c) : String(edit.product.id)] || {}).image;
                    const on = (edit.color || null) === c;
                    return (
                      <button key={c || 'main'} type="button" disabled={busy || (!!edit.value && !on)} title={edit.value && !on ? 'Save or cancel this photo first' : c && !on ? `Drop a photo here to make it the ${c} piece` : ''}
                        onDragOver={c && !on ? (e) => { if (e.dataTransfer.types.includes('text/x-showcase-src')) e.preventDefault(); } : undefined}
                        onDrop={c && !on ? (e) => { e.preventDefault(); moveToColor(edit.product, c, e.dataTransfer.getData('text/x-showcase-src')); } : undefined}
                        onClick={() => setEdit((x) => ({ ...x, color: c, value: null }))}
                        className={`px-3 py-1 rounded-full border text-xs font-semibold disabled:opacity-40 ${on ? 'bg-black text-white border-black dark:bg-white dark:text-black' : 'border-gray-300 dark:border-gray-700'}`}>
                        {c || 'Main'}{has ? ' ✓' : ''}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <ShowcasePhotoField key={edit.color || 'main'} productId={edit.color ? colorKey(edit.product.id, edit.color) : String(edit.product.id)} value={edit.value} isDarkMode={isDarkMode}
              kind={aiKind(edit.product, tab === 'Shoes')} sources={photosFor(edit.product, edit.color)} sourceNames={namesOf(edit.product)}
              onChange={(v) => setEdit((x) => ({ ...x, value: v }))}
              color={edit.color || colorOfPhoto(edit.product, edit.product.image) || null}
              onAiForColor={tab === 'Shoes' ? null : edit.color || (uploaded[String(edit.product.id)] || {}).image ? (c, view, image) => saveForColor(edit.product, c, view, image) : null} />
            {notice && <p className="text-xs font-semibold text-green-600">{notice}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" disabled={busy} onClick={() => setEdit(null)} className={`px-4 py-2 rounded border text-xs font-bold ${isDarkMode ? 'border-gray-700' : 'border-gray-300'}`}>Cancel</button>
              <button type="button" disabled={busy || !edit.value || (edit.adding && !edit.value.image)} onClick={savePhoto}
                className="px-5 py-2 rounded bg-[#D4AF37] text-black text-xs font-bold uppercase disabled:opacity-50">{busy ? 'Saving…' : 'Save'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
