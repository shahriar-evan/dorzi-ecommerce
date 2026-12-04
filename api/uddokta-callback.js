// Vercel serverless function: UddoktaPay sends the customer's browser back here (with ?invoice_id=...)
// and also calls it as a webhook (?r=ipn). A payment is only trusted after UddoktaPay's verify API confirms it.
// ShadhinPay uses the same file (?gw=sp): the customer comes back with ?tx=<merchantTxnId> (GET), and the webhook
// (set in ShadhinPay → Business → Callback & Webhooks to https://www.dorzi.store/api/uddokta-callback?gw=sp) POSTs here.
// Either way the payment is re-read from ShadhinPay's API with our key before anything is marked Paid.
import { SITE } from './_sslc.js';
import { uddoktaConfigured, confirmUddokta } from './_uddokta.js';
import { shadhinConfigured, confirmShadhin, readShadhin } from './_shadhinpay.js';
import { confirmPlanShadhin } from './_plans.js';

export const config = { maxDuration: 30 };

const back = (res, status, order, kind, amount) => {
  const q = new URLSearchParams({ pay: status, ...(order ? { order } : {}), ...(kind === 'advance' ? { kind } : {}), ...(amount ? { amt: String(Math.round(Number(amount))) } : {}) });
  res.statusCode = 303;
  res.setHeader('Location', `${SITE}/?${q}`);
  res.end();
};

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const query = req.query || {};
  const body = typeof req.body === 'string' ? (() => { try { return JSON.parse(req.body); } catch (e) { return Object.fromEntries(new URLSearchParams(req.body)); } })() : (req.body || {});
  if (query.gw === 'sp') return shadhinReturn(req, res, query, body);
  const mode = String(query.r || '');
  const invoice = String(query.invoice_id || body.invoice_id || '');

  if (!uddoktaConfigured()) return mode === 'ipn' ? res.status(503).end('not configured') : back(res, 'fail', '', 'full');
  if (mode === 'cancel') return back(res, 'cancel', String(query.order || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40), query.kind === 'advance' ? 'advance' : 'full');
  try {
    const r = await confirmUddokta(invoice);
    if (!r.ok) console.warn('UddoktaPay payment not confirmed:', r.reason, r.orderNumber || '');
    if (mode === 'ipn') return res.status(200).end('OK');
    return back(res, r.ok ? 'ok' : (r.pending ? 'check' : 'fail'), r.orderNumber, r.kind, r.ok ? r.amount : 0);
  } catch (e) {
    console.error('uddokta-callback', e);
    if (mode === 'ipn') return res.status(500).end('error');
    return back(res, 'check', '', 'full'); // could not verify right now: the team will check it
  }
}

async function shadhinReturn(req, res, query, body) {
  const hook = req.method === 'POST';
  if (!shadhinConfigured()) return hook ? res.status(503).end('not configured') : back(res, 'fail', '', 'full');
  try {
    const payload = (body && body.payload) || {};
    // webhook: only the paymentId is taken from the body, the rest is read back from ShadhinPay
    // (a test ping when the webhook URL is saved has no payment: answer 200 so it can be saved)
    if (hook) {
      if (!payload.paymentId) return res.status(200).json({ status: 'received' });
      const p = await readShadhin({ paymentId: String(payload.paymentId) });
      // one webhook URL for the business: seller plan payments (valueA 'plan') go to the plan code
      const r = p && p.valueA === 'plan' ? await confirmPlanShadhin(p) : await confirmShadhin({ payment: p });
      if (!r.ok && !r.pending) console.warn('ShadhinPay webhook not confirmed:', r.reason, r.orderNumber || '');
      return res.status(200).json({ status: 'received' });
    }
    const tx = String(query.tx || '');
    let r = await confirmShadhin({ txn: tx });
    // Customer came back still PENDING = they left the bKash / card page without paying (5 Dec 2026, Evan: show
    // "payment not completed, pay again", not "we are checking"). One more look after 3 s in case it was just finishing.
    if (!r.ok && r.pending) {
      await new Promise((ok) => setTimeout(ok, 3000));
      r = await confirmShadhin({ txn: tx });
      if (!r.ok && r.pending) return back(res, 'fail', r.orderNumber, r.kind, 0);
    }
    if (!r.ok) console.warn('ShadhinPay payment not confirmed:', r.reason, r.orderNumber || '');
    if (r.test) return back(res, 'check', r.orderNumber, r.kind, 0); // sandbox: nothing marked paid
    return back(res, r.ok ? 'ok' : (r.pending ? 'check' : 'fail'), r.orderNumber, r.kind, r.ok ? r.amount : 0);
  } catch (e) {
    console.error('shadhinpay-callback', e);
    return hook ? res.status(500).end('error') : back(res, 'check', '', 'full');
  }
}
