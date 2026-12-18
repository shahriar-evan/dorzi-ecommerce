// Orders placed on this device without signing in. They are remembered here (order number + phone) and put on the
// customer's account after the first Google sign-in, so My Orders shows them (server: api/_plan/myorder.js).
import { auth } from './firebase';

const KEY = 'dorzi_guest_orders';
const KEEP_MS = 90 * 24 * 3600 * 1000;

const read = () => {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return (Array.isArray(list) ? list : []).filter((x) => x && x.number && x.phone && Date.now() - (x.at || 0) < KEEP_MS);
  } catch (e) { return []; }
};
const write = (list) => {
  try { if (list.length) localStorage.setItem(KEY, JSON.stringify(list)); else localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
};

export function rememberGuestOrder(number, phone) {
  write([{ number, phone, at: Date.now() }, ...read().filter((x) => x.number !== number)].slice(0, 10));
}

async function ask(orders) {
  const user = auth.currentUser;
  if (!user) throw new Error('sign-in');
  const r = await fetch('/api/plan?action=my-order', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
    body: JSON.stringify({ orders: orders.map(({ number, phone }) => ({ number, phone })) }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !Array.isArray(j.results)) throw new Error(j.error || 'server');
  return j.results;
}

// After sign-in. Answered orders leave the device list; a failed request keeps them for the next visit.
export async function linkGuestOrders() {
  const list = read();
  if (!list.length) return;
  const done = new Set((await ask(list)).map((x) => x.number));
  write(read().filter((x) => !done.has(x.number)));
}

// Order Tracking: code + phone. Returns { linked, order }; throws bad-code | bad-phone | no-match | too-fast | server.
export async function trackOrder(code, phone) {
  const number = String(code || '').trim().toUpperCase();
  const ph = String(phone || '').replace(/[\s()-]/g, '');
  if (!/^KYV-[0-9]{6}-[0-9]{4}$/.test(number)) throw new Error('bad-code');
  if (!/^[+]?[0-9]{7,15}$/.test(ph)) throw new Error('bad-phone');
  const [r] = await ask([{ number, phone: ph }]);
  if (!r || !r.ok) throw new Error('no-match');
  return r;
}
