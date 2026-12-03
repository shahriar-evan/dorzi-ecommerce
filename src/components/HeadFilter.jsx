import React from 'react';
import { ChevronDown } from 'lucide-react';

// A filter button for a table header (Admin → Products "Category" / "Added by", My Products "Category").
// Click → a panel of buttons; groups = [{ head?: { key, label, n }, items: [{ key, label, n }] }].
// The panel is position: fixed so the table's scroll box never cuts it off.
export default function HeadFilter({ label, current, groups, value, onPick, isDarkMode, align = 'left' }) {
  const [box, setBox] = React.useState(null);
  const btn = React.useRef(null);
  const panel = React.useRef(null);
  React.useEffect(() => {
    if (!box) return undefined;
    const close = (e) => { if (!panel.current?.contains(e.target) && !btn.current?.contains(e.target)) setBox(null); };
    const shut = () => setBox(null);
    document.addEventListener('mousedown', close);
    window.addEventListener('scroll', shut, true);
    window.addEventListener('resize', shut);
    return () => { document.removeEventListener('mousedown', close); window.removeEventListener('scroll', shut, true); window.removeEventListener('resize', shut); };
  }, [box]);
  const open = () => {
    if (box) { setBox(null); return; }
    const r = btn.current.getBoundingClientRect();
    const w = Math.min(420, window.innerWidth - 16);
    const left = align === 'right' ? Math.max(8, r.right - w) : Math.min(r.left, window.innerWidth - w - 8);
    setBox({ top: r.bottom + 6, left, w });
  };
  const pick = (k) => { onPick(k); setBox(null); };
  const chip = (on) => `px-3 py-1.5 rounded-full text-xs font-semibold border normal-case tracking-normal transition ${on ? 'bg-[#D4AF37] text-black border-[#D4AF37]' : isDarkMode ? 'border-gray-700 text-gray-300 hover:border-[#D4AF37]' : 'border-gray-300 text-gray-700 hover:border-[#D4AF37]'}`;
  const filtered = !!current;
  return (
    <>
      <button ref={btn} type="button" onClick={open}
        className={`inline-flex items-center gap-1 whitespace-nowrap uppercase tracking-wider font-bold rounded px-2 py-1 -mx-2 ${filtered ? 'bg-[#D4AF37] text-black' : 'hover:text-[#D4AF37]'}`}>
        {label}{filtered && <span className="normal-case tracking-normal font-semibold">: {current}</span>}
        <ChevronDown size={14} className={box ? 'rotate-180' : ''} />
      </button>
      {box && (
        <div ref={panel} style={{ position: 'fixed', top: box.top, left: box.left, width: box.w, zIndex: 60 }}
          className={`max-h-[60vh] overflow-y-auto rounded-lg border p-3 shadow-xl space-y-3 text-left ${isDarkMode ? 'bg-[#181818] border-gray-700' : 'bg-white border-gray-200'}`}>
          {groups.map((g, i) => (
            <div key={g.head ? g.head.key : `g${i}`} className="space-y-1.5">
              {g.head && (
                <button type="button" onClick={() => pick(g.head.key)} className={chip(value === g.head.key)}>
                  {g.head.label} {g.head.n != null && <span className="opacity-70">({g.head.n})</span>}
                </button>
              )}
              {g.items.length > 0 && (
                <div className={`flex flex-wrap gap-1.5 ${g.head ? 'pl-3 border-l-2 border-[#D4AF37]/40' : ''}`}>
                  {g.items.map((o) => (
                    <button key={o.key} type="button" onClick={() => pick(o.key)} className={chip(value === o.key)}>
                      {o.label} {o.n != null && <span className="opacity-70">({o.n})</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// Category groups for HeadFilter from a product list: All, then each collection (Men …) with its categories.
// Keys: '' = all, 'g:<collection>' = whole collection, 'c:<collection>|<category>' = one category.
export function categoryGroups(list) {
  const map = new Map();
  list.forEach((p) => {
    const g = p.gender || 'Other';
    const c = p.category || 'Other';
    if (!map.has(g)) map.set(g, new Map());
    map.get(g).set(c, (map.get(g).get(c) || 0) + 1);
  });
  const groups = [{ items: [{ key: '', label: 'All', n: list.length }] }];
  [...map.keys()].sort().forEach((g) => {
    const cats = map.get(g);
    const n = [...cats.values()].reduce((a, b) => a + b, 0);
    const items = cats.size > 1 || ![...cats.keys()].includes(g)
      ? [...cats.keys()].sort().map((c) => ({ key: `c:${g}|${c}`, label: c, n: cats.get(c) })) : [];
    groups.push({ head: { key: `g:${g}`, label: g, n }, items });
  });
  return groups;
}

export function matchCategory(p, key) {
  if (!key) return true;
  const g = p.gender || 'Other';
  if (key.startsWith('g:')) return g === key.slice(2);
  const [kg, kc] = key.slice(2).split('|');
  return g === kg && (p.category || 'Other') === kc;
}

export const categoryLabel = (key) => (!key ? '' : key.startsWith('g:') ? key.slice(2) : key.slice(2).replace('|', ' / '));
