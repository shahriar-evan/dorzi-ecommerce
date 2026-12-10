// /api/plan?action=init (see api/plan.js): opens an UddoktaPay payment page for a shop plan (Paid = all products for periodDays).
// The caller must be a signed-in Manager / Admin (Firebase login token). The amount always comes from settings/plans
// on the server, never from the browser. The API key stays here on the server.
//
// Environment variables: UDDOKTAPAY_BASE_URL, UDDOKTAPAY_API_KEY, FIREBASE_SERVICE_ACCOUNT (all already used for orders)
// With VITE_PAY_PROVIDER=shadhinpay (the same switch as the checkout) and the SHADHINPAY_* keys set, ShadhinPay is used
// instead (bKash number -> OTP -> PIN). ShadhinPay needs a bKash number: body.phone, else the seller's WhatsApp if it is a
// Bangladeshi mobile; without one the answer is { needPhone: true } and the page asks for it.
import { SITE, accessToken } from '../_sslc.js';
import { uddoktaConfigured, UDDOKTA_BASE, UDDOKTA_KEY } from '../_uddokta.js';
import { shadhinConfigured, createCharge, bdPhone } from '../_shadhinpay.js';
import { readPlans, planCaller, currentPlan, readDoc } from '../_plans.js';
import { planPrice, basicPrice, basicCharging, planDays } from '../../src/data/priceCheck.js';

export const config = { maxDuration: 30 };

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const shadhin = process.env.VITE_PAY_PROVIDER === 'shadhinpay' && shadhinConfigured();
  if (!shadhin && !uddoktaConfigured()) return res.status(503).json({ error: 'Online payment is not set up yet.' });
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const tier = body.tier === 'premium' ? 'premium' : body.tier === 'basic' ? 'basic' : 'pro';
    // Pro / Premium can be paid before the shop opens (Sell on Dorzi: pay first, then the shop form)
    const me = await planCaller(req, { newSeller: tier !== 'basic' });
    if (me.error) return res.status(me.status).json({ error: me.error });
    const token = await accessToken();
    const plans = await readPlans(token);
    if (!plans.enabled) return res.status(409).json({ error: 'Shop plans are switched off right now.' });
    // no downgrade: while Premium runs, only Premium can be renewed
    const cur = await currentPlan(token, me.uid);
    if (cur.tier === 'premium' && tier === 'pro') return res.status(409).json({ error: 'You are on Premium. Renew Premium instead.' });
    if (tier === 'basic') {
      // Basic is paid only by a public seller whose store opened while Basic was charged (basicFree false), only while
      // Basic costs something, and not while Pro / Premium runs (they include Basic)
      if (!me.seller) return res.status(403).json({ error: 'Basic is for sellers.' });
      const sd = await readDoc(token, `sellers/${me.uid}`);
      if (!sd || sd.data.basicFree !== false) return res.status(409).json({ error: 'Basic is free for your account.' });
      if (!basicCharging(plans)) return res.status(409).json({ error: 'Basic is free right now.' });
      if (cur.tier !== 'free') return res.status(409).json({ error: 'Your Pro / Premium plan already includes Basic.' });
    }
    const amount = tier === 'basic' ? basicPrice(plans) : planPrice(plans, tier);
    if (!(amount > 0)) return res.status(400).json({ error: 'Invalid plan price.' });
    const days = String(tier === 'basic' ? plans.periodDays : planDays(plans, tier));

    if (shadhin) {
      let phone = bdPhone(body.phone);
      if (!phone && me.seller) {
        const sd = await readDoc(token, `sellers/${me.uid}`);
        phone = bdPhone(sd && sd.data.whatsapp);
      }
      if (!phone) return res.status(400).json({ needPhone: true, error: 'Please enter your bKash number.' });
      const txn = `plan-${me.uid.slice(0, 10)}-${Date.now().toString(36)}`;
      // checked again when ShadhinPay confirms the payment (api/_plans.js confirmPlanShadhin)
      const sp = await createCharge({
        amount, txn, phone, email: me.email,
        callbackUrl: `${SITE}/api/plan?action=callback&gw=sp&tx=${encodeURIComponent(txn)}`,
        vendor: 'BKASH',
        description: `Dorzi ${tier} plan`,
        values: { valueA: 'plan', valueB: me.uid, valueC: `${tier}|${amount}|${days}`, valueD: `${me.email}|${String(me.name || '').replace(/\|/g, ' ')}`.slice(0, 160) },
      });
      return res.status(200).json({ url: sp.url, amount, tier });
    }

    const r = await fetch(`${UDDOKTA_BASE}/api/checkout-v2`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'RT-UDDOKTAPAY-API-KEY': UDDOKTA_KEY },
      body: JSON.stringify({
        full_name: String(me.name || me.email).slice(0, 60),
        email: me.email,
        amount: amount.toFixed(2),
        // checked again when UddoktaPay confirms the payment (api/_plans.js)
        metadata: { kind: 'plan', tier, uid: me.uid, email: me.email, name: String(me.name || '').slice(0, 80), amount: String(amount), days },
        redirect_url: `${SITE}/api/plan?action=callback`,
        return_type: 'GET',
        cancel_url: `${SITE}/api/plan?action=callback&r=cancel`,
        webhook_url: `${SITE}/api/plan?action=callback&r=ipn`,
      }),
    });
    const j = await r.json().catch(() => ({}));
    if (!j.status || !j.payment_url) {
      console.error('UddoktaPay plan charge failed', r.status, j.message);
      return res.status(502).json({ error: 'The payment page could not be opened. Please try again.' });
    }
    return res.status(200).json({ url: j.payment_url, amount, tier });
  } catch (e) {
    console.error('plan-init', e);
    return res.status(500).json({ error: 'Payment could not be started. Please try again.' });
  }
}
