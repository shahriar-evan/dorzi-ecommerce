// Orders placed on this device without signing in (server: api/_plan/myorder.js). Evan 19 Dec 2026:
//   * signed out: My Orders on this device always shows them (they stay here for a year, also after a sign-in)
//   * first Google sign-in: they join that account (uid is noted here), on any device
//   * another account on this device never gets orders that already joined an account
// Saved as [{ number, phone, at, uid? }].
import { auth } from './firebase';

const KEY = 'dorzi_guest_orders';
const KEEP_MS = 365 * 24 * 3600 * 1000;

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
  const old = read();
  const same = old.find((x) => x.number === number);
  write([{ at: Date.now(), ...same, number, phone }, ...old.filter((x) => x.number !== number)].slice(0, 10));
}

// signedIn false = only look (no login token is sent, nothing is linked)
async function ask(orders, signedIn) {
  const user = signedIn ? auth.currentUser : null;
  if (signedIn && !user) throw new Error('sign-in');
  const r = await fetch('/api/plan?action=my-order', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(user ? { Authorization: `Bearer ${await user.getIdToken()}` } : {}) },
    body: JSON.stringify({ orders: orders.map(({ number, phone }) => ({ number, phone })) }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !Array.isArray(j.results)) throw new Error(j.error || 'server');
  return j.results;
}

// After sign-in: orders of this device that are on no account yet join this one. A failed request tries again next visit.
export async function linkGuestOrders(uid) {
  const list = read().filter((x) => !x.uid);
  if (!list.length) return;
  const got = new Map((await ask(list, true)).map((x) => [x.number, x]));
  write(read().map((x) => {
    const r = got.get(x.number);
    return r && r.ok ? { ...x, uid: r.linked ? uid : 'other' } : x;
  }));
}

// Signed out: the orders of this device with their status now (newest first); customer = only the phone typed here
export async function loadDeviceOrders() {
  const list = read();
  if (!list.length) return [];
  const got = new Map((await ask(list, false)).filter((x) => x.ok).map((x) => [x.number, x.order]));
  return list.filter((x) => got.has(x.number)).map((x) => ({ ...got.get(x.number), customer: { phone: x.phone } }));
}

// Code + phone. Signed in: joins the account when it is on none; signed out: remembered on this device. Returns { linked, order }; throws bad-code | bad-phone | no-match | too-fast | server.
export async function trackOrder(code, phone) {
  const number = String(code || '').trim().toUpperCase();
  const ph = String(phone || '').replace(/[\s()-]/g, '');
  if (!/^KYV-[0-9]{6}-[0-9]{4}$/.test(number)) throw new Error('bad-code');
  if (!/^[+]?[0-9]{7,15}$/.test(ph)) throw new Error('bad-phone');
  const signedIn = !!auth.currentUser;
  const [r] = await ask([{ number, phone: ph }], signedIn);
  if (!r || !r.ok) throw new Error('no-match');
  if (!signedIn) rememberGuestOrder(number, ph);
  return r;
}
