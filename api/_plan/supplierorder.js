// Sends the dropshipping.com.bd (Mohasagor) part of an order to the supplier and reads its tracking.
//   POST /api/plan?action=supplier-order  Owner / Manager  { op, id, ... }
//     op 'preview'  what would be sent, the matched city / area and every reason it cannot be sent. Sends nothing.
//     op 'send'     { cityId, subCityId }  REAL order: their API has no test mode, it goes straight to packing.
//     op 'found'    { orderNo }  after an unclear answer: the order is there under this number
//     op 'reset'    Owner only: after an unclear answer it is NOT there (or they cancelled it), so it may be sent again
//     op 'status'   { force }    reads status + tracking of every open sent order (at most once an hour; force: 2 minutes)
//
// Never the same order twice: supplierOrders/{order} (server only) is created BEFORE the request and can be created only
// once. No clear answer = it stays 'unknown' and sending stays blocked until someone looked in the supplier's panel.
// The customer reads tracking from orders/{id}.tracking: never the supplier's name or our cost.
import { FS, accessToken, getOrder } from '../_sslc.js';
import { photoSupplier } from '../../src/data/catalog.js';
import { teamMember, readOne, commit, patch, fromDoc } from './stock.js';
import { mohasagorCode, mohasagorPrices, mohasagorVariants, mohasagorCities, mohasagorSend, mohasagorStatus, buildMohasagorOrder } from './supplierapi.js';

export const SUPPLY_KEY = 'dropshipping_com_bd'; // supplierKey('dropshipping.com.bd') in src/orders.js
const DAY = 86400000;
const bad = (message, status = 400) => Object.assign(new Error(message), { status });
const num = (v) => Number(v) || 0;
const same = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9\u0980-\u09ff]/g, '');

// ---------- address -> their city + area ----------
const OLD_NAMES = { barishal: 'barisal', bogura: 'bogra', brahmanbaria: 'bbaria', chattogram: 'chittagong', gopalganj: 'gopalgonj', jhalakathi: 'jhalokathi', jhenaidah: 'jhenidah', khagrachhari: 'khagrachari', munshiganj: 'munsiganj', narsingdi: 'narshingdi', netrokona: 'netrakona', chapainawabganj: 'chapainawabganj' };
const area = (t) => same(String(t || '').replace(/\([^)]*\)/g, ' ').replace(/\b(sadar|upazila|thana|model|city|tso)\b/gi, ' '));

export function parseAddress(text) {
  const out = {};
  String(text || '').split('\n').forEach((line) => { const m = line.match(/^\s*(House\/Road|Area|Zone|City)\s*:\s*(.*)$/i); if (m) out[m[1].toLowerCase()] = m[2].trim(); });
  return out;
}
// { cityId, subCityId, exact }: exact only when an area of that city has the same name; anything else a person must pick
export function matchCity(cities, address) {
  const a = parseAddress(address);
  const want = OLD_NAMES[same(a.city)] || same(a.city);
  if (!want) return { cityId: null, subCityId: null, exact: false };
  // Dhaka is two entries at the supplier: the city (৳60) and the sub-city (Savar, Dohar ... ৳100)
  const list = cities.filter((c) => same(c.name) === want || (want === 'dhaka' && same(c.name) === 'dhakasubcity'));
  for (const t of [a.zone, a.area]) {
    if (!area(t)) continue;
    const hits = list.flatMap((c) => (c.sub_cities || []).filter((s) => area(s.name) === area(t)).map((s) => ({ cityId: c.city_id, subCityId: s.sub_city_id, exact: true })));
    if (hits.length && new Set(hits.map((h) => h.cityId)).size === 1) return hits[0];
  }
  // the district's main town ("Bogra Sadar") for a "... Sadar" zone
  if (/sadar/i.test(a.zone || '')) {
    const hit = list.flatMap((c) => (c.sub_cities || []).filter((s) => /sadar/i.test(s.name)).map((s) => ({ cityId: c.city_id, subCityId: s.sub_city_id, exact: true })));
    if (hit.length === 1) return hit[0];
  }
  return { cityId: (list.find((c) => same(c.name) === want) || {}).city_id || null, subCityId: null, exact: false };
}

// ---------- money of this supplier's parcel ----------
const linkFor = (c, colour) => {
  const cl = (c && c.colorLinks) || {};
  const k = Object.keys(cl).find((x) => x.toLowerCase() === String(colour || '').trim().toLowerCase());
  return (k && cl[k]) || (c && c.supplierLink) || '';
};
export const codeOf = (item, costs) => mohasagorCode(linkFor(costs[String(item.id)], item.color));

// Every parcel gets its share of the products' price after discounts (by value, like splitByParcel at the checkout) and an
// equal share of the delivery charge. Paid in full: the courier takes 0. Cash on Delivery: the products' price only,
// because the delivery charge must already be in.
export function parcelMoney(order, costs) {
  const problems = [];
  const items = Array.isArray(order.items) ? order.items : [];
  const groups = {};
  items.forEach((it) => {
    const key = codeOf(it, costs) ? SUPPLY_KEY : (photoSupplier(it) || 'other');
    const g = groups[key] || (groups[key] = { value: 0, units: 0 });
    g.value += num(it.price) * num(it.quantity); g.units += num(it.quantity);
  });
  const keys = Object.keys(groups).sort((a, b) => groups[b].units - groups[a].units);
  const goods = keys.reduce((n, k) => n + groups[k].value, 0);
  const net = num(order.subtotal) - num(order.discount) - num(order.coupon && order.coupon.amount) - num(order.lookOff && order.lookOff.amount);
  const ship = num(order.shipping);
  if (Math.abs(goods - num(order.subtotal)) > 0.5 || Math.abs(net + ship - num(order.total)) > 0.5) problems.push('The order total does not match its products. Send this one by hand.');
  let left = Math.round(net); let shipLeft = Math.round(ship);
  const share = {};
  keys.forEach((k, i) => {
    const last = i === keys.length - 1;
    const s = { net: last ? left : Math.round((net * groups[k].value) / (goods || 1)), shipping: last ? shipLeft : Math.floor(ship / keys.length) };
    left -= s.net; shipLeft -= s.shipping; share[k] = s;
  });
  const mine = share[SUPPLY_KEY] || { net: 0, shipping: 0 };
  const full = order.paymentStatus === 'Paid';
  if (!full && order.paymentMethod !== 'Cash on Delivery') problems.push('The customer has not paid this order yet.');
  if (!full && order.paymentMethod === 'Cash on Delivery' && ship > 0 && num(order.advancePaid) < ship) problems.push('The delivery charge is not received yet.');
  const value = groups[SUPPLY_KEY] ? groups[SUPPLY_KEY].value : 0;
  const total = mine.net + mine.shipping;
  return { problems, parcels: keys.length, shipping: mine.shipping, discount: value - mine.net, total, paid: full ? total : mine.shipping, collect: full ? 0 : mine.net };
}

const phone11 = (p) => String(p || '').replace(/\D/g, '').replace(/^880/, '0').replace(/^1/, '01');

// Everything about one order, from data already read. info: { <code>: { available, cost, variants } }
export function prepare(env, { order, costs, info, cities, cityId, subCityId }) {
  const items = (Array.isArray(order.items) ? order.items : []).filter((it) => codeOf(it, costs));
  const money = parcelMoney(order, costs);
  const problems = [...money.problems];
  const lines = items.map((it) => {
    const code = codeOf(it, costs);
    const p = info[code] || {};
    const label = `${it.name}${it.size && it.size !== 'Standard' ? ` (${it.size})` : ''}${it.color ? ` ${it.color}` : ''}`;
    if (!p.available) problems.push(`${label}: not available at the supplier now.`);
    const vs = p.variants;
    let variantId = null;
    if (!vs) problems.push(`${label}: its sizes could not be read from the supplier. Try again in a minute, or send it by hand.`);
    else if (vs.length) {
      const colour = (v) => /colou?r/i.test(v.attribute);
      if (vs.some(colour) && vs.some((v) => !colour(v))) problems.push(`${label}: has sizes and colours together. Send it by hand.`);
      else {
        const want = same(vs.some(colour) ? it.color : it.size);
        const hit = vs.find((v) => want && same(v.value) === want);
        if (hit) variantId = hit.id; else problems.push(`${label}: the supplier has no such size / colour.`);
      }
    }
    return { code: Number(code), name: it.name, label, quantity: num(it.quantity), price: num(it.price), cost: num(p.cost), hasVariants: !!(vs && vs.length), variantId };
  });
  const guess = matchCity(cities, order.customer && order.customer.address);
  const picked = cityId && subCityId ? { cityId: Number(cityId), subCityId: Number(subCityId), exact: true } : guess;
  const city = cities.find((c) => c.city_id === picked.cityId) || null;
  const built = buildMohasagorOrder(env, {
    invoiceNo: order.id || order.orderNumber,
    customer: { name: order.customer && order.customer.name, phone: phone11(order.customer && order.customer.phone), address: String((order.customer && order.customer.address) || '').split('\n').map((s) => s.trim()).filter(Boolean).join(', ') },
    city, subCityId: picked.subCityId, items: lines, shipping: money.shipping, discount: money.discount, paid: money.paid,
    note: String((order.customer && order.customer.notes) || '').slice(0, 300),
  });
  // a missing variant is already said above in better words
  built.problems.forEach((t) => { if (!/choose a size|buying price is missing/.test(t)) problems.push(t); });
  const uniqueProblems = [...new Set(problems)];
  return {
    body: built.body, problems: uniqueProblems, city: picked,
    // only the area is missing: the page asks for it, everything else is fine
    onlyArea: uniqueProblems.length > 0 && uniqueProblems.every((t) => t === 'Choose the city and area.'),
    items: lines.map((l) => ({ name: l.label, quantity: l.quantity, price: l.price, cost: l.cost })),
    money: { ...money, problems: undefined, cost: lines.reduce((n, l) => n + l.cost * l.quantity, 0), courier: city ? num(city.delivery_charge) : null },
  };
}

// ---------- reading what prepare() needs ----------
// sizes and the city list almost never change and the supplier allows 5 requests a minute: kept in supplierCache (server only)
async function cached(token, key, maxAge, run) {
  const hit = await readOne(token, `supplierCache/${key}`);
  if (hit && Date.now() - Date.parse(hit.at) < maxAge) return JSON.parse(hit.data);
  let data;
  try { data = await run(); } catch (e) { if (hit) return JSON.parse(hit.data); throw e; }
  if (data) await commit(token, [patch(`supplierCache/${key}`, { at: new Date().toISOString(), data: JSON.stringify(data) }, false)]);
  return data;
}

async function gather(token, order, env) {
  const costs = {};
  await Promise.all([...new Set((order.items || []).map((it) => String(it.id)))].map(async (id) => { costs[id] = /^[A-Za-z0-9_-]{1,60}$/.test(id) ? await readOne(token, `productCosts/${id}`) : null; }));
  const codes = [...new Set((order.items || []).map((it) => codeOf(it, costs)).filter(Boolean))];
  if (!codes.length) throw bad('Nothing in this order comes from dropshipping.com.bd.');
  const cities = await cached(token, 'mohasagor_cities', 30 * DAY, () => mohasagorCities(env));
  const info = await mohasagorPrices(env, codes);
  for (const code of codes) {
    if (!info[code]) { info[code] = {}; continue; }
    try { info[code].variants = await cached(token, `mohasagor_${code}`, 7 * DAY, () => mohasagorVariants(env, code, info[code].updatedAt)); } catch (e) { console.error('supplier sizes', code, e.message); }
  }
  return { costs, info, cities };
}

// ---------- status + tracking ----------
export const DONE = [5, 6, 7, 9];
const CUSTOMER_TEXT = { 8: 'Packing', 4: 'With the courier', 5: 'Delivered', 7: 'Returned', 9: 'Returned' };
export function trackingFor(s, items) {
  const code = num(s.status_code);
  if (code === 6) return null; // cancelled at the supplier: the team sends it again or calls, the customer is not told by a page
  const link = [s.memo_no, s.tracking_link].map(String).find((u) => /^https:\/\/[^\s"'<>]+$/.test(u)) || '';
  return { status: CUSTOMER_TEXT[code] || 'Preparing', courier: String(s.courier || '').slice(0, 60), trackingId: String(s.tracking_id || '').slice(0, 80), link: link.slice(0, 400), items: items || [], updatedAt: new Date().toISOString() };
}

async function openSent(token) {
  const r = await fetch(`${FS}/documents:runQuery`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'supplierOrders' }], where: { fieldFilter: { field: { fieldPath: 'open' }, op: 'EQUAL', value: { booleanValue: true } } }, limit: 200 } }),
  });
  if (!r.ok) throw new Error('Could not read the sent orders.');
  return (await r.json()).filter((x) => x.document).map((x) => fromDoc(x.document));
}

// what changed since the last look, as Firestore writes
export function statusWrites(sent, rows) {
  const byId = new Map(rows.map((r) => [String(r.invoice_no), r]));
  const writes = [];
  sent.forEach((d) => {
    const s = byId.get(d.supplierOrder);
    if (!s) return;
    const code = num(s.status_code);
    const now = [code, s.courier || '', s.tracking_id || '', s.memo_no || '', s.review || ''].join('|');
    if (now === d.seen) return;
    writes.push(patch(`supplierOrders/${d.id}`, { seen: now, code, status: String(s.status || ''), review: String(s.review || ''), open: !DONE.includes(code), statusAt: new Date().toISOString() }));
    writes.push(patch(`orders/${d.id}`, { tracking: trackingFor(s, d.items) }));
  });
  return writes;
}

export async function refreshSupplierOrders(token, env, { minAge = 3600000 } = {}) {
  if (!env.MOHASAGOR_API_KEY) return { checked: 0 };
  const last = await readOne(token, 'supplierCache/mohasagor_status');
  if (last && Date.now() - Date.parse(last.at) < minAge) return { checked: 0, at: last.at };
  const at = new Date().toISOString();
  await commit(token, [patch('supplierCache/mohasagor_status', { at }, false)]);
  const sent = (await openSent(token)).filter((d) => /^M\d+$/.test(String(d.supplierOrder || '')));
  let changed = 0;
  for (let i = 0; i < sent.length; i += 50) {
    const part = sent.slice(i, i + 50);
    const writes = statusWrites(part, await mohasagorStatus(env, part.map((d) => d.supplierOrder)));
    // one by one per order, so an order deleted by the Owner does not stop the others
    for (let k = 0; k < writes.length; k += 2) { try { await commit(token, writes.slice(k, k + 2)); changed += 1; } catch (e) { console.error('supplier status', e.message); } }
  }
  return { checked: sent.length, changed, at };
}

const sentWrites = (id, me, sent, items, cost) => {
  const at = new Date().toISOString();
  const placed = patch(`orderSupply/${id}`, { updatedAt: at, placed: { [SUPPLY_KEY]: { supplierName: 'dropshipping.com.bd', orderNo: sent.orderId, cost, at, by: me.email, byName: me.name } } }, false);
  placed.updateMask.fieldPaths = ['updatedAt', `placed.${SUPPLY_KEY}`]; // other suppliers' marks stay
  return [
    patch(`supplierOrders/${id}`, { state: 'sent', supplierOrder: sent.orderId, status: sent.status, review: sent.review, open: true, sentAt: at }),
    placed,
    patch(`orders/${id}`, { tracking: trackingFor({ status_code: 3 }, items) }),
  ];
};
async function saveSent(token, writes) {
  try { await commit(token, writes); } catch (e) { await new Promise((r) => setTimeout(r, 1500)); await commit(token, writes); }
}

const stateView = (d) => (d ? { state: d.state, supplierOrder: d.supplierOrder || '', status: d.status || '', review: d.review || '', code: num(d.code), at: d.sentAt || d.at || '', byName: d.byName || '' } : null);

export default async function supplierOrder(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    const me = await teamMember(req);
    if (me && me.denied === 'quota') return res.status(503).json({ error: 'The database limit for today is used up. Please try again later.' });
    if (!me || me.denied || !['owner', 'manager'].includes(me.role)) return res.status(403).json({ error: 'Only the Owner or a Manager can use this.' });
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const env = process.env;
    const token = await accessToken();
    if (body.op === 'status') return res.status(200).json(await refreshSupplierOrders(token, env, { minAge: body.force ? 120000 : 3600000 }));

    const order = await getOrder(String(body.id || ''));
    if (!order) throw bad('Order not found.', 404);
    const lockPath = `supplierOrders/${order.id}`;
    const [lock, supply] = await Promise.all([readOne(token, lockPath), readOne(token, `orderSupply/${order.id}`)]);
    const marked = !!(supply && supply.placed && supply.placed[SUPPLY_KEY]);

    if (body.op === 'reset') {
      if (me.role !== 'owner') throw bad('Only the Owner can do this.', 403);
      const stuck = lock && (lock.state === 'unknown' || (lock.state === 'sending' && Date.now() - Date.parse(lock.at) > 120000));
      if (!lock || !(stuck || (lock.state === 'sent' && num(lock.code) === 6))) throw bad('This order cannot be sent again.', 409);
      const writes = [{ delete: patch(lockPath, {}).update.name }];
      if (marked) { const w = patch(`orderSupply/${order.id}`, { updatedAt: new Date().toISOString() }); w.updateMask.fieldPaths.push(`placed.${SUPPLY_KEY}`); writes.push(w); }
      await commit(token, writes);
      return res.status(200).json({ ok: true });
    }
    if (body.op === 'found') {
      const no = String(body.orderNo || '').trim().toUpperCase();
      if (!/^M\d{3,12}$/.test(no)) throw bad('The order number looks like M74560.');
      if (!lock || lock.state === 'sent') throw bad('Nothing is waiting for a number here.', 409);
      const row = (await mohasagorStatus(env, [no]))[0];
      if (!row || phone11(row.customer_phone) !== phone11(order.customer && order.customer.phone)) throw bad(`${no} is not this customer's order at dropshipping.com.bd.`, 409);
      await saveSent(token, sentWrites(order.id, me, { orderId: no, status: String(row.status || ''), review: String(row.review || '') }, lock.items || [], num(lock.cost)));
      return res.status(200).json({ ok: true, orderId: no });
    }

    if (body.op !== 'preview' && body.op !== 'send') throw bad('Unknown op.');
    if (lock) {
      if (body.op === 'send') throw bad(lock.state === 'sent' ? `Already sent: ${lock.supplierOrder}.` : 'This order was already sent once without a clear answer. Look in the dropshipping.com.bd panel first.', 409);
      return res.status(200).json({ sent: stateView(lock) });
    }
    if (marked) {
      if (body.op === 'send') throw bad('This order is already marked as ordered at dropshipping.com.bd.', 409);
      return res.status(200).json({ marked: true });
    }
    const data = await gather(token, order, env);
    const p = prepare(env, { order, ...data, cityId: body.cityId, subCityId: body.subCityId });
    if (body.op === 'preview') {
      return res.status(200).json({ ...p, body: undefined, cities: data.cities.map((c) => ({ id: c.city_id, name: String(c.name).trim(), charge: num(c.delivery_charge), areas: (c.sub_cities || []).filter((s) => /[a-z\u0980-\u09ff]/i.test(s.name)).map((s) => [s.sub_city_id, String(s.name).trim()]) })) });
    }
    if (order.status !== 'Processing') throw bad('Confirm the order first.', 409);
    if (p.problems.length) throw bad(p.problems.join('\n'), 409);

    const names = p.items.map((i) => `${i.name} ×${i.quantity}`);
    try {
      await commit(token, [{ ...patch(lockPath, { state: 'sending', at: new Date().toISOString(), by: me.email, byName: me.name, items: names, cost: p.money.cost, collect: p.money.collect, open: false }), currentDocument: { exists: false } }]);
    } catch (e) { throw /\(409\)/.test(e.message) ? bad('This order is already being sent.', 409) : e; }

    const sent = await mohasagorSend(env, p.body);
    if (sent.rejected) {
      await commit(token, [{ delete: patch(lockPath, {}).update.name }]);
      throw bad(`dropshipping.com.bd did not take the order: ${sent.message}`, 409);
    }
    if (!sent.orderId) {
      await commit(token, [patch(lockPath, { state: 'unknown', review: String(sent.message || '').slice(0, 300) })]);
      return res.status(200).json({ ok: false, unknown: true });
    }
    try { await saveSent(token, sentWrites(order.id, me, sent, names, p.money.cost)); } catch (e) {
      console.error('supplier order sent but not saved', order.id, sent.orderId, e.message);
      return res.status(200).json({ ok: true, ...sent, notSaved: true });
    }
    return res.status(200).json({ ok: true, ...sent });
  } catch (e) {
    console.error('supplier-order', e.message);
    const status = [400, 403, 404, 409, 429].includes(e.status) ? e.status : 502;
    return res.status(status).json({ error: e.message || 'Something went wrong.' });
  }
}
