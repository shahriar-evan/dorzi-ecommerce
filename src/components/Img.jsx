import React, { useState } from 'react';

// Product photos from the suppliers (ShopBase, SelfShop, …) are big JPEGs on slow servers with no cache. They are sent
// through wsrv.nl (free image CDN: resized to the width shown, WebP, cached worldwide), so a page loads fast.
// Our own files (/cutouts, data: URLs, Vercel Blob, Google photos) are used as they are. If the CDN fails, the original loads.
const OWN = /(^|\.)(kyvro\.store|dorzi\.store|vercel\.app|vercel-storage\.com|googleusercontent\.com|wsrv\.nl)$/i;
export function thumb(url, w = 600) {
  const u = String(url || '');
  if (!/^https?:\/\//i.test(u)) return u;
  let host = '';
  try { host = new URL(u).hostname; } catch (e) { return u; }
  if (OWN.test(host) || host === 'localhost') return u;
  return `https://wsrv.nl/?url=${encodeURIComponent(u)}&w=${Math.round(w * 2)}&q=78&output=webp&we`;
}

// Warm the image CDN for a product's photos (card + product page sizes), so the first customer does not wait the
// few seconds the CDN needs to fetch a supplier photo it has never seen. Called when a product is approved.
export function warmPhotos(p) {
  if (!p || typeof Image === 'undefined') return;
  const urls = [p.image, ...(p.images || []), ...Object.values(p.colorImages || {})].filter((u) => /^https?:\/\//i.test(String(u || '')));
  [...new Set(urls)].slice(0, 30).forEach((u, i) => setTimeout(() => {
    [400, 800].forEach((w) => { const t = thumb(u, w); if (t !== u) { const img = new Image(); img.src = t; } });
  }, i * 300));
}

export default function Img({ src, w = 600, onError, ...rest }) {
  const [failed, setFailed] = useState(false);
  const small = thumb(src, w);
  // the CDN copy failed: try the original once; only then tell the caller
  return <img src={failed ? src : small} decoding="async" {...rest}
    onError={(e) => { if (!failed && small !== src) setFailed(true); else if (onError) onError(e); }} />;
}
