// /api/plan?action=set-plan (see api/plan.js): the Owner or a Manager changes a shop owner's plan by hand, e.g. after
// the seller paid on WhatsApp / by hand: Basic, Pro or Premium, for N days, with the amount received (saved in their
// Billing History as a manual payment).
// Body: { uid, tier: 'free' | 'pro' | 'premium', days (0-366), amount (taka, 0 = free), note }
//  - pro / premium: tier set exactly (also Premium -> Pro); paidUntil = max(now, current end) + days (days 0 = keep the
//    current end date, only change the level)
//  - free (Basic): a running Pro / Premium ends now; while Basic is charged and days > 0, Basic is paid for N days
// tier / paidUntil / basicUntil stay server-written (firestore.rules hard rule).
import { PROJECT, FS, accessToken } from '../_sslc.js';
import { syncShops, syncBasic, readDoc, readPlans } from '../_plans.js';
import { ownerEmails } from '../_owners.js';
import { toMillis, effectiveTier, basicCharging } from '../../src/data/priceCheck.js';

export const config = { maxDuration: 30 };
const DOCS = `projects/${PROJECT}/databases/(default)/documents`;
const str = (s) => ({ stringValue: String(s || '').slice(0, 200) });

export default async function setPlan(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    // who is asking: the Owner or an active Manager (checked with the server key; the token proves the email)
    const authz = req.headers.authorization || '';
    const idToken = authz.startsWith('Bearer ') ? authz.slice(7) : '';
    if (!idToken) return res.status(401).json({ error: 'Please sign in.' });
    // the token is checked by Firestore itself: the Owner can list sellers/ (Owner-only rule); a Manager reads their
    // own admins/{email} entry with it
    let claims = {};
    try { claims = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString('utf8')); } catch (e) { /* bad token */ }
    const email = String(claims.email || '').toLowerCase();
    const myUid = String(claims.sub || claims.user_id || '');
    if (!email || !myUid) return res.status(401).json({ error: 'Please sign in again.' });
    const token = await accessToken();
    let role = '';
    const probe = await fetch(`${FS}/documents/sellers?pageSize=1`, { headers: { Authorization: `Bearer ${idToken}` } });
    if (probe.ok && (await ownerEmails(token)).has(email)) role = 'owner';
    if (!role) {
      const a = await fetch(`${FS}/documents/admins/${encodeURIComponent(email)}`, { headers: { Authorization: `Bearer ${idToken}` } });
      if (a.ok) {
        const f = (await a.json()).fields || {};
        const r = f.role && f.role.stringValue; const off = f.active && f.active.booleanValue === false;
        if (r === 'manager' && !off) role = 'manager';
      }
    }
    if (!role) return res.status(403).json({ error: 'Only the Owner or a Manager can change a plan.' });

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const uid = String(body.uid || '');
    if (!/^[A-Za-z0-9]{10,128}$/.test(uid)) return res.status(400).json({ error: 'Bad member.' });
    if (role === 'manager' && uid === myUid) return res.status(403).json({ error: 'Ask the Owner to change your own plan.' });
    const tier = body.tier === 'premium' ? 'premium' : body.tier === 'pro' ? 'pro' : body.tier === 'free' ? 'free' : '';
    if (!tier) return res.status(400).json({ error: 'Pick a plan.' });
    const days = Math.max(0, Math.min(366, parseInt(body.days, 10) || 0));
    const amount = Math.max(0, Math.min(1000000, Math.round((Number(body.amount) || 0) * 100) / 100));
    const note = String(body.note || '').trim().slice(0, 150);

    // the person must own a shop
    const q = await fetch(`${FS}/documents:runQuery`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'shops' }], where: { fieldFilter: { field: { fieldPath: 'ownerUid' }, op: 'EQUAL', value: { stringValue: uid } } }, limit: 1 } }) });
    const qr = q.ok ? (await q.json()).filter((x) => x.document) : [];
    if (!qr.length) return res.status(404).json({ error: 'This person has no shop.' });

    const plans = await readPlans(token);
    const sub = await readDoc(token, `subscriptions/${uid}`);
    const sd = (sub && sub.data) || {};
    const seller = await readDoc(token, `sellers/${uid}`);
    const who = String((seller && seller.data.email) || sd.email || '');
    const now = Date.now();
    const at = new Date(now).toISOString();
    const curUntil = toMillis(sd.paidUntil);
    const fields = { plan: str('manual'), lastPaymentAt: { timestampValue: at }, lastPaymentId: str(`manual-by-${role}`) };
    let paidUntil = null; let basicUntil = null;
    if (tier === 'free') {
      if (curUntil > now) paidUntil = at; // Pro / Premium ends now
      if (days > 0 && basicCharging(plans)) basicUntil = new Date(Math.max(now, toMillis(sd.basicUntil)) + days * 86400000).toISOString();
      if (!paidUntil && !basicUntil) return res.status(400).json({ error: basicCharging(plans) ? 'Already on Basic. Write the days to add paid Basic time.' : 'Already on Basic.' });
      if (paidUntil) { fields.paidUntil = { timestampValue: paidUntil }; fields.tier = str(effectiveTier(sd, now) === 'premium' ? 'premium' : 'pro'); }
      if (basicUntil) fields.basicUntil = { timestampValue: basicUntil };
    } else {
      if (days === 0 && !(curUntil > now)) return res.status(400).json({ error: 'No plan is running: write how many days to give.' });
      paidUntil = new Date((days === 0 ? curUntil : Math.max(now, curUntil) + days * 86400000)).toISOString();
      fields.tier = str(tier); fields.paidUntil = { timestampValue: paidUntil };
    }
    const writes = [{ update: { name: `${DOCS}/subscriptions/${uid}`, fields }, updateMask: { fieldPaths: Object.keys(fields) } }];
    if (amount > 0) {
      writes.push({ update: { name: `${DOCS}/subscriptionPayments/manual-${uid}-${now}`, fields: {
        uid: str(uid), email: str(who), tier: str(tier === 'free' ? 'basic' : tier), amount: { doubleValue: amount }, days: { integerValue: String(days) },
        at: { timestampValue: at }, method: str('manual'), transactionId: str(note), by: str(email),
      } }, currentDocument: { exists: false } });
    }
    const c = await fetch(`${FS}/documents:commit`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ writes }) });
    if (!c.ok) return res.status(502).json({ error: 'Could not save the plan.' });
    if (paidUntil) await syncShops(token, uid, paidUntil, tier === 'free' ? (effectiveTier(sd, now) === 'premium' ? 'premium' : 'pro') : tier);
    if (basicUntil) await syncBasic(token, uid, basicUntil);
    return res.status(200).json({ ok: true, tier, paidUntil, basicUntil, recorded: amount > 0 });
  } catch (e) {
    console.error('plan set-plan', e);
    return res.status(500).json({ error: 'Could not save the plan.' });
  }
}
