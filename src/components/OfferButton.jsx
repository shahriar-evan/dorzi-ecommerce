// "Today's Offer" in the header (Evan 17 Dec 2026): shown when the main store (or a Pro / Premium shop) has landing pages
// that are ON and in stock. One page = straight to it; more = a small list (photo, headline, price) to pick from.
import React, { useEffect, useRef, useState } from 'react';
import { Flame } from 'lucide-react';
import Img from './Img';

const taka = (n) => `৳${Math.round(n).toLocaleString('en-IN')}`;

export default function OfferButton({ offers = [], isDarkMode = false, compact = false, hang = false }) {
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
  // hang: a tag on a string below the header's cart, over the cover photo, swinging gently (Evan 17 Dec 2026)
  const maxOff = Math.max(0, ...offers.map((o) => o.off || 0));
  if (hang) {
    return (
      <div ref={ref} className="absolute right-1.5 sm:right-auto sm:left-1/2 top-full sm:-translate-x-1/2 z-30 flex flex-col items-center">
        <div className="dorzi-offer-swing flex flex-col items-center drop-shadow-[0_10px_14px_rgba(185,28,28,.35)]">
          {/* gold thread (a tailor's thread, Dorzi) from a pin under the cart */}
          <span className="w-2 h-2 rounded-full bg-[#D4AF37] ring-2 ring-white" aria-hidden="true" />
          <span className="w-[2px] h-5 sm:h-7 bg-gradient-to-b from-[#D4AF37] to-[#B8921F]" aria-hidden="true" />
          {/* price-tag shape: pointed top with a brass eyelet, stitched edge, the best discount in big */}
          <button type="button" onClick={click} aria-label="Today's offer"
            style={{ clipPath: 'polygon(50% 0, 100% 16%, 100% 100%, 0 100%, 0 16%)' }}
            className="relative w-[78px] sm:w-[112px] pt-5 sm:pt-7 pb-2 sm:pb-3 px-1.5 sm:px-2 text-white text-center leading-none bg-gradient-to-br from-[#F43F5E] via-[#DC2626] to-[#B91C1C] hover:brightness-110 transition">
            <span className="absolute top-2 sm:top-2.5 left-1/2 -translate-x-1/2 w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-white ring-2 ring-[#D4AF37]" aria-hidden="true" />
            <span className="absolute inset-x-1 sm:inset-x-1.5 bottom-1 sm:bottom-1.5 top-[18%] border border-dashed border-white/60 rounded-sm pointer-events-none" aria-hidden="true" />
            <span className="relative flex items-center justify-center gap-0.5 text-[7px] sm:text-[10px] font-bold tracking-[0.12em] text-[#FDE68A]">
              <Flame size={10} className="sm:w-3.5 sm:h-3.5 animate-pulse" /> TODAY'S OFFER
            </span>
            {maxOff > 0 ? (
              <span className="relative block mt-1 sm:mt-1.5">
                <span className="block text-[7px] sm:text-[9px] font-semibold tracking-widest opacity-90">UP TO</span>
                <span className="block text-xl sm:text-3xl font-black tracking-tight">{maxOff}%</span>
                <span className="block text-[9px] sm:text-xs font-extrabold tracking-[0.2em]">OFF</span>
              </span>
            ) : (
              <span className="relative block mt-1.5 text-base sm:text-2xl font-black tracking-wider">SALE</span>
            )}
            <span className="relative inline-block mt-1.5 sm:mt-2 px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-white text-[#B91C1C] text-[7px] sm:text-[10px] font-extrabold tracking-wider whitespace-nowrap">SHOP NOW<span className="hidden sm:inline"> →</span></span>
          </button>
        </div>
      {open && (
        <div className={`absolute right-0 top-full mt-2 w-80 max-w-[calc(100vw-2rem)] z-50 rounded-xl shadow-2xl border p-2 ${isDarkMode ? 'bg-[#181818] border-gray-800 text-white' : 'bg-white border-gray-200 text-gray-900'}`}>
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
