// bKash Send Money to the Owner's personal number, checked by its SMS (Evan 13 Dec 2026).
// An Android phone with the Owner's bKash SIM runs an "SMS to URL" forwarding app. Every bKash SMS it gets is POSTed here:
//   POST /api/plan?action=bkash-sms&key=BKASH_SMS_KEY   body: JSON { text | message | body, from? } or the SMS as plain text
// Only "You have received Tk X from 01XXXXXXXXX ... TrxID XXXXXXXXXX" is kept, as bkashSms/{TrxID} { amount, sender, at }
// (no balance, no other SMS). Clients can never read or write bkashSms (rules); the order rules read it with get():
// a Send Money order is accepted only when its TrxID is here, came in the last 2 days, covers the amount due, and
// bkashClaims/{TrxID} is created in the same write (create-only, so one TrxID pays one order).
//   POST /api/plan?action=bkash-check  public, body { trxId, amount }: a friendly answer for the checkout before it
//   places the order: { ok: true } or { ok: false, reason: 'not-found' | 'used' | 'low' | 'old' }
import crypto from 'crypto';
import { FS, accessToken, val } from '../_sslc.js';

const TRX_RE = /^[A-Z0-9]{8,12}$/;
const KEEP_MS = 2 * 24 * 3600 * 1000; // same window as firestore.rules (2 days)

function sameKey(a, b) {
  const x = Buffer.from(String(a || '')); const y = Buffer.from(String(b || ''));
  return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y);
}

// "You have received Tk 1,500.00 from 01712345678. Ref abc. Fee Tk 0.00. Balance Tk 2,345.00. TrxID 9H7K2LM3QA at 13/12/2026 22:30"
export function parseBkashSms(text) {
  const t = String(text || '').replace(/\s+/g, ' ');
  const got = t.match(/received\s+Tk\.?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s+from\s+(\+?(?:88)?01[3-9][0-9]{8})/i);
  const trx = t.match(/TrxID[:\s]*([A-Z0-9]{8,12})\b/i);
  if (!got || !trx) return null;
  const amount = Number(got[1].replace(/,/g, ''));
  if (!(amount > 0)) return null;
  return { amount, sender: got[2].replace(/^\+?88/, ''), trxId: trx[1].toUpperCase() };
}

async function readBody(req) {
  let b = req.body;
  if (b && typeof b === 'object' && !Buffer.isBuffer(b)) return b;
  if (Buffer.isBuffer(b)) b = b.toString('utf8');
  if (typeof b === 'string') { try { return JSON.parse(b); } catch (e) { return { text: b }; } }
  return {};
}

export async function bkashSms(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only.' });
  const secret = process.env.BKASH_SMS_KEY || '';
  if (!secret) return res.status(503).json({ error: 'BKASH_SMS_KEY is not set in Vercel.' });
  if (!sameKey(req.query && req.query.key, secret)) return res.status(401).json({ error: 'bad-key' });
  const body = await readBody(req);
  const text = String(body.text || body.message || body.body || body.msg || '').slice(0, 1000);
  const sms = parseBkashSms(text);
  if (!sms) return res.json({ ok: true, kept: false }); // not a "received" SMS: ignored (200 so the app does not retry)
  try {
    const token = await accessToken();
    const r = await fetch(`${FS}/documents/bkashSms?documentId=${encodeURIComponent(sms.trxId)}`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: {
        amount: { doubleValue: sms.amount }, sender: { stringValue: sms.sender }, at: { timestampValue: new Date().toISOString() },
      } }),
    });
    if (!r.ok && r.status !== 409) return res.status(500).json({ error: 'save-failed' });
    return res.json({ ok: true, kept: true, trxId: sms.trxId, amount: sms.amount });
  } catch (e) {
    return res.status(500).json({ error: 'server' });
  }
}

const recent = new Map();
function tooFast(ip) {
  const now = Date.now();
  const list = (recent.get(ip) || []).filter((t) => now - t < 60000);
  if (list.length >= 15) { recent.set(ip, list); return true; }
  list.push(now); recent.set(ip, list);
  if (recent.size > 5000) recent.clear();
  return false;
}

export async function bkashCheck(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only.' });
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x';
  if (tooFast(ip)) return res.status(429).json({ ok: false, reason: 'too-fast' });
  const body = await readBody(req);
  const trxId = String(body.trxId || '').trim().toUpperCase();
  const amount = Number(body.amount) || 0;
  if (!TRX_RE.test(trxId)) return res.status(400).json({ ok: false, reason: 'not-found' });
  try {
    const token = await accessToken();
    const h = { headers: { Authorization: `Bearer ${token}` } };
    const s = await fetch(`${FS}/documents/bkashSms/${trxId}`, h);
    if (!s.ok) return res.json({ ok: false, reason: 'not-found' });
    const f = (await s.json()).fields || {};
    if (Date.now() - Date.parse(val(f.at) || 0) > KEEP_MS) return res.json({ ok: false, reason: 'old' });
    if (Number(val(f.amount) || 0) + 0.001 < amount) return res.json({ ok: false, reason: 'low', got: Number(val(f.amount) || 0) });
    const c = await fetch(`${FS}/documents/bkashClaims/${trxId}`, h);
    if (c.ok) return res.json({ ok: false, reason: 'used' });
    return res.json({ ok: true });
  } catch (e) {
    return res.status(500).json({ ok: false, reason: 'server' });
  }
}
