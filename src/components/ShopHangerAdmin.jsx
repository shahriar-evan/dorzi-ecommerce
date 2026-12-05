import React, { useEffect, useMemo, useState } from 'react';
import Img from './Img';
import { GripVertical, X, Plus, ArrowUp, ArrowDown } from 'lucide-react';
import { collectionRailItems, railHiddenItems } from './HomeShowcase';
import { loadShowcase, setRailPins, setRailOff } from '../showcaseStore';
import { totalStock } from '../data/catalog';

// Admin → Shop Hanger Look (Owner / Manager): the pieces hanging on the home page rails (Men's / Women's Collection,
// Bags). Drag to change the order (saved as showcase/{id}.pin 1..N), × removes a piece from the rail (showcase off),
// Add back brings it again. Out-of-stock pieces leave the rail by themselves and come back when stock is in.
const TABS = [
  { key: 'Men', label: "Men's" },
  { key: 'Women', label: "Women's" },
  { key: 'Bags', label: 'Bags' },
];

export default function ShopHangerAdmin({ products, isDarkMode, formatPrice, staff }) {
  const [tab, setTab] = useState('Men');
  const [uploaded, setUploaded] = useState(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(null); // index being dragged
  const [over, setOver] = useState(null);
  const [order, setOrder] = useState(null); // ids while dragging / saving

  const reload = () => loadShowcase(true).then(setUploaded).catch(() => setUploaded((x) => x || {}));
  useEffect(() => { reload(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const items = useMemo(() => (uploaded ? collectionRailItems(products, tab, null, uploaded) : []), [products, tab, uploaded]);
  const hidden = useMemo(() => (uploaded ? railHiddenItems(products, tab, uploaded) : []), [products, tab, uploaded]);
  useEffect(() => { setOrder(null); }, [items]);
  const list = order ? order.map((id) => items.find((p) => String(p.id) === id)).filter(Boolean) : items;
  const by = staff && (staff.email || staff.name) ? (staff.email || staff.name) : '';

  const saveOrder = async (ids) => {
    setOrder(ids);
    const pins = {};
    ids.forEach((id, i) => {
      const now = Number((uploaded[id] || {}).pin) || 0;
      if (now !== i + 1) pins[id] = i + 1;
    });
    if (!Object.keys(pins).length) return;
    setBusy(true);
    try { await setRailPins(pins, by); await reload(); } catch (e) { alert(e.message); setOrder(null); }
    setBusy(false);
  };
  const move = (from, to) => {
    if (to < 0 || to >= list.length || from === to) return;
    const ids = list.map((p) => String(p.id));
    const [x] = ids.splice(from, 1);
    ids.splice(to, 0, x);
    saveOrder(ids);
  };
  const toggleOff = async (p, off) => {
    setBusy(true);
    try { await setRailOff(p.id, off, by); await reload(); } catch (e) { alert(e.message); }
    setBusy(false);
  };

  const card = `rounded-lg border p-5 sm:p-6 space-y-4 ${isDarkMode ? 'bg-[#161616] border-gray-800' : 'bg-white border-gray-200 shadow-sm'}`;
  const row = isDarkMode ? 'bg-[#1d1d1d] border-gray-800' : 'bg-white border-gray-200';
  const pic = (p) => p.cutout || p.image;

  return (
    <div className="space-y-5">
      <div className={card}>
        <div>
          <h3 className="text-lg font-bold">Shop Hanger Look</h3>
          <p className="text-xs text-gray-500 mt-1">The pieces hanging on the home page rails, in the order customers see them. Drag a piece (or use the arrows) to change its place, × takes it off the rail. Out-of-stock pieces leave the rail by themselves and come back when stock is in. To change a piece&apos;s hanger photo: Edit Product → Home page photo.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {TABS.map((t) => (
            <button key={t.key} type="button" onClick={() => setTab(t.key)}
              className={`px-4 py-2 rounded text-xs font-bold uppercase border ${tab === t.key ? 'bg-[#D4AF37] text-black border-[#D4AF37]' : isDarkMode ? 'border-gray-700 text-gray-300' : 'border-gray-300 text-gray-700'}`}>
              {t.label}
            </button>
          ))}
          {busy && <span className="self-center text-xs text-gray-500">Saving…</span>}
        </div>

        {!uploaded ? <p className="text-sm text-gray-500">Loading…</p> : (
          <>
            <p className="text-xs text-gray-500">{list.length} on the rail{list.length < 3 ? ' · a rail needs at least 3 pieces to show' : ''}</p>
            <ol className="space-y-2">
              {list.map((p, i) => (
                <li key={p.id} draggable={!busy}
                  onDragStart={(e) => { setDrag(i); e.dataTransfer.effectAllowed = 'move'; }}
                  onDragOver={(e) => { e.preventDefault(); if (over !== i) setOver(i); }}
                  onDragLeave={() => setOver((o) => (o === i ? null : o))}
                  onDrop={(e) => { e.preventDefault(); if (drag != null) move(drag, i); setDrag(null); setOver(null); }}
                  onDragEnd={() => { setDrag(null); setOver(null); }}
                  className={`flex items-center gap-3 rounded border p-2 ${row} ${drag === i ? 'opacity-40' : ''} ${over === i && drag !== i ? 'ring-2 ring-[#D4AF37]' : ''}`}>
                  <GripVertical size={18} className="text-gray-400 cursor-grab shrink-0" />
                  <span className="w-6 text-center text-xs font-bold text-gray-500 shrink-0">{i + 1}</span>
                  <div className={`h-16 w-14 shrink-0 rounded overflow-hidden ${isDarkMode ? 'bg-[#2a2a2a]' : 'bg-gray-100'}`}>
                    {pic(p) && <Img src={pic(p)} w={120} alt="" draggable={false} className="h-full w-full object-contain" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold truncate">{p.name}</p>
                    <p className="text-xs text-gray-500">{p.category} · {formatPrice ? formatPrice(p.price) : `৳${p.price}`} · stock {totalStock(p)}{p.cutout ? '' : ' · no hanger photo'}</p>
                  </div>
                  <button type="button" title="Up" disabled={busy || i === 0} onClick={() => move(i, i - 1)} className="p-1.5 rounded text-gray-500 disabled:opacity-30"><ArrowUp size={16} /></button>
                  <button type="button" title="Down" disabled={busy || i === list.length - 1} onClick={() => move(i, i + 1)} className="p-1.5 rounded text-gray-500 disabled:opacity-30"><ArrowDown size={16} /></button>
                  <button type="button" title="Remove from the rail" disabled={busy} onClick={() => toggleOff(p, true)} className="p-1.5 rounded text-red-500 hover:bg-red-500/10 disabled:opacity-30"><X size={16} /></button>
                </li>
              ))}
            </ol>
            {list.length === 0 && <p className="text-sm text-gray-500">Nothing on this rail yet.</p>}

            {hidden.length > 0 && (
              <div className="pt-2 space-y-2">
                <p className="text-xs font-bold uppercase text-gray-500">Removed from the rail ({hidden.length})</p>
                {hidden.map((p) => (
                  <div key={p.id} className={`flex items-center gap-3 rounded border p-2 opacity-80 ${row}`}>
                    <div className={`h-12 w-10 shrink-0 rounded overflow-hidden ${isDarkMode ? 'bg-[#2a2a2a]' : 'bg-gray-100'}`}>
                      {((uploaded[String(p.id)] || {}).image || p.image) && <Img src={(uploaded[String(p.id)] || {}).image || p.image} w={100} alt="" className="h-full w-full object-contain" />}
                    </div>
                    <p className="text-sm truncate flex-1 min-w-0">{p.name}</p>
                    <button type="button" disabled={busy} onClick={() => toggleOff(p, false)} className="px-3 py-1.5 rounded border border-[#D4AF37] text-[#9A7A1A] dark:text-[#D4AF37] text-xs font-bold flex items-center gap-1 disabled:opacity-50"><Plus size={14} /> Add back</button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
