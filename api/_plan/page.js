// GET /?product=ID and /?c=men|women|winter|shoes (vercel.json rewrite -> /api/plan?action=page&product=... / &c=...)
// The app draws products in the browser, so every link used to send Google the home page's title and text, and Google
// treated all product links as one page. Here the server sends the same index.html with this product's (or collection's)
// own title, description, photo, price, canonical link and Product data, plus plain text inside #root (React replaces
// it at once). The built page is dist/app.html (package.json build renames index.html, so Vercel's file check does
// not answer "/" before the rewrites in vercel.json run). Products come from the CDN-cached catalog (no extra Firestore reads). Any problem = the normal page.
import { readFileSync } from 'fs';
import { join } from 'path';
import { SITE } from '../_sslc.js';

const BASE = SITE.replace('://dorzi.store', '://www.dorzi.store');
const COLLECTIONS = {
  men: { gender: 'Men', title: "Men's Fashion: Shirts, Punjabi, Polo, T-Shirts & Pants", bn: 'ছেলেদের পোশাক' },
  women: { gender: 'Women', title: "Women's Fashion: Sarees, Three Piece, Borka, Tops & Bags", bn: 'মেয়েদের পোশাক' },
  winter: { gender: 'Winter', title: 'Winter Collection: Hoodies, Jackets, Sweaters & Sweatshirts', bn: 'শীতের পোশাক' },
  shoes: { gender: 'Shoes', title: 'Shoes for Men & Women', bn: 'জুতা' },
};

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// one line of plain text, emoji and tick marks dropped, cut at a word near n characters
const plain = (s, n) => {
  const t = String(s || '').replace(/[\u2700-\u27BF\u{1F000}-\u{1FAFF}\uFE0F]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (t.length <= n) return t;
  const cut = t.slice(0, n);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), n - 20))}…`;
};
const taka = (n) => `৳${Number(n || 0).toLocaleString('en-US')}`;
const photo = (p) => [p.image, ...(Array.isArray(p.images) ? p.images : [])].find((u) => /^https:\/\//.test(String(u || ''))) || `${BASE}/dorzi-icon.png`;
const inStock = (p) => !p.supplierOut && !p.autoHidden && Number(p.stock ?? 1) > 0;

// swap one tag in the page head; when the tag is missing it is added before </head>
function setTag(html, re, tag) {
  return re.test(html) ? html.replace(re, tag) : html.replace('</head>', `    ${tag}\n  </head>`);
}

function fill(html, { title, description, image, url, ogType, jsonLd, body }) {
  let h = html;
  h = setTag(h, /<title>[\s\S]*?<\/title>/, `<title>${esc(title)}</title>`);
  h = setTag(h, /<meta name="description"[^>]*>/, `<meta name="description" content="${esc(description)}" />`);
  h = setTag(h, /<meta property="og:type"[^>]*>/, `<meta property="og:type" content="${ogType}" />`);
  h = setTag(h, /<meta property="og:title"[^>]*>/, `<meta property="og:title" content="${esc(title)}" />`);
  h = setTag(h, /<meta property="og:description"[^>]*>/, `<meta property="og:description" content="${esc(description)}" />`);
  h = setTag(h, /<meta property="og:image"[^>]*>/, `<meta property="og:image" content="${esc(image)}" />`);
  h = setTag(h, /<meta property="og:url"[^>]*>/, `<meta property="og:url" content="${esc(url)}" />`);
  h = setTag(h, /<meta name="twitter:card"[^>]*>/, '<meta name="twitter:card" content="summary_large_image" />');
  h = setTag(h, /<link rel="canonical"[^>]*>/, `<link rel="canonical" href="${esc(url)}" />`);
  if (jsonLd) h = h.replace('</head>', `    <script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>\n  </head>`);
  // the plain text inside #root (what a search engine reads before the app loads)
  h = h.replace(/<div id="root">[\s\S]*?<\/div><\/div>/, `<div id="root"><div style="max-width:640px;margin:10vh auto;padding:0 16px;font-family:system-ui,sans-serif;color:#d4af37;text-align:center">${body}</div></div>`);
  return h;
}

function productPage(p) {
  const url = `${BASE}/?product=${encodeURIComponent(p.id)}`;
  const price = Number(p.price) || 0;
  const was = Number(p.originalPrice) || 0;
  const image = photo(p);
  const kind = [p.gender, p.category].filter(Boolean).join(' ');
  const title = `${p.name} | ${taka(price)} | Dorzi (দর্জি)`;
  const desc = plain(`${p.name}${kind ? ` (${kind})` : ''} at ${taka(price)}${was > price ? ` (was ${taka(was)})` : ''}. ${plain(p.description, 220)} Cash on delivery all over Bangladesh. Dorzi · dorzi.store`, 300);
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: p.name,
    image: [image],
    description: plain(p.description, 900) || p.name,
    sku: String(p.id),
    category: kind || undefined,
    brand: { '@type': 'Brand', name: 'Dorzi' },
    offers: {
      '@type': 'Offer',
      url,
      priceCurrency: 'BDT',
      price: String(price),
      availability: inStock(p) ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      itemCondition: 'https://schema.org/NewCondition',
      seller: { '@id': `${BASE}/#org` },
    },
  };
  const body = `<h1 style="font-size:24px;margin:0 0 8px">${esc(p.name)}</h1>`
    + `<img src="${esc(image)}" alt="${esc(p.name)}" width="320" style="max-width:100%;height:auto;border-radius:12px" />`
    + `<p style="font-size:20px;margin:12px 0">${taka(price)}${was > price ? ` <s style="color:#888">${taka(was)}</s>` : ''}</p>`
    + `<p style="color:#bbb;white-space:pre-line">${esc(String(p.description || '').slice(0, 1500))}</p>`
    + `<p><a href="/" style="color:#d4af37">Dorzi · দর্জি</a>${p.gender && COLLECTIONS[String(p.gender).toLowerCase()] ? ` · <a href="/?c=${String(p.gender).toLowerCase()}" style="color:#d4af37">${esc(p.gender)}</a>` : ''}</p>`;
  return { title, description: desc, image, url, ogType: 'product', jsonLd, body };
}

function collectionPage(key, products) {
  const c = COLLECTIONS[key];
  const url = `${BASE}/?c=${key}`;
  const list = products.filter((p) => p.gender === c.gender);
  const kinds = [...new Set(list.map((p) => p.category).filter(Boolean))].slice(0, 8);
  const title = `${c.title} | Dorzi (দর্জি)`;
  const description = plain(`${c.bn} · ${c.title} at Dorzi, online fashion shop in Bangladesh. ${list.length} products${kinds.length ? `: ${kinds.join(', ')}` : ''}. Prices in BDT, bKash / Nagad and cash on delivery all over Bangladesh.`, 300);
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: title,
    url,
    isPartOf: { '@id': `${BASE}/#org` },
    mainEntity: { '@type': 'ItemList', numberOfItems: list.length, itemListElement: list.slice(0, 30).map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: `${BASE}/?product=${encodeURIComponent(p.id)}`, name: p.name })) },
  };
  // links to every product here, so Google finds them from the collection page too
  const body = `<h1 style="font-size:24px;margin:0 0 8px">${esc(c.title)}</h1><p style="color:#bbb">${esc(c.bn)} · Dorzi</p><ul style="list-style:none;padding:0;line-height:1.9">`
    + list.slice(0, 120).map((p) => `<li><a href="/?product=${encodeURIComponent(p.id)}" style="color:#d4af37">${esc(p.name)}</a> · ${taka(p.price)}</li>`).join('')
    + '</ul>';
  return { title, description, image: list.length ? photo(list[0]) : `${BASE}/dorzi-icon.png`, url, ogType: 'website', jsonLd, body };
}

export default async function page(req, res) {
  // only our own hosts (a made-up Host header never makes the server fetch another site)
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
  const origin = /^([a-z0-9-]+\.)*(dorzi\.store|vercel\.app)$/.test(host) ? `https://${host}` : BASE;
  // the built page is bundled with this function (vercel.json includeFiles); fetching it is only the fallback
  let html = '';
  try { html = readFileSync(join(process.cwd(), 'dist', 'app.html'), 'utf8'); } catch (e) { /* fetch below */ }
  if (!html.includes('id="root"')) {
    try {
      const r = await fetch(`${origin}/app.html`);
      if (r.ok) html = await r.text();
    } catch (e) { /* below */ }
  }
  if (!html || !html.includes('id="root"')) return res.redirect(302, '/app.html');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  try {
    const q = req.query || {};
    const pid = String(q.product || '').trim();
    const ckey = String(q.c || '').trim().toLowerCase();
    if (!pid && !COLLECTIONS[ckey]) throw new Error('nothing to fill');
    const cr = await fetch(`${origin}/api/plan?action=catalog`);
    if (!cr.ok) throw new Error('catalog');
    const products = ((await cr.json()).products || []).filter((p) => (p.status || 'approved') === 'approved');
    let info = null;
    if (pid) {
      const p = products.find((x) => String(x.id) === pid);
      if (p) info = productPage(p);
    } else info = collectionPage(ckey, products);
    if (!info) {
      // a product that is gone or not approved: the normal page, kept out of Google
      res.setHeader('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=3600');
      return res.status(200).send(html.replace('</head>', '    <meta name="robots" content="noindex" />\n  </head>'));
    }
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400');
    return res.status(200).send(fill(html, info));
  } catch (e) {
    res.setHeader('Cache-Control', 'public, s-maxage=300');
    return res.status(200).send(html);
  }
}
