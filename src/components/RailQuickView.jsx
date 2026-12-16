import React, { useEffect, useMemo, useRef, useState } from 'react';
import Img, { thumb } from './Img';
import { X, ArrowLeft, ArrowRight } from 'lucide-react';
import { hasSizeStock, hasColorStock, stockFor, stockForColor, stockForSize, totalStock, orderedSizes, productColors, colorOfPhoto, sizeFree, autoSize } from '../data/catalog';
import StockLabel from './StockLabel';
import PriceTag from './PriceTag';
import { WhatsAppIcon } from './WhatsAppButton';
import { waOrderLink, waProductLines } from '../whatsappOrder';

// Full-screen "look closer" view for the home showcase (HangerRail / ShoeOrbit).
// Add to cart uses the store's normal cart (drawer -> checkout -> payment).
const isBagP = (p) => !!p && p.category === 'Bags';

export default function RailQuickView({ items, index, setIndex, onClose, formatPrice, addToCart, openProduct }) {
  // opened product = a plain, bigger photo with no hanger / string (Evan, 5 Dec 2026); the rail itself still hangs
  const hanging = false;
  const p = items[index];
  const [size, setSize] = useState(null);
  const [color, setColor] = useState(null);
  const [photo, setPhoto] = useState(0);
  const swipe = useRef(null); // where a finger / mouse drag on the big photo started

  const colors = productColors(p);
  useEffect(() => { setSize(null); setColor(p && p.cutoutColor && colors.includes(p.cutoutColor) ? p.cutoutColor : (colors.length > 1 ? null : colors[0] || null)); setPhoto(0); }, [p && (p.pieceKey || p.id)]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') setIndex((index + 1) % items.length);
      if (e.key === 'ArrowLeft') setIndex((index - 1 + items.length) % items.length);
    };
    window.addEventListener('keydown', onKey);
    const old = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = old; };
  }, [index, items.length, onClose, setIndex]);

  // one fixed list (swiping never reshuffles it): the picture that was tapped on the rail (background-free) + its angles
  // first, then the main photo, each colour's photo (in the colour order), then the other photos
  const photos = useMemo(() => {
    if (!p) return [];
    const ci = p.colorImages || {};
    const list = [p.cutout, ...(p.cutout && isBagP(p) ? [p.cutoutSide] : []), ...(p.cutout ? (p.cutoutExtra || []) : []), p.image, ...colors.map((c) => ci[c]), ...(Array.isArray(p.images) ? p.images : [])];
    return [...new Set(list.filter(Boolean))].slice(0, 12);
  }, [p && (p.pieceKey || p.id)]); // eslint-disable-line react-hooks/exhaustive-deps

  // load every big photo as soon as the view opens, so changing photo is instant (they came one by one before)
  useEffect(() => { photos.forEach((u) => { const im = new Image(); im.decoding = 'async'; im.src = thumb(u, 700); }); }, [photos]);
  // trackpad / mouse-wheel sideways swipe on the big photo (a two-finger swipe on a Mac is a wheel event, not a drag)
  // a trackpad swipe arrives as many small sideways wheel steps: add them up, change once when they pass 50px,
  // then wait for that swipe to finish (no step for 250 ms) before the next one counts
  const wheel = useRef({ sum: 0, done: false, last: 0 });

  if (!p) return null;
  const isCut = (u) => !!u && (u === p.cutout || u === p.cutoutSide || (p.cutoutExtra || []).includes(u));
  // bags: no size buttons (one size); Front / Back (side) / More views of the hanging photo instead
  const bag = isBagP(p);
  const allSizes = Array.isArray(p.sizes) ? orderedSizes(p.sizes.filter(Boolean), p.gender) : [];
  const free = bag || sizeFree(p); // bags, Three Piece, Saree: no size buttons
  const sizes = free ? [] : allSizes;
  const views = bag && p.cutout ? [['Front', p.cutout], ['Back', p.cutoutSide || (p.cutoutExtra || [])[0]], ...(p.cutoutSide && (p.cutoutExtra || [])[0] ? [['More', p.cutoutExtra[0]]] : [])].filter(([, u]) => u) : [];
  const inStock = (s) => (hasSizeStock(p) ? stockFor(p, s, color) > 0 : true);
  const needSize = sizes.length > 0 && !size;
  const needColor = colors.length > 1 && !color;
  const soldOut = totalStock(p) <= 0;
  const add = (goCheckout) => {
    onClose();
    addToCart(p, color || undefined, size || (free && allSizes.length ? (hasSizeStock(p) ? autoSize(p, color) : allSizes[0]) : undefined), 1, goCheckout);
  };
  // tapping a colour's photo picks that colour (its photo then comes first); a general photo just shows
  const pickPhoto = (i) => {
    setPhoto(i);
    const c = colorOfPhoto(p, photos[i]);
    if (c && c !== color && colors.includes(c)) { setColor(c); setSize(null); }
  };
  // a colour button shows that colour's photo
  const pickColor = (c) => {
    setColor(c); setSize(null);
    const own = (p.colorImages || {})[c];
    const at = own && !(p.cutout && p.cutoutColor === c) ? photos.indexOf(own) : -1;
    setPhoto(at >= 0 ? at : 0);
  };
  // same stock line as the product cards / product page (follows the colour and size picked)
  const sized = hasSizeStock(p);
  const stockCount = hasColorStock(p)
    ? (sized ? (size ? stockFor(p, size, color) : (color ? stockForColor(p, color) : totalStock(p))) : stockFor(p, '', color))
    : (sized && size ? stockForSize(p, size) : totalStock(p));
  const btnText = soldOut ? 'Sold out' : needColor ? 'Select a colour' : needSize ? 'Select a size' : 'Add to cart';
  const blocked = soldOut || needSize || needColor;

  return (
    <div className="fixed inset-0 z-[65] isolate overflow-y-auto bg-[#f2f1ef] text-black dorzi-fade" role="dialog" aria-modal="true" aria-label={p.name}>
      <button type="button" onClick={onClose} aria-label="Go back" title="Back"
        className="fixed left-4 top-4 sm:left-8 sm:top-6 z-10 flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-full bg-[#D4AF37] text-black shadow-lg transition hover:scale-110 active:scale-95">
        <ArrowLeft size={20} />
      </button>
      <button type="button" onClick={onClose} className="fixed right-4 top-4 sm:right-8 sm:top-6 z-10 inline-flex items-center gap-2 rounded-full bg-white/70 px-3 py-1.5 text-sm backdrop-blur hover:bg-white">
        Close <X size={18} />
      </button>

      <div className="mx-auto grid min-h-full max-w-6xl grid-cols-1 md:grid-cols-2 items-center gap-6 md:gap-12 px-5 sm:px-10 pt-16 pb-10">
        {/* left: the product, big */}
        <div className="flex flex-col items-center"
          onWheel={(e) => {
            if (photos.length < 2 || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
            const w = wheel.current, now = Date.now();
            if (now - w.last > 250) { w.sum = 0; w.done = false; } // a new swipe
            w.last = now;
            if (w.done) return;
            w.sum += e.deltaX;
            if (Math.abs(w.sum) < 50) return;
            w.done = true;
            pickPhoto((photo + (w.sum > 0 ? 1 : -1) + photos.length) % photos.length);
          }}>
          <div className="w-full max-w-[560px] aspect-[4/5] max-h-[72vh] touch-pan-y select-none cursor-grab active:cursor-grabbing"
            onPointerDown={(e) => { swipe.current = { x: e.clientX, y: e.clientY }; try { e.currentTarget.setPointerCapture(e.pointerId); } catch (er) { /* ignore */ } }}
            onPointerUp={(e) => {
              const st = swipe.current; swipe.current = null;
              if (!st || photos.length < 2) return;
              const dx = e.clientX - st.x, dy = e.clientY - st.y;
              if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy)) return;
              // right to left = next photo, left to right = previous one (wraps around)
              pickPhoto((photo + (dx < 0 ? 1 : -1) + photos.length) % photos.length);
            }}
            onPointerCancel={() => { swipe.current = null; }}>
            <Img key={photos[photo] || p.image} src={photos[photo] || p.image} w={700} alt={p.name} draggable={false}
              className={`h-full w-full object-contain ${isCut(photos[photo]) ? (hanging ? 'object-top' : 'object-center') : 'mix-blend-multiply'} drop-shadow-[0_28px_30px_rgba(0,0,0,.18)]`} />
          </div>
          {photos.length > 1 && (
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {photos.map((u, i) => (
                <button key={u + i} type="button" onClick={() => pickPhoto(i)} aria-label={`Photo ${i + 1}`}
                  className={`h-14 w-14 overflow-hidden rounded-lg border bg-white ${photo === i ? 'border-black' : 'border-gray-200'}`}>
                  <Img src={u} w={100} alt="" className={`h-full w-full ${isCut(u) ? 'object-contain p-1' : 'object-cover'}`} loading="lazy" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* right: details */}
        <div className="w-full max-w-md md:justify-self-start">
          <p className="text-[11px] tracking-[0.25em] text-gray-500">{String(index + 1).padStart(2, '0')} / {String(items.length).padStart(2, '0')}</p>
          <h2 className="mt-2 text-2xl sm:text-3xl font-bold leading-tight">{p.name}</h2>
          <div className="mt-2"><PriceTag productId={p.id} price={p.price} originalPrice={p.originalPrice} formatPrice={formatPrice} isDarkMode={false} /></div>
          <StockLabel count={stockCount} text={p.stockText} className="mt-3" />

          {views.length > 1 && (
            <div className="mt-6 flex gap-6">
              {views.map(([label, u]) => (
                <button key={label} type="button" onClick={() => setPhoto(photos.indexOf(u))}
                  className={`pb-1 text-sm transition duration-300 ${photos[photo] === u ? 'border-b-2 border-black font-semibold text-black' : 'border-b-2 border-transparent text-gray-500 hover:text-black'}`}>{label}</button>
              ))}
            </div>
          )}

          {colors.length > 1 && (
            <>
              <p className="mt-6 text-[11px] tracking-[0.2em] text-gray-500">COLOUR</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {colors.map((c) => (
                  <button key={c} type="button" onClick={() => pickColor(c)}
                    className={`rounded-full border px-3.5 py-1.5 text-xs transition duration-300 ${color === c ? 'border-black bg-black text-white' : 'border-gray-300 bg-white hover:border-black'}`}>{c}</button>
                ))}
              </div>
            </>
          )}

          {sizes.length > 0 && (
            <>
              <p className="mt-6 text-[11px] tracking-[0.2em] text-gray-500">SIZE</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {sizes.map((s) => {
                  const ok = inStock(s);
                  return (
                    <button key={s} type="button" disabled={!ok} onClick={() => setSize(s)}
                      className={`min-w-[44px] h-11 rounded-full border px-3 text-sm transition duration-300 ${size === s ? 'border-black bg-black text-white' : 'border-gray-300 bg-white hover:border-black'} disabled:opacity-30 disabled:line-through disabled:cursor-not-allowed`}>{s}</button>
                  );
                })}
              </div>
            </>
          )}

          <button type="button" disabled={blocked} onClick={() => add(false)}
            className="mt-7 w-full rounded-full bg-black py-3.5 text-sm font-bold text-white transition duration-300 hover:bg-gray-800 disabled:bg-gray-400 disabled:cursor-not-allowed">
            {btnText}
          </button>
          {!blocked && (
            <button type="button" onClick={() => add(true)} className="mt-2 w-full rounded-full border border-black py-3 text-sm font-semibold transition duration-300 hover:bg-black hover:text-white">
              Buy now
            </button>
          )}
          {/* a quiet WhatsApp line (not the big green button): the message carries the colour / size picked here */}
          {!soldOut && (
            <a href={waOrderLink(waProductLines({ id: p.id, name: p.name, color: color || '', size: !free && size ? size : '', qty: 1, price: p.price }))}
              target="_blank" rel="noopener noreferrer"
              className="mt-3 flex items-center justify-center gap-2 text-[13px] text-gray-500 hover:text-[#128C7E] transition group">
              <span>Prefer to chat?</span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#128C7E] underline-offset-4 group-hover:underline"><WhatsAppIcon size={15} /> Order on WhatsApp</span>
            </a>
          )}

          <div className="mt-7 flex items-center justify-between gap-4 border-t border-black/10 pt-4 text-sm">
            <span className="line-clamp-1 text-gray-600">{p.category}</span>
            <button type="button" onClick={() => { onClose(); openProduct(p); }} className="shrink-0 font-semibold underline-offset-4 hover:underline">View product page</button>
          </div>

          <div className="mt-8 flex items-center gap-4">
            <button type="button" aria-label="Previous" onClick={() => setIndex((index - 1 + items.length) % items.length)} className="flex h-11 w-11 items-center justify-center rounded-full border border-gray-300 bg-white hover:border-black"><ArrowLeft size={18} /></button>
            <button type="button" aria-label="Next" onClick={() => setIndex((index + 1) % items.length)} className="flex h-11 w-11 items-center justify-center rounded-full border border-gray-300 bg-white hover:border-black"><ArrowRight size={18} /></button>
          </div>
        </div>
      </div>
    </div>
  );
}
