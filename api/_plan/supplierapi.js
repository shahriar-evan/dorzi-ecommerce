// Supplier API connectors (dropshipping.com.bd = Mohasagor, and SelfShop). Server side only: the keys must never reach a browser.
// Used by Admin > Supplier Import (Owner only, POST /api/plan?action=supplier) and the nightly stock check (stock.js).
//
//   MOHASAGOR_API_KEY, MOHASAGOR_SECRET_KEY, MOHASAGOR_RESELLER_ID, MOHASAGOR_SHOP_PHONE    dropshipping.com.bd > API documentation
//   SELFSHOP_API_URL, SELFSHOP_API_KEY, SELFSHOP_API_SECRET           SelfShop > Developers API
//
// Mohasagor facts (their docs, read 20 Dec 2026): 5 requests a minute, 50 products a page, sale_price = what we pay,
// price = suggested selling price. POST /order/store makes a REAL order that goes straight to packing (no test mode):
// only mohasagorSend does that, called only by api/_plan/supplierorder.js. buildMohasagorOrder only builds and checks the body.
const MOHASAGOR = 'https://mohasagor.com/api/reseller';
const SELFSHOP = 'https://api-v1.selfshop.com.bd/api';

const num = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const fail = (message, status) => Object.assign(new Error(message), { status });

export function supplierStatus(env) {
  return {
    mohasagor: { ready: !!(env.MOHASAGOR_API_KEY && env.MOHASAGOR_SECRET_KEY) },
    selfshop: { ready: !!(env.SELFSHOP_API_KEY && env.SELFSHOP_API_SECRET) },
  };
}

async function getJson(url, headers, who) {
  const r = await fetch(url, { headers: { Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(20000) });
  const j = await r.json().catch(() => null);
  if (r.status === 429) throw fail(`${who}: too many requests, wait one minute.`, 429);
  if (!r.ok || !j || j.status === false) throw fail(`${who}: ${(j && j.message) || `error ${r.status}`}`, r.ok ? 502 : r.status);
  return j;
}

// ---------- dropshipping.com.bd ----------
function mohasagorHeaders(env) {
  if (!supplierStatus(env).mohasagor.ready) throw fail('dropshipping.com.bd key is not set.', 400);
  return { 'api-key': env.MOHASAGOR_API_KEY, 'secret-key': env.MOHASAGOR_SECRET_KEY };
}

// their texts use fancy maths letters (𝐅𝐚𝐛𝐫𝐢𝐜) that search and some phones cannot read
const plain = (t) => String(t || '').replace(/[\u{1D400}-\u{1D7FF}]/gu, (c) => c.normalize('NFKC')).trim();

const imageUrls = (list) => (Array.isArray(list) ? list : [])
  .map((x) => (typeof x === 'string' ? x : Object.values(x || {}).find((v) => typeof v === 'string' && /\.(jpe?g|png|webp|gif|avif)(\?|$)/i.test(v))))
  .filter(Boolean)
  .map((u) => (/^https?:/i.test(u) ? u : `https://mohasagor.com/${u.replace(/^\/+/, '')}`));

export async function mohasagorProducts(env, page = 1) {
  const j = await getJson(`${MOHASAGOR}/product?page=${Math.max(1, Math.floor(page) || 1)}`, mohasagorHeaders(env), 'dropshipping.com.bd');
  const box = j.products || j.data || [];
  const rows = Array.isArray(box) ? box : box.data || [];
  return {
    lastPage: num(j.last_page ?? box.last_page),
    products: rows.map((p) => ({
      supplier: 'mohasagor',
      code: p.product_code,
      name: plain(p.name),
      slug: p.slug || '',
      link: p.slug ? `https://dropshipping.com.bd/shop/reseller${env.MOHASAGOR_RESELLER_ID || 44066}/product/${p.slug}` : '',
      details: plain(p.details).slice(0, 4000),
      category: p.category || '',
      cost: num(p.sale_price),
      suggested: num(p.price),
      inStock: p.available !== false && p.in_stock !== false,
      images: imageUrls(p.product_images),
      variants: (p.product_variants || []).map((v) => ({ id: v.variant_id, attribute: String(v.attribute || ''), value: String(v.variant || '').trim(), label: [v.attribute, v.variant].filter(Boolean).join(': ') })),
    })),
  };
}

// The product code is the last number of their product link: https://dropshipping.com.bd/shop/reseller<id>/product/<name>-<code>
export const mohasagorCode = (u) => (String(u).match(/^https?:\/\/(?:www\.)?dropshipping\.com\.bd\/shop\/[^/]+\/product\/(?:[^/?#]*-)?(\d+)\/?(?:[?#]|$)/i) || [])[1] || '';

// code -> true (can be ordered) / false (off or gone at the supplier); a code they did not answer for is left out.
// At most 400 codes (4 of the 5 requests a minute).
export async function mohasagorStock(env, codes) {
  const out = new Map();
  for (let i = 0; i < Math.min(codes.length, 400); i += 100) {
    const j = await getJson(`${MOHASAGOR}/product/availability?codes=${codes.slice(i, i + 100).join(',')}`, mohasagorHeaders(env), 'dropshipping.com.bd');
    (j.data || []).forEach((x) => out.set(String(x.product_code), x.available === true && x.in_stock !== false));
    (j.not_found || []).forEach((c) => out.set(String(c), false));
  }
  return out;
}

// POST /api/plan?action=supplier {page}  Owner only (buying prices): one page of 50 products
export default async function supplier(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    const { teamMember } = await import('./stock.js');
    const me = await teamMember(req);
    if (me && me.denied === 'quota') return res.status(503).json({ error: 'The database limit for today is used up. Please try again later.' });
    if (!me || me.role !== 'owner') return res.status(403).json({ error: 'Only the Owner can use this.' });
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    return res.status(200).json(await mohasagorProducts(process.env, Number(body.page) || 1));
  } catch (e) {
    console.error('supplier', e.message);
    return res.status(e.status === 429 || e.status === 400 ? e.status : 502).json({ error: e.message || 'Something went wrong.' });
  }
}

export async function mohasagorCities(env) {
  return (await getJson(`${MOHASAGOR}/cities`, mohasagorHeaders(env), 'dropshipping.com.bd')).data || [];
}

// The body for POST /order/store, plus every reason their side would refuse it or hold it for review. Sends nothing.
export function buildMohasagorOrder(env, { invoiceNo, customer = {}, city, subCityId, items = [], shipping: charged, discount = 0, paid = 0, note = '' }) {
  const regular = num(city && city.delivery_charge) || 0;
  const shipping = charged === undefined ? regular : num(charged) || 0; // what the customer pays us for delivery
  const goods = items.reduce((n, x) => n + Number(x.price) * Number(x.quantity), 0);
  const problems = [];
  if (!num(env.MOHASAGOR_RESELLER_ID)) problems.push('MOHASAGOR_RESELLER_ID is not set.');
  if (!env.MOHASAGOR_SHOP_PHONE) problems.push('MOHASAGOR_SHOP_PHONE (shop phone for the parcel) is not set.');
  if (!String(customer.name || '').trim()) problems.push('Customer name is missing.');
  if (!String(customer.address || '').trim()) problems.push('Address is missing.');
  if (!/^01[3-9]\d{8}$/.test(String(customer.phone || ''))) problems.push('Phone must be 11 digits (01…).');
  if (!city || !(city.sub_cities || []).some((s) => s.sub_city_id === subCityId)) problems.push('Choose the city and area.');
  if (!items.length) problems.push('No product added.');
  items.forEach((x) => {
    const min = Math.ceil(Math.round(Number(x.cost) * 110) / 100);
    if (!(Number(x.quantity) >= 1)) problems.push(`${x.code}: quantity must be at least 1.`);
    if (!num(x.cost)) problems.push(`${x.code}: buying price is missing.`);
    else if (!(Number(x.price) >= min)) problems.push(`${x.code}: price must be at least ${min} (buying price + 10%).`);
    if (x.hasVariants && !x.variantId) problems.push(`${x.code}: choose a size / colour.`);
  });
  return {
    problems,
    body: {
      orders: [{
        reseller_id: num(env.MOHASAGOR_RESELLER_ID),
        invoice_no: String(invoiceNo || ''),
        customer_phone: String(customer.phone || ''),
        city_id: city ? city.city_id : null,
        sub_city_id: subCityId || null,
        note,
        shipping_cost: shipping,
        regular_shipping_cost: regular,
        total: goods + shipping - discount,
        discount,
        paid,
        is_exchanged: 0,
        customer: { customer_name: String(customer.name || ''), customer_address: String(customer.address || '') },
        reseller: { reseller_name: 'Dorzi', reseller_phone: env.MOHASAGOR_SHOP_PHONE || '', reseller_address: '', reseller_logo: '' },
        order_items: items.map((x) => ({ product_code: x.code, quantity: Number(x.quantity), price: Number(x.price), ...(x.variantId ? { variant_id: x.variantId } : {}) })),
      }],
    },
  };
}

// { <code>: { available, cost, updatedAt } } (a code they do not know is left out)
export async function mohasagorPrices(env, codes) {
  const j = await getJson(`${MOHASAGOR}/product/availability?codes=${codes.slice(0, 100).join(',')}`, mohasagorHeaders(env), 'dropshipping.com.bd');
  return Object.fromEntries((j.data || []).map((x) => [String(x.product_code), { available: x.available === true && x.in_stock !== false, cost: num(x.your_price), updatedAt: x.updated_at || '' }]));
}

// The sizes / colours of one product. Their list has no "by code" filter, but updated_since lists the oldest change first,
// so asking from the product's own updated_at puts it on the first page. null = not found there.
export async function mohasagorVariants(env, code, updatedAt) {
  const t = Date.parse(updatedAt);
  if (!t) return null;
  const since = new Date(t).toISOString().replace('.000Z', 'Z');
  const j = await getJson(`${MOHASAGOR}/product?updated_since=${encodeURIComponent(since)}`, mohasagorHeaders(env), 'dropshipping.com.bd');
  const box = j.products || j.data || [];
  const p = (Array.isArray(box) ? box : box.data || []).find((x) => String(x.product_code) === String(code));
  return p ? (p.product_variants || []).map((v) => ({ id: v.variant_id, attribute: String(v.attribute || ''), value: String(v.variant || '').trim() })) : null;
}

export async function mohasagorStatus(env, ids) {
  return (await getJson(`${MOHASAGOR}/order/status?invoice_no=${ids.slice(0, 50).join(',')}`, mohasagorHeaders(env), 'dropshipping.com.bd')).data || [];
}

// Sends ONE order. { orderId, status, review } = made; { rejected, message } = surely not made;
// { message } = no clear answer (network, timeout, server error): it may exist, so never send it again by itself.
export async function mohasagorSend(env, body) {
  let r; let j = null;
  try {
    r = await fetch(`${MOHASAGOR}/order/store`, { method: 'POST', headers: { ...mohasagorHeaders(env), Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(45000) });
    j = await r.json().catch(() => null);
  } catch (e) { return { message: e.message }; }
  const row = j && Array.isArray(j.data) ? j.data[0] : null;
  if (row && row.order_id) return { orderId: String(row.order_id), status: String(row.status || ''), review: String(row.review || '') };
  const message = String((j && j.message) || `error ${r.status}`).slice(0, 300);
  return [400, 401, 403, 404, 422, 429].includes(r.status) ? { rejected: true, message } : { message };
}

// ---------- SelfShop ----------
// Their public product list (no key) has names, photos and stock but no prices. What the Developers API key opens is
// not documented, so it is not called until they tell us.
export async function selfshopProducts(category, page = 1) {
  const cat = /^[a-z0-9-]+$/.test(String(category || '')) ? category : 'mens-boys-fashion';
  const j = await getJson(`${SELFSHOP}/products/${cat}?limit=24&page=${Math.max(1, Math.floor(page) || 1)}`, {}, 'SelfShop');
  const box = j.data || [];
  const rows = Array.isArray(box) ? box : box.data || [];
  return {
    lastPage: num(box.last_page),
    products: rows.map((p) => ({
      supplier: 'selfshop',
      code: p.ProductSlug,
      name: p.ProductName,
      category: cat,
      cost: num(p.ProductResellerPrice),
      suggested: num(p.ProductSalePrice),
      inStock: null,
      images: [p.ViewProductImage].filter(Boolean),
      variants: [],
    })),
  };
}
