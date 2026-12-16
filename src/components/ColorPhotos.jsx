import React, { useEffect, useRef, useState } from 'react';
import { imageFileToDataURL } from '../utils/imageUpload';
import { transparentShowcase } from '../utils/showcaseImage';
import MorePhotos from './MorePhotos';

// One photo per color: the customer sees the photo of the color he picks.
// colors = ['Red','Blue'], value = { Red: url }, onChange(newValue)
// onMakeFirst(color): move that color to the front, so its photo becomes the main photo the shop shows first
// onDeleteColor(color): "Delete colour" takes the whole colour off the product (photos, stock, supplier link)
export default function ColorPhotos({ colors, value = {}, onChange, gallery = {}, onGalleryChange, isDarkMode, onTransparent, onMakeFirst, onDeleteColor }) {
  const [zoom, setZoom] = useState(''); // double-click a photo: shown big on top of the page (Esc / click closes)
  useEffect(() => {
    if (!zoom) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setZoom(''); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoom]);
  if (!colors.length) return null;
  const set = (color, url) => {
    const next = { ...value };
    if (url) next[color] = url; else delete next[color];
    onChange(next);
  };
  const mainColor = colors.find((c) => value[c]);
  return (
    <div className={`rounded border p-3 space-y-3 ${isDarkMode ? 'border-gray-800' : 'border-gray-200'}`}>
      <div>
        <p className="text-xs font-bold">Photo for each color (optional)</p>
        <p className="text-[11px] text-gray-500">Upload a photo of the product in that color. When a customer picks the color, this photo shows. Colors without a photo use the main image. You can add up to 5 more photos of the same color with "+ Add" under it.</p>
      </div>
      {colors.map((c) => (
        <div key={c} className="space-y-2">
          <Row color={c} url={value[c] || ''} set={set} onOpen={setZoom} isDarkMode={isDarkMode} onTransparent={onTransparent}
            main={c === mainColor} onMakeFirst={onMakeFirst && value[c] ? () => { if (c !== mainColor) onMakeFirst(c); } : null}
            onDelete={onDeleteColor && colors.length > 1 ? () => onDeleteColor(c) : null} />
          {onGalleryChange && (
            <div className="pl-[68px]">
              <MorePhotos compact max={5} onOpen={setZoom} title={`More ${c} photos`} value={gallery[c] || []} isDarkMode={isDarkMode} onTransparent={onTransparent}
                onChange={(list) => { const next = { ...gallery }; if (list.length) next[c] = list; else delete next[c]; onGalleryChange(next); }}
                onMakeMain={(i) => {
                  // ★ Main: this extra photo becomes the color's photo, the old color photo moves into its place
                  const list = [...(gallery[c] || [])];
                  const pick = list[i];
                  if (!pick) return;
                  if (value[c]) list[i] = value[c]; else list.splice(i, 1);
                  onChange({ ...value, [c]: pick });
                  onGalleryChange({ ...gallery, [c]: list });
                }} />
            </div>
          )}
        </div>
      ))}
      {zoom && (
        <div role="dialog" aria-label="Photo" onClick={() => setZoom('')} className="fixed inset-0 z-[200] flex items-center justify-center bg-black/80 p-4 cursor-zoom-out">
          <img src={zoom} alt="" className="max-h-[90vh] max-w-[90vw] object-contain rounded bg-white" />
          <button type="button" onClick={() => setZoom('')} aria-label="Close" className="absolute right-4 top-4 h-10 w-10 rounded-full bg-white text-black text-xl font-bold shadow">×</button>
        </div>
      )}
    </div>
  );
}

function Row({ color, url, set, isDarkMode, onTransparent, main = false, onMakeFirst = null, onDelete = null, onOpen = null }) {
  const file = useRef(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const uploaded = url.startsWith('data:');
  const pick = async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    setErr(''); setBusy(true);
    if (f && onTransparent) transparentShowcase(f).then((u) => { if (u) onTransparent(u); });
    try { set(color, await imageFileToDataURL(f, { maxSize: 700, quality: 0.75 })); } catch (x) { setErr(x.message || 'Upload failed.'); }
    setBusy(false);
  };
  return (
    <div className="flex flex-wrap items-center gap-3">
      {url ? <img src={url} alt={color} onDoubleClick={onOpen ? () => onOpen(url) : undefined} title={onOpen ? 'Double-click to see it big' : undefined} className="w-14 h-14 object-cover rounded border border-gray-300 cursor-zoom-in" /> : <div className="w-14 h-14 rounded border border-dashed border-gray-400 flex items-center justify-center text-[10px] text-gray-500">No photo</div>}
      <span className="text-xs font-semibold w-24">{color}
        {/* ticked = this colour's photo is shown first; tick another colour to move it to the front (one is always ticked) */}
        {onMakeFirst && (
          <label className="mt-1 flex w-fit cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-gray-600">
            <input type="checkbox" checked={main} onChange={(e) => { if (e.target.checked) onMakeFirst(); }} className="accent-[#D4AF37]" />
            Show first
          </label>
        )}
      </span>
      <input type="text" value={uploaded ? '' : url} onChange={(e) => set(color, e.target.value.trim())} placeholder={uploaded ? 'Photo uploaded' : 'Image link (optional)'}
        className={`flex-1 min-w-[140px] border p-2 text-xs rounded focus:outline-none focus:border-[#D4AF37] ${isDarkMode ? 'bg-[#121212] border-gray-700 text-white' : 'bg-gray-50 border-gray-300 text-black'}`} />
      <input ref={file} type="file" accept="image/*" onChange={pick} className="hidden" />
      <button type="button" disabled={busy} onClick={() => file.current && file.current.click()} className={`px-3 py-2 text-xs font-bold rounded border whitespace-nowrap disabled:opacity-50 ${isDarkMode ? 'border-gray-700 text-gray-200 hover:bg-[#222]' : 'border-gray-300 text-gray-800 hover:bg-gray-100'}`}>{busy ? 'Processing...' : 'Upload photo'}</button>
      {url && <button type="button" onClick={() => set(color, '')} className="text-red-400 hover:text-red-300 text-xs underline">Remove photo</button>}
      {onDelete && <button type="button" onClick={onDelete} className="rounded border border-red-500 px-2.5 py-1.5 text-xs font-bold text-red-500 transition hover:bg-red-500 hover:text-white active:scale-95">Delete colour</button>}
      {err && <p className="w-full text-xs text-red-500">{err}</p>}
    </div>
  );
}
