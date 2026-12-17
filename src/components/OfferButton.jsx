// "Today's Offer" in the header (Evan 17 Dec 2026): shown when the main store (or a Pro / Premium shop) has landing pages
// that are ON and in stock. One page = straight to it; more = a small list (photo, headline, price) to pick from.
import React, { useEffect, useRef, useState } from 'react';
import { Flame } from 'lucide-react';
import Img from './Img';

const taka = (n) => `৳${Math.round(n).toLocaleString('en-IN')}`;

export default function OfferButton({ offers = [], isDarkMode = false, compact = false }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  if (!offers.length) return null;
  const go = (o) => { window.location.href = o.href; };
  const click = () => (offers.length === 1 ? go(offers[0]) : setOpen((v) => !v));
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={click}
        className={`relative inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-full font-bold text-white bg-gradient-to-r from-[#DC2626] to-[#F97316] shadow-md hover:brightness-110 transition ${compact ? 'px-2.5 py-1 text-[11px]' : 'px-4 py-1.5 text-xs tracking-wider'}`}>
        <span className="absolute inset-0 rounded-full bg-[#F97316] opacity-40 animate-ping" aria-hidden="true" />
        <Flame size={compact ? 13 : 15} className="relative" />
        <span className="relative">{compact ? 'OFFER' : "TODAY'S OFFER"}</span>
      </button>
      {open && (
        <div className={`absolute right-0 xl:left-1/2 xl:-translate-x-1/2 xl:right-auto top-full mt-3 w-80 max-w-[calc(100vw-2rem)] z-50 rounded-xl shadow-2xl border p-2 ${isDarkMode ? 'bg-[#181818] border-gray-800 text-white' : 'bg-white border-gray-200 text-gray-900'}`}>
          <p className="px-2 pt-1 pb-2 text-xs font-bold uppercase tracking-wider text-[#DC2626]">🔥 Today's offers</p>
          {offers.map((o) => (
            <button key={o.slug} type="button" onClick={() => go(o)} className={`w-full flex items-center gap-3 p-2 rounded-lg text-left ${isDarkMode ? 'hover:bg-white/5' : 'hover:bg-gray-50'}`}>
              <Img src={o.image} w={64} alt="" className="w-12 h-14 rounded object-cover shrink-0" />
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-semibold leading-tight line-clamp-2">{o.headline}</span>
                <span className="block text-sm mt-0.5"><b>{taka(o.price)}</b>{o.old > o.price && <span className="text-gray-400 line-through text-xs ml-1.5">{taka(o.old)}</span>}{o.off > 0 && <span className="text-[#DC2626] text-xs font-bold ml-1.5">-{o.off}%</span>}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
