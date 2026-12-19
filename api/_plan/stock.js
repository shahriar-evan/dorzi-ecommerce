// Supplier stock sync:  /api/plan?action=stock
//
//   GET  (Vercel Cron, Bearer CRON_SECRET)     check part of the catalogue against the suppliers (continues where it stopped)
//   POST {op:'check'}           Owner / Manager  same, from the Admin "Check supplier stock" button (called again until done)
//   POST {op:'hide', id}        any team member  takes a product off the website (status 'hidden')
//   POST {op:'approve', id}     Owner / "Approve products"  puts it back: colours that came back in stock are sold again
//
// What a check writes on products/{id} (server only, never by the app):
//   supplierOut  {colour: true}  this colour is out of stock at every supplier link it has ('*' = the whole product)
//   backInStock  {colour: true}  was out, the supplier has it again: still not sold until someone approves it
//                                (a product hidden because every colour was out comes back by itself, Evan 17 Dec 2026)
//   status 'hidden' + autoHidden  every colour is out (supplier, or 0 left on our side): taken off the website by itself;
//                                 Approve puts it back (one or two colours out is fine: only those show "Out of stock")
// The storefront treats supplierOut colours as stock 0 (src/data/catalog.js), and checkOrderPrices refuses them.
//
// Suppliers:
//   SelfShop  public API api-v1.selfshop.com.bd/api/product-details/<slug> (qty + status, no login)
//   ShopBase  needs a reseller login: Vercel env SHOPBASE_USERNAME (phone) + SHOPBASE_PASSWORD, set by the Owner.
//             Without them ShopBase links are skipped (nothing changes for those colours).
//   dropshipping.com.bd  their API (MOHASAGOR_API_KEY + MOHASAGOR_SECRET_KEY, api/_plan/supplierapi.js), 100 products a request.
// A link that cannot be read counts as "in stock", so a supplier hiccup never takes products down.
import { FS, PROJECT, SITE, accessToken, val, quotaMsg } from '../_sslc.js';
import { ownerEmails, emailOwners } from '../_owners.js';
import { pushToUid } from './nudges.js';
import { mohasagorCode, mohasagorStock } from './supplierapi.js';
import { totalStock } from '../../src/data/catalog.js';
import { normalizePlans, shopIsPaid, shopPriceClamp } from '../../src/data/priceCheck.js';

// the Admin button calls again until done, so 45 s a call; the nightly cron runs once, so it gets 4 min (plan.js maxDuration 300)
const TIME_BUDGET_MS = 45000;
const CRON_BUDGET_MS = 240000;
const STATE = 'stockCheck/state'; // server-only collection (no rule lets the app read or write it)

// ---------- Firestore (service account) ----------
const enc = (v) => {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
};
export const fromDoc = (d) => ({ id: d.name.split('/').pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, val(v)])) });

async function listAll(token, collection) {
  const out = [];
  let page = '';
  do {
    const r = await fetch(`${FS}/documents/${collection}?pageSize=300${page ? `&pageToken=${page}` : ''}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) throw new Error(`Could not read ${collection}.`);
    const j = await r.json();
    (j.documents || []).forEach((d) => out.push(fromDoc(d)));
    page = j.nextPageToken || '';
  } while (page);
  return out;
}

export async function readOne(token, path) {
  const r = await fetch(`${FS}/documents/${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Could not read ${path}.`);
  return fromDoc(await r.json());
}

export async function commit(token, writes) {
  for (let i = 0; i < writes.length; i += 400) {
    const r = await fetch(`${FS}/documents:commit`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ writes: writes.slice(i, i + 400) }),
    });
    if (!r.ok) throw new Error(`Saving failed (${r.status}).`);
  }
}
const docName = (path) => `${FS.replace('https://firestore.googleapis.com/v1/', '')}/documents/${path}`;
export const patch = (path, data, mustExist = true) => ({
  update: { name: docName(path), fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, enc(v)])) },
  updateMask: { fieldPaths: Object.keys(data) },
  ...(mustExist ? { currentDocument: { exists: true } } : {}),
});

// ---------- who is calling ----------
function claimsOf(req) {
  const auth = req.headers.authorization || '';
  const idToken = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  try { return { idToken, claims: JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString('utf8')) }; } catch (e) { return { idToken, claims: {} }; }
}
// team entry read with the caller's own token (so the token is real); the fixed Owner has no entry (404 for a valid login)
export async function teamMember(req) {
  const { idToken, claims } = claimsOf(req);
  const email = String(claims.email || '').toLowerCase();
  if (!email) return null;
  const r = await fetch(`${FS}/documents/admins/${encodeURIComponent(email)}`, { headers: { Authorization: `Bearer ${idToken}` } });
  if (r.ok) {
    const f = fromDoc(await r.json());
    if (f.active === false) return null;
    const role = f.role === 'owner' ? 'owner' : f.role === 'manager' ? 'manager' : 'admin';
    return { email, role, canApprove: role === 'owner' || f.canApprove === true, name: f.name || email };
  }
  if (r.status === 404 && claims.email_verified === true) {
    const owners = await ownerEmails(await accessToken());
    if (owners.has(email)) return { email, role: 'owner', canApprove: true, name: claims.name || email };
  }
  let why = '';
  try { why = ((await r.json()).error || {}).status || ''; } catch (e) { /* no body */ }
  console.error('stock team check', email, r.status, why, claims.email_verified);
  if (r.status === 429) return { denied: 'quota' };
  return { denied: `${email} · ${r.status}${why ? ` ${why}` : ''}${claims.email_verified === true ? '' : ' · email not verified'}` };
}

// ---------- suppliers ----------
const selfshopSlug = (u) => (String(u).match(/selfshop\.com\.bd\/(?:api\/)?product(?:-details)?\/([^/?#]+)/i) || [])[1];
const shopbaseId = (u) => (String(u).match(/shopbasebd\.com\/store\/products\/details\/(\d+)/i) || [])[1];

export async function selfshopInStock(slug) {
  const r = await fetch(`https://api-v1.selfshop.com.bd/api/product-details/${encodeURIComponent(slug)}`, { headers: { Accept: 'application/json' } });
  if (!r.ok) return null;
  const p = ((await r.json()) || {}).data?.product_details;
  if (!p) return null;
  if (String(p.status || '').toLowerCase() !== 'active') return false;
  const sizes = (p.varients || []).flatMap((v) => (String(v.status || 'Active').toLowerCase() === 'active' ? (v.sizes || []) : []));
  const fromSizes = sizes.filter((s) => String(s.status || 'Active').toLowerCase() === 'active').reduce((n, s) => n + (Number(s.qty) || 0), 0);
  return (sizes.length ? fromSizes : Number(p.qty) || 0) > 0;
}

// one logged-in ShopBase session per run (cookies kept by hand: Node fetch has no cookie jar)
async function shopbaseSession() {
  const user = process.env.SHOPBASE_USERNAME, pass = process.env.SHOPBASE_PASSWORD;
  if (!user || !pass) return null;
  const jar = new Map();
  const keep = (r) => (r.headers.getSetCookie ? r.headers.getSetCookie() : []).forEach((c) => { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i).trim(), kv.slice(i + 1)); });
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const ua = 'Mozilla/5.0 (compatible; DorziStock/1.0)';
  const page = await fetch('https://shopbasebd.com/store/login', { headers: { 'User-Agent': ua } });
  keep(page);
  const html = await page.text();
  const token = (html.match(/name="csrf-token"\s+content="([^"]+)"/) || html.match(/'_token':\s*'([^']+)'/) || [])[1];
  if (!token) return null;
  const login = await fetch('https://shopbasebd.com/store/logincheck', {
    method: 'POST',
    headers: { 'User-Agent': ua, Cookie: cookie(), 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' },
    body: new URLSearchParams({ username: user, password: pass, _token: token }).toString(),
  });
  keep(login);
  const res = await login.json().catch(() => ({}));
  if (res.result !== 'success') return null;
  return async (id) => {
    const r = await fetch(`https://shopbasebd.com/store/products/details/${id}`, { headers: { 'User-Agent': ua, Cookie: cookie() }, redirect: 'manual' });
    if (r.status !== 200) return null;
    const t = await r.text();
    const m = t.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').match(/স্টক:\s*(\S+)/);
    if (!m) return null;
    return m[1].startsWith('আছে');
  };
}

// every supplier link of one colour (its own link, else the main one, plus backup links and other suppliers)
export function linksFor(cost, colour) {
  const own = (cost.colorLinks && cost.colorLinks[colour]) || cost.supplierLink || '';
  const alt = ((cost.colorAltLinks && cost.colorAltLinks[colour]) || []).map((a) => (a && a.link) || '');
  // other suppliers are product-wide: only used when this colour has no link of its own
  const extra = (cost.colorLinks && cost.colorLinks[colour]) ? [] : (cost.extraSuppliers || []).map((s) => (s && s.link) || '');
  return [own, ...alt, ...extra].filter((u) => /^https:\/\//i.test(String(u)));
}

// ---------- shops: products taken off the website (Evan 15 Dec 2026) ----------
// A product that is hidden on the main site (stock check or Hide) leaves every shop's `items` and waits in
// shops/{slug}.held {id: {price, at}}: not shown and not counted toward the Basic limit. Nothing is added in its place;
// the shop's owner gets an email + phone notification ("out of stock"). When the product is approved again it comes
// back at the old price (on Basic only while there is room, else the owner is told it is back and can add it).
const forSale = (p) => p && (p.status || 'approved') === 'approved' && totalStock(p) > 0 && !(p.supplierOut && p.supplierOut['*']);
const escH = (x) => String(x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function notifyShopOwners(token, list) {
  // list: [{shop, out: [names], back: [names], full: [names]}] grouped by owner
  const byOwner = {};
  list.forEach((x) => { const k = x.shop.ownerUid || `slug:${x.shop.id}`; (byOwner[k] = byOwner[k] || []).push(x); });
  for (const [owner, rows] of Object.entries(byOwner)) {
    try {
      const shop0 = rows[0].shop;
      let email = '';
      if (shop0.kind === 'seller' && shop0.ownerUid) email = String(((await readOne(token, `sellers/${shop0.ownerUid}`)) || {}).email || '');
      else email = String(((await readOne(token, `shopOwners/${shop0.id}`)) || {}).email || '');
      email = email.toLowerCase();
      const out = rows.flatMap((r) => r.out.map((n) => `${n} (${r.shop.name || r.shop.id})`));
      const back = rows.flatMap((r) => r.back.map((n) => `${n} (${r.shop.name || r.shop.id})`));
      const full = rows.flatMap((r) => r.full.map((n) => `${n} (${r.shop.name || r.shop.id})`));
      const partsBn = [
        out.length ? `স্টক শেষ, তাই আপনার শপ থেকে সরানো হয়েছে (লিমিটে গোনা হবে না, স্টক এলে নিজে থেকে ফিরবে):\n- ${out.join('\n- ')}` : '',
        back.length ? `আবার স্টকে এসেছে, আপনার শপে ফিরে এসেছে:\n- ${back.join('\n- ')}` : '',
        full.length ? `আবার স্টকে এসেছে, কিন্তু আপনার প্ল্যানের লিমিট ভরা, তাই যোগ হয়নি (চাইলে Products থেকে যোগ করুন):\n- ${full.join('\n- ')}` : '',
      ].filter(Boolean);
      const partsEn = [
        out.length ? `Out of stock, taken off your shop (not counted in your limit, comes back by itself when in stock):\n- ${out.join('\n- ')}` : '',
        back.length ? `Back in stock and back in your shop:\n- ${back.join('\n- ')}` : '',
        full.length ? `Back in stock, but your plan's product limit is full, so it was not added (add it from Products if you like):\n- ${full.join('\n- ')}` : '',
      ].filter(Boolean);
      const text = `${partsBn.join('\n\n')}\n\n${partsEn.join('\n\n')}\n\n${SITE}`;
      const subject = out.length ? `Dorzi: ${out.length} product${out.length === 1 ? '' : 's'} in your shop out of stock` : 'Dorzi: products back in stock in your shop';
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        const html = `<!doctype html><html><body style="margin:0;background:#f3f3f3;font-family:Arial,Helvetica,sans-serif;color:#111"><div style="max-width:560px;margin:0 auto;background:#fff">
  <div style="background:#0b0b0b;padding:20px 24px;color:#D4AF37;font-size:20px;letter-spacing:3px;font-weight:bold">DORZI</div>
  <div style="padding:24px;font-size:15px;line-height:1.7;white-space:pre-wrap">${escH(partsBn.join('\n\n'))}\n\n${escH(partsEn.join('\n\n'))}</div>
  <div style="padding:0 24px 24px"><a href="${escH(SITE)}" style="display:inline-block;background:#D4AF37;color:#000;padding:10px 18px;text-decoration:none;font-weight:bold;border-radius:4px">Open my shop</a></div></div></body></html>`;
        await emailOwners([email], subject, html, text);
      }
      if (shop0.ownerUid) {
        const title = out.length ? `${out.length} product${out.length === 1 ? '' : 's'} out of stock` : 'Back in stock';
        const body = out.length ? `স্টক শেষ: ${out.slice(0, 3).join(', ')}${out.length > 3 ? ' …' : ''}` : `আবার স্টকে: ${[...back, ...full].slice(0, 3).join(', ')}`;
        await pushToUid(token, PROJECT, shop0.ownerUid, title, body, SITE);
      }
    } catch (e) { console.error('shop stock notice', owner, e); }
  }
}

export async function syncShopHolds(token, products) {
  const [shops, plansDoc] = await Promise.all([listAll(token, 'shops'), readOne(token, 'settings/plans').catch(() => null)]);
  const plans = normalizePlans(plansDoc || {});
  const byId = Object.fromEntries(products.map((p) => [String(p.id), p]));
  const limited = (shop) => {
    const f = shop.features || {};
    const all = typeof f.allProducts === 'boolean' ? f.allProducts : shopIsPaid(shop);
    return plans.enabled && shop.planExempt !== true && !all;
  };
  // Basic counts across all of a seller's shops
  const perOwner = {};
  shops.forEach((sh) => { if (sh.ownerUid) perOwner[sh.ownerUid] = (perOwner[sh.ownerUid] || 0) + Object.keys(sh.items || {}).length; });
  const writes = [];
  const notices = [];
  let moved = 0, back = 0;
  for (const shop of shops) {
    if (shop.removed) continue;
    const items = { ...(shop.items || {}) };
    const held = { ...(shop.held || {}) };
    const note = { shop, out: [], back: [], full: [] };
    let changed = false;
    // 1. hidden on the main site: out of the shop (nothing added in its place)
    for (const id of Object.keys(items)) {
      const p = byId[id];
      if (!p || (p.status || 'approved') !== 'hidden') continue;
      held[id] = { price: Number(items[id]) || p.price, at: new Date().toISOString() };
      delete items[id];
      if (shop.ownerUid) perOwner[shop.ownerUid] = Math.max(0, (perOwner[shop.ownerUid] || 0) - 1);
      note.out.push(p.name || id);
      moved += 1;
      changed = true;
    }
    // 2. approved again: back at the old price while there is room
    for (const [id, h] of Object.entries(held)) {
      const p = byId[id];
      if (!p) { delete held[id]; changed = true; continue; }
      if (!forSale(p)) continue;
      if (!limited(shop) || (perOwner[shop.ownerUid] || 0) < plans.freeLimit) {
        items[id] = shopPriceClamp(p.price, Number(h && h.price) || p.price, p);
        if (shop.ownerUid) perOwner[shop.ownerUid] = (perOwner[shop.ownerUid] || 0) + 1;
        note.back.push(p.name || id);
        back += 1;
      } else note.full.push(p.name || id);
      delete held[id];
      changed = true;
    }
    if (changed) writes.push(patch(`shops/${shop.id}`, { items, held }));
    // the Owner's own shop: the Owner already gets the stock email
    if (shop.planExempt !== true && (note.out.length || note.back.length || note.full.length)) notices.push(note);
  }
  for (let i = 0; i < writes.length; i += 400) await commit(token, writes.slice(i, i + 400));
  await notifyShopOwners(token, notices);
  return { moved, back, notified: notices.length };
}

// ---------- the check ----------
async function runCheck(token, { manual = false } = {}) {
  const started = Date.now();
  const state = (await readOne(token, STATE)) || {};
  const [products, costs] = await Promise.all([listAll(token, 'products'), listAll(token, 'productCosts')]);
  const costById = Object.fromEntries(costs.map((c) => [c.id, c]));
  const queue = products.filter((p) => ['approved', 'hidden'].includes(p.status || 'approved') && costById[p.id])
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const startAt = state.cursor ? queue.findIndex((p) => String(p.id) > String(state.cursor)) : 0;
  const todo = startAt < 0 ? [] : queue.slice(startAt);
  const sb = await shopbaseSession().catch(() => null);
  const codes = [...new Set(todo.flatMap((p) => (JSON.stringify(costById[p.id]).match(/https?:[^"\\]+/g) || []).map(mohasagorCode)).filter(Boolean))];
  const mohasagor = codes.length ? await mohasagorStock(process.env, codes).catch(() => new Map()) : new Map();
  const memo = new Map();
  const check = (u) => {
    if (memo.has(u)) return memo.get(u);
    const code = mohasagorCode(u);
    if (code) return Promise.resolve(mohasagor.has(code) ? mohasagor.get(code) : null);
    const slug = selfshopSlug(u), id = shopbaseId(u);
    const job = (slug ? selfshopInStock(slug) : id && sb ? sb(id) : Promise.resolve(null)).catch(() => null);
    memo.set(u, job);
    return job;
  };
  const writes = [];
  const changes = [];
  let last = state.cursor || '';
  let done = 0;
  for (const p of todo) {
    if (Date.now() - started > (manual ? TIME_BUDGET_MS : CRON_BUDGET_MS)) break;
    const cost = costById[p.id];
    const colours = Array.isArray(p.colors) && p.colors.length ? p.colors : ['*'];
    const results = await Promise.all(colours.map(async (c) => {
      const links = linksFor(cost, c === '*' ? '' : c);
      if (!links.length) return [c, null];
      const r = await Promise.all(links.map(check));
      if (r.some((x) => x === true)) return [c, true];
      if (r.length && r.every((x) => x === false)) return [c, false];
      return [c, null]; // unknown: leave as it is
    }));
    const out = { ...(p.supplierOut || {}) };
    const back = { ...(p.backInStock || {}) };
    const before = JSON.stringify([out, back]);
    for (const [c, inStock] of results) {
      if (inStock === false) {
        if (!out[c]) changes.push({ id: p.id, name: p.name, colour: c, what: 'out' });
        out[c] = true; delete back[c];
      } else if (inStock === true && out[c]) {
        if (!back[c]) changes.push({ id: p.id, name: p.name, colour: c, what: 'back' });
        back[c] = true;
      }
    }
    // colours that no longer exist on the product
    Object.keys(out).forEach((c) => { if (c !== '*' && !colours.includes(c)) { delete out[c]; delete back[c]; } });
    // hidden because every colour was out (stock check or Hide all): colours the supplier has again are sold again,
    // and the product goes back on the website by itself (Evan 17 Dec 2026)
    let relive = false;
    if (p.status === 'hidden' && p.autoHidden === true && Object.keys(back).length) {
      Object.keys(back).forEach((c) => { delete out[c]; });
      Object.keys(back).forEach((c) => { delete back[c]; });
      relive = !(out['*'] === true || colours.every((c) => out[c] === true) || totalStock({ ...p, supplierOut: out }) <= 0);
      if (relive) changes.push({ id: p.id, name: p.name, colour: '*', what: 'live' });
    }
    // nothing left to sell (every colour out at the supplier, or 0 pieces on our side): off the website by itself
    const allOut = out['*'] === true || colours.every((c) => out[c] === true) || totalStock({ ...p, supplierOut: out }) <= 0;
    const autoHide = allOut && (p.status || 'approved') === 'approved';
    if (autoHide) changes.push({ id: p.id, name: p.name, colour: '*', what: 'hidden' });
    if (JSON.stringify([out, back]) !== before || autoHide || relive) {
      writes.push(patch(`products/${p.id}`, {
        supplierOut: out, backInStock: back, stockCheckedAt: new Date().toISOString(),
        ...(relive ? { status: 'approved', autoHidden: false, approvedBy: 'stock-check', approvedByName: 'Stock check (back in stock)', approvedAt: new Date().toISOString() } : {}),
        ...(autoHide ? { status: 'hidden', autoHidden: true, hiddenBy: 'stock-check', hiddenByName: 'Stock check (all colours out)', hiddenAt: new Date().toISOString() } : {}),
      }));
    }
    last = String(p.id);
    done += 1;
  }
  const finished = startAt < 0 || done === todo.length;
  const prevChanges = Array.isArray(state.pending) ? state.pending : [];
  const allChanges = [...prevChanges, ...changes].slice(-200);
  writes.push(patch(STATE, {
    cursor: finished ? '' : last,
    pending: finished ? [] : allChanges,
    lastRunAt: new Date().toISOString(),
    ...(finished ? { lastFullRunAt: new Date().toISOString(), shopbase: sb ? 'ok' : (process.env.SHOPBASE_USERNAME ? 'login failed' : 'not set') } : {}),
  }, false));
  await commit(token, writes);
  // shops follow the main site: hidden products leave them, products approved again come back
  let shopsSync = null;
  if (finished) {
    try { shopsSync = await syncShopHolds(token, await listAll(token, 'products')); } catch (e) { console.error('shop holds', e); }
  }
  // one email per full round, only when something changed (the Admin page shows the same list)
  if (finished && allChanges.length && !manual) {
    try {
      const owners = await ownerEmails(token);
      const line = (x) => `${x.name}${x.colour === '*' ? '' : ` (${x.colour})`}`;
      const outs = allChanges.filter((x) => x.what === 'out').map(line);
      const backs = allChanges.filter((x) => x.what === 'back').map(line);
      const hid = allChanges.filter((x) => x.what === 'hidden').map((x) => x.name);
      const live = allChanges.filter((x) => x.what === 'live').map((x) => x.name);
      const text = [outs.length ? `Out of stock at the supplier (shown as Stock out):\n- ${outs.join('\n- ')}` : '', backs.length ? `Back in stock (approve in Admin → Products to sell again):\n- ${backs.join('\n- ')}` : '', hid.length ? `Taken off the website (every colour out, comes back by itself when the supplier has it again):\n- ${hid.join('\n- ')}` : '', live.length ? `Back on the website by itself (the supplier has it again):\n- ${live.join('\n- ')}` : ''].filter(Boolean).join('\n\n');
      await emailOwners(owners, `Dorzi supplier stock: ${outs.length} out, ${backs.length} back${hid.length ? `, ${hid.length} hidden` : ''}${live.length ? `, ${live.length} live again` : ''}`, `<pre style="font:14px/1.5 sans-serif;white-space:pre-wrap">${text.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))}</pre>`, text);
    } catch (e) { console.error('stock email', e); }
  }
  return { shops: shopsSync, done: finished, checked: done, left: finished ? 0 : todo.length - done, total: queue.length, changes, shopbase: sb ? 'ok' : (process.env.SHOPBASE_USERNAME ? 'login failed' : 'not set') };
}

export default async function stock(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const token = await accessToken();
    if (req.method === 'GET') {
      const secret = process.env.CRON_SECRET || '';
      if (!secret || (req.headers.authorization || '') !== `Bearer ${secret}`) return res.status(401).json({ error: 'Not allowed.' });
      return res.status(200).json(await runCheck(token));
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const op = String(body.op || '');
    const id = String(body.id || '');
    // the team check and the product read run together (one wait instead of two)
    const [me, pre] = await Promise.all([
      teamMember(req),
      op !== 'check' && /^[A-Za-z0-9_-]{1,60}$/.test(id) ? readOne(token, `products/${id}`) : Promise.resolve(null),
    ]);
    if (me && me.denied === 'quota') return res.status(503).json({ error: quotaMsg() });
    if (!me || me.denied) return res.status(403).json({ error: `Only the team can use this.${me && me.denied ? ` (${me.denied})` : ''}` });
    if (op === 'check') {
      if (me.role === 'admin') return res.status(403).json({ error: 'Only the Owner or a Manager can run the stock check.' });
      return res.status(200).json(await runCheck(token, { manual: true }));
    }
    if (!/^[A-Za-z0-9_-]{1,60}$/.test(id)) return res.status(400).json({ error: 'Which product?' });
    const p = pre;
    if (!p) return res.status(404).json({ error: 'Product not found.' });
    const now = new Date().toISOString();
    if (op === 'hide') {
      if ((p.status || 'approved') !== 'approved') return res.status(409).json({ error: 'This product is not on the website.' });
      // every colour out at the supplier: it comes back by itself when the supplier has it again (autoHidden)
      const out = p.supplierOut || {};
      const cols = Array.isArray(p.colors) && p.colors.length ? p.colors : ['*'];
      const allOut = out['*'] === true || cols.every((c) => out[c] === true);
      await commit(token, [patch(`products/${id}`, { status: 'hidden', autoHidden: allOut, hiddenBy: me.email, hiddenByName: me.name, hiddenAt: now })]);
      try { await syncShopHolds(token, await listAll(token, 'products')); } catch (e) { console.error('shop holds', e); }
      return res.status(200).json({ ok: true, status: 'hidden' });
    }
    if (op === 'approve') {
      if (!me.canApprove) return res.status(403).json({ error: 'You do not have permission to approve products.' });
      const out = { ...(p.supplierOut || {}) };
      Object.keys(p.backInStock || {}).forEach((c) => { delete out[c]; });
      const data = { supplierOut: out, backInStock: {} };
      if ((p.status || 'approved') === 'hidden') Object.assign(data, { status: 'approved', autoHidden: false, approvedBy: me.email, approvedByName: me.name, approvedAt: now });
      await commit(token, [patch(`products/${id}`, data)]);
      try { await syncShopHolds(token, await listAll(token, 'products')); } catch (e) { console.error('shop holds', e); }
      return res.status(200).json({ ok: true, status: data.status || p.status || 'approved', stillOut: Object.keys(out) });
    }
    return res.status(400).json({ error: 'Unknown request.' });
  } catch (e) {
    console.error('stock', e);
    return res.status(500).json({ error: 'The stock check could not finish. Please try again.' });
  }
}
