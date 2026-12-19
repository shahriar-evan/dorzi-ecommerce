// Orders placed without signing in, put on the customer's account later (My Orders).
//   POST /api/plan?action=my-order  body { orders: [{ number, phone }] } (≤ 10)
//     → { results: [{ number, ok, linked, order? }] }
// Signed in (Firebase ID token): guest orders are linked as below. Not signed in (no Authorization header): only the short
// view, nothing is written (My Orders on the device that placed the order).
// The order number AND the phone on the order must match (the same answer for "no such order" and "wrong phone").
//   * order without an account (guest)  → uid + email of the caller are saved on it, so the normal "my orders" rules apply
//   * order already on this account     → linked: true, nothing is written
//   * order of another account          → never moved; a short view without name / address / phone / staff names is sent back
import { PROJECT, FS, accessToken, getOrder } from '../_sslc.js';

const lastTen = (p) => String(p || '').replace(/\D/g, '').slice(-10);
const clip = (s, n) => String(s == null ? '' : s).slice(0, n);

// 20 WRONG order checks in 10 minutes per account and per visitor (per server instance), so phone + code cannot be guessed
const recent = new Map();
function tooMany(key, add) {
  const now = Date.now();
  const list = (recent.get(key) || []).filter((t) => now - t < 600000);
  if (list.length + add > 20) { recent.set(key, list); return true; }
  for (let i = 0; i < add; i++) list.push(now);
  if (recent.size > 5000) recent.clear();
  recent.set(key, list);
  return false;
}
// right answers do not count (they are taken first and given back, so many requests at once cannot pass the limit)
const giveBack = (key, n) => { const l = recent.get(key); if (l && n) l.splice(-n, n); };

// Firestore accepts the login token only when it is real; the rules let a person read only their own users/{uid}
async function caller(req) {
  const auth = req.headers.authorization || '';
  const idToken = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  let claims = {};
  try { claims = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString('utf8')); } catch (e) { /* bad token */ }
  const uid = String(claims.sub || claims.user_id || '');
  if (!/^[A-Za-z0-9]{10,128}$/.test(uid)) return null;
  const r = await fetch(`${FS}/documents/users/${uid}?mask.fieldPaths=updatedAt`, { headers: { Authorization: `Bearer ${idToken}` } });
  if (!r.ok && r.status !== 404) return null;
  return { uid, email: String(claims.email || '').toLowerCase() };
}

const view = (o) => ({
  id: o.id, orderNumber: o.id, createdAt: o.createdAt || '', status: o.status || 'Pending',
  paymentMethod: o.paymentMethod || '', paymentStatus: o.paymentStatus || '', deliveryArea: o.deliveryArea || '',
  total: Number(o.total) || 0, advancePaid: Number(o.advancePaid) || 0,
  items: (Array.isArray(o.items) ? o.items : []).slice(0, 30).map((it) => ({ name: clip(it.name, 120), quantity: Number(it.quantity) || 1, size: clip(it.size, 20), color: clip(it.color, 40), category: clip(it.category, 40), image: /^https:\/\//.test(String(it.image || '')) ? clip(it.image, 400) : '' })),
  tracking: o.tracking ? { status: clip(o.tracking.status, 40), courier: clip(o.tracking.courier, 60), trackingId: clip(o.tracking.trackingId, 80), link: /^https:\/\//.test(String(o.tracking.link || '')) ? clip(o.tracking.link, 400) : '', items: (Array.isArray(o.tracking.items) ? o.tracking.items : []).slice(0, 30).map((x) => clip(x, 160)) } : null,
  history: (Array.isArray(o.history) ? o.history : []).slice(-20).map((h) => ({ status: clip(h && h.status, 60), at: clip(h && h.at, 40) })),
});

// exists: true only guards against a deleted order; two accounts with the same code + phone = the last one keeps it
async function putOnAccount(number, me) {
  const fields = { uid: { stringValue: me.uid }, ...(me.email ? { email: { stringValue: me.email } } : {}) };
  const r = await fetch(`${FS}/documents:commit`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes: [{
      update: { name: `projects/${PROJECT}/databases/(default)/documents/orders/${number}`, fields },
      updateMask: { fieldPaths: Object.keys(fields) },
      currentDocument: { exists: true },
    }] }),
  });
  if (!r.ok) throw new Error('Could not link the order.');
}

export default async function myOrder(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only.' });
  let body = req.body || {};
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const asked = (Array.isArray(body.orders) ? body.orders : []).slice(0, 10)
    .map((x) => ({ number: String((x && x.number) || '').trim().toUpperCase(), phone: lastTen(x && x.phone) }))
    .filter((x) => /^KYV-[0-9]{6}-[0-9]{4}$/.test(x.number) && x.phone.length >= 7);
  if (!asked.length) return res.status(400).json({ error: 'bad-order' });
  try {
    const guest = !req.headers.authorization;
    const me = guest ? null : await caller(req);
    if (!guest && !me) return res.status(401).json({ error: 'sign-in' });
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x';
    const keys = [`i:${ip}`, ...(me ? [`u:${me.uid}`] : [])];
    if (keys.some((k) => tooMany(k, asked.length))) return res.status(429).json({ error: 'too-fast' });
    const results = [];
    for (const { number, phone } of asked) {
      const o = await getOrder(number);
      if (!o || lastTen((o.customer || {}).phone) !== phone) { results.push({ number, ok: false }); continue; }
      if (guest) { results.push({ number, ok: true, linked: false, order: view(o) }); continue; }
      if (!o.uid) { await putOnAccount(number, me); results.push({ number, ok: true, linked: true, order: view(o) }); continue; }
      results.push({ number, ok: true, linked: o.uid === me.uid, order: view(o) });
    }
    keys.forEach((k) => giveBack(k, results.filter((x) => x.ok).length));
    return res.status(200).json({ results });
  } catch (e) {
    console.error('my-order', e);
    return res.status(500).json({ error: 'server' });
  }
}
