import React, { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ChevronDown, Search } from 'lucide-react';

// A drop-down you can type in: tap it, type a few letters (English or বাংলা), pick from the short list.
// options: [{ value, label, sub?, keys? }]  (keys = extra words that also match, e.g. the Bangla name or an old spelling)
export default function SearchSelect({
  value, onChange, options, placeholder = 'Select', searchPlaceholder = 'Type to search', disabled = false,
  required = false, className = '', isDarkMode = false, emptyText = 'Nothing found',
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const wrapRef = useRef(null);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  const chosen = options.find((o) => o.value === value);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return options;
    const starts = [];
    const has = [];
    options.forEach((o) => {
      const words = [o.label, ...(o.keys || [])].map((w) => String(w).toLowerCase());
      if (words.some((w) => w.startsWith(t))) starts.push(o);
      else if (words.some((w) => w.includes(t))) has.push(o);
    });
    return [...starts, ...has];
  }, [q, options]);

  useEffect(() => { setHi(0); }, [q, open]);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('touchstart', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('touchstart', close); };
  }, [open]);
  useEffect(() => {
    const el = listRef.current && listRef.current.children[hi];
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }, [hi]);

  // focus inside the tap itself, so phones (iPhone too) open the keyboard at once
  const openIt = () => {
    if (disabled) return;
    flushSync(() => { setQ(''); setOpen(true); });
    if (inputRef.current) inputRef.current.focus();
  };
  const pick = (o) => { onChange(o.value); setOpen(false); setQ(''); };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, list.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (list[hi]) pick(list[hi]); }
    else if (e.key === 'Escape') { e.preventDefault(); setOpen(false); }
  };

  const panelBg = isDarkMode ? 'bg-[#121212] border-gray-700 text-white' : 'bg-white border-gray-300 text-black';
  return (
    <div ref={wrapRef} className="relative">
      {open ? (
        <div className={`${className} flex items-center gap-2 !border-[#D4AF37]`}>
          <Search size={15} className="shrink-0 text-gray-400" />
          <input
            ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey}
            placeholder={chosen ? chosen.label : searchPlaceholder} aria-label={searchPlaceholder}
            className="flex-1 min-w-0 bg-transparent outline-none text-sm" autoComplete="off"
          />
        </div>
      ) : (
        <button type="button" disabled={disabled} onClick={openIt} className={`${className} flex items-center justify-between text-left disabled:opacity-60`}>
          <span className={`truncate ${chosen ? '' : 'text-gray-500'}`}>{chosen ? chosen.label : placeholder}</span>
          <ChevronDown size={16} className="shrink-0 text-gray-400" />
        </button>
      )}
      {/* keeps the browser's "please fill this in" check working */}
      {required && (
        <input tabIndex={-1} aria-hidden="true" required value={value || ''} onChange={() => {}}
          onFocus={openIt} className="absolute left-1/2 bottom-0 w-px h-px opacity-0 pointer-events-none" />
      )}
      {open && (
        <ul ref={listRef} role="listbox" className={`absolute z-40 mt-1 w-full max-h-64 overflow-auto rounded border shadow-lg text-sm ${panelBg}`}>
          {list.length === 0 && <li className="px-3 py-2 text-gray-500">{emptyText}</li>}
          {list.map((o, i) => (
            <li
              key={o.value} role="option" aria-selected={o.value === value}
              onMouseDown={(e) => { e.preventDefault(); pick(o); }} onMouseEnter={() => setHi(i)}
              className={`px-3 py-2 cursor-pointer flex items-center justify-between gap-2 ${i === hi ? 'bg-[#D4AF37]/20' : ''} ${o.value === value ? 'font-semibold' : ''}`}
            >
              <span>{o.label}</span>
              {o.sub && <span className="text-xs text-gray-500">{o.sub}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
