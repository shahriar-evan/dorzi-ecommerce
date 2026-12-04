// Shared ShadhinPay settings + payment check. Files starting with "_" are not public endpoints.
// Customer pays on ShadhinPay's hosted page (bKash number → OTP → PIN, or card via Stripe); docs: shadhinpay.com/docs/developers
//
// Environment variables (Vercel → Settings → Environment Variables, Production):
//   SHADHINPAY_CLIENT_ID     SM_...  (Settings → Profile → Client ID)
//   SHADHINPAY_BUSINESS_ID   SB_...  (the Dorzi business)
//   SHADHINPAY_API_KEY       SPay_... (Business → Manage API Keys; shown once)
//   SHADHINPAY_LIVE          "true" only after the vendors' Sandbox switch is OFF. While not "true", payments are
//                            checked but NEVER mark a real order Paid (sandbox money is not real).
import { getOrder, markPaid } from './_sslc.js';
import { cardAllowed, cardFeeFor } from '../src/data/cardFee.js';

const BASE = 'https://request.shadhinpay.com/api/v1';
const CLIENT = process.env.SHADHINPAY_CLIENT_ID || '';
const BUSINESS = process.env.SHADHINPAY_BUSINESS_ID || '';
const KEY = process.env.SHADHINPAY_API_KEY || '';
export const SP_LIVE = String(process.env.SHADHINPAY_LIVE || '').toLowerCase() === 'true';
export const shadhinConfigured = () => !!(CLIENT && BUSINESS && KEY);

const headers = (extra = {}) => ({ 'Client-Id': CLIENT, 'Business-Id': BUSINESS, 'X-Api-Key': KEY, Accept: 'application/json', ...extra });
const cleanOrder = (s) => String(s || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
// customerPhone is required (bKash): a Bangladeshi mobile 01XXXXXXXXX (ShadhinPay support, 4 Dec 2026: Bangladesh-only
// payments take the plain number; the country code is only for international payments)
export const bdPhone = (p) => {
  const d = String(p || '').replace(/[^0-9]/g, '');
  const m = d.match(/(01[3-9][0-9]{8})$/);
  return m ? m[1] : '';
};

// Low-level: opens a ShadhinPay checkout. Returns { url, paymentId } or throws (status 502).
export async function createCharge({ amount, currency = 'BDT', txn, callbackUrl, vendor, phone, email, description, values = {} }) {
  const r = await fetch(`${BASE}/payment/create`, {
    method: 'POST',
    headers: headers({ 'Content-Type': 'application/json', 'X-Idempotency-Key': txn }),
    body: JSON.stringify({
      amount: Number(amount).toFixed(2),
      currency,
      merchantTxnId: txn,
      callbackUrl,
      preferredVendor: vendor,
      customerPhone: phone,
      ...(email ? { customerEmail: String(email).slice(0, 120) } : {}),
      description,
      ...values,
      expiresInMinutes: 15,
    }),
  });
  const j = await r.json().catch(() => ({}));
  const d = (j && j.data) || {};
  if (j.status !== 'success' || !d.paymentUrl) {
    console.error('ShadhinPay create failed', r.status, j.errorType, j.message, JSON.stringify(j.data || {}).slice(0, 300));
    const e = new Error('The payment page could not be opened. Please try again.'); e.status = 502; throw e;
  }
  // Straight to the vendor's page (bKash number → OTP → PIN) when ShadhinPay gives it: on 4 Dec 2026 their own
  // pay.shadhinpay.com page stopped half-way (HTML cut after the vendor logo, endless spinner), while the bKash link
  // worked end to end in sandbox. paymentUrl stays the fallback.
  // Card: the same pay.shadhinpay.com page also hung for Stripe on 5 Dec 2026 (no form, "Awaiting payment authentication"),
  // so a Stripe checkout link is used directly too. The host is logged so a new kind of link can be added.
  const vr = String(d.vendorRedirectUrl || '');
  const direct = /^https:\/\/([a-z0-9-]+\.)*(bka\.sh|bkash\.com|stripe\.com)\//i.test(vr) ? vr : '';
  if (vendor === 'STRIPE') console.log('ShadhinPay card link', vr ? vr.split('/').slice(0, 3).join('/') : '(none)', Object.keys(d).join(','));
  return { url: direct || d.paymentUrl, paymentId: d.paymentId };
}

// Card (Stripe) is charged in US dollars: on 5 Dec 2026 ShadhinPay refused STRIPE in BDT ("Vendor STRIPE is not enabled
// for this business or currency"). The BDT amount (with the card fee) is turned into USD at today's rate; the rate
// travels with the payment (valueD) so the check later uses the same one.
// CARD_USD_RATE (optional env, e.g. 122) fixes the rate by hand instead of the live one.
const RATE_OK = (n) => Number.isFinite(n) && n >= 80 && n <= 250;
export async function usdRate() {
  const fixed = Number(process.env.CARD_USD_RATE);
  if (RATE_OK(fixed)) return fixed;
  try {
    const r = await fetch('https://open.er-api.com/v6/latest/USD');
    const j = await r.json();
    const n = Number(j && j.rates && j.rates.BDT);
    if (RATE_OK(n)) return Math.round(n * 100) / 100;
  } catch (e) { /* fall back below */ }
  return 120;
}
export const toUsd = (bdt, rate) => Math.ceil((Number(bdt) / rate) * 100) / 100;

// What the customer pays for this order online, by method. Card only on bigger full payments, with the card fee on top.
// Returns { amount, fee } or { error }
export function chargeFor(due, method) {
  if (method !== 'card') return { amount: due.amount, fee: 0 };
  if (due.kind !== 'full' || !cardAllowed(due.amount)) return { error: 'Card payment is only for orders paid in full online above the card minimum.' };
  const fee = cardFeeFor(due.amount);
  return { amount: due.amount + fee, fee };
}

// Opens a ShadhinPay checkout. The amount comes from the saved order (never the browser).
// Returns { url } or throws.
// phone: a bKash number the customer typed on the payment step (used when the order's phone is not a Bangladeshi
// mobile, e.g. a Malaysian 011... number). It only pre-fills bKash's page; the amount always comes from the order.
export async function createShadhinPayment({ orderNumber, order, due, method, site, phone: typed }) {
  const charge = chargeFor(due, method);
  if (charge.error) { const e = new Error(charge.error); e.status = 400; throw e; }
  const c = order.customer || {};
  const phone = bdPhone(typed) || bdPhone(c.phone || order.phone);
  if (!phone) { const e = new Error('Please enter your bKash number (01XXXXXXXXX). / আপনার বিকাশ নম্বর দিন।'); e.status = 400; e.needPhone = true; throw e; }
  // unique per attempt (ShadhinPay wants merchantTxnId unique per business); the order number travels in valueA
  const txn = `${orderNumber}-${due.kind === 'advance' ? 'a' : 'f'}-${Date.now().toString(36)}`;
  const card = method === 'card';
  const rate = card ? await usdRate() : 0;
  const d = await createCharge({
    amount: card ? toUsd(charge.amount, rate) : charge.amount,
    currency: card ? 'USD' : 'BDT',
    txn,
    callbackUrl: `${site}/api/uddokta-callback?gw=sp&tx=${encodeURIComponent(txn)}`,
    vendor: method === 'card' ? 'STRIPE' : 'BKASH',
    phone,
    email: order.email,
    description: `Dorzi order ${orderNumber}`,
    values: { valueA: orderNumber, valueB: due.kind, valueC: method === 'card' ? 'card' : 'bkash', valueD: card ? `${charge.fee}|${rate}` : String(charge.fee) },
  });
  return { url: d.url, amount: charge.amount, fee: charge.fee };
}

export async function readPayment(paymentId) {
  const r = await fetch(`${BASE}/payment/${encodeURIComponent(paymentId)}`, { headers: headers() });
  const j = await r.json().catch(() => ({}));
  return j.status === 'success' ? j.data : null;
}

export async function findByTxn(txn) {
  const r = await fetch(`${BASE}/payment/list?${new URLSearchParams({ merchantTxnId: txn, size: '5' })}`, { headers: headers() });
  const j = await r.json().catch(() => ({}));
  const list = (j && j.data && j.data.content) || [];
  return list.find((p) => p.merchantTxnId === txn) || null;
}

// The payment, read from ShadhinPay with our key: by paymentId (webhook) or by our merchantTxnId (customer coming back)
export async function readShadhin({ paymentId, txn }) {
  if (paymentId && /^[A-Za-z0-9_-]{6,80}$/.test(String(paymentId))) return readPayment(paymentId);
  if (txn && /^[A-Za-z0-9_-]{6,80}$/.test(String(txn))) {
    const found = await findByTxn(txn);
    return found && found.paymentId ? (await readPayment(found.paymentId)) || found : found;
  }
  return null;
}

// The docs show no sandbox field in API answers (only a "(Sandbox)" badge in the dashboard); these are guesses,
// SHADHINPAY_LIVE is the real guard.
export const looksSandbox = (p) => {
  const env = String(p.environment || p.mode || p.env || '').toUpperCase();
  return p.sandbox === true || p.isSandbox === true || p.testMode === true || env === 'TEST' || env === 'SANDBOX' || /SANDBOX/i.test(String(p.vendorLabel || ''));
};

// Asks ShadhinPay (server to server) whether the payment is really done, checks it against the saved order, marks it Paid.
// Never trusts the browser or the webhook body: only ShadhinPay's own read answer + our saved order decide.
// Give it { paymentId } (webhook), { txn } (customer coming back) or { payment } (already read).
// Returns { ok, pending, orderNumber, kind, amount, reason }
export async function confirmShadhin({ paymentId, txn, payment }) {
  const p = payment || await readShadhin({ paymentId, txn });
  if (!p) return { ok: false, reason: 'payment not found' };
  const orderNumber = cleanOrder(p.valueA || String(p.merchantTxnId || '').split('-')[0]);
  const kind = p.valueB === 'advance' ? 'advance' : 'full';
  const status = String(p.status || '').toUpperCase();
  if (status !== 'COMPLETED') return { ok: false, pending: status === 'PENDING' || status === 'INITIATED', orderNumber, kind, reason: `status ${status || 'unknown'}` };
  if (!SP_LIVE || looksSandbox(p)) {
    console.warn('ShadhinPay sandbox payment: order NOT marked paid', orderNumber, p.paymentId, SP_LIVE ? '(sandbox flag on payment)' : '(SHADHINPAY_LIVE not true)');
    return { ok: false, test: true, orderNumber, kind, amount: Number(p.amount), reason: 'sandbox payment' };
  }
  const order = await getOrder(orderNumber);
  if (!order) return { ok: false, orderNumber, kind, reason: 'order not found' };
  if (order.paymentMethod === 'Manual bKash / Nagad') return { ok: false, orderNumber, kind, reason: 'manual payment order' };
  const currency = String(p.currency || 'BDT').toUpperCase();
  const card = String(p.vendor || '').toUpperCase() === 'STRIPE' || p.valueC === 'card';
  const usd = currency === 'USD' && card;
  if (currency !== 'BDT' && !usd) return { ok: false, orderNumber, kind, reason: 'currency' };
  const rate = usd ? Number(String(p.valueD || '').split('|')[1]) : 0;
  if (usd && !RATE_OK(rate)) return { ok: false, orderNumber, kind, reason: 'card rate missing' };
  const paid = Number(p.amount);
  const base = kind === 'advance'
    ? (order.paymentMethod === 'Online Payment' ? null : Number(order.shipping) || 0)
    : (order.paymentMethod === 'Online Payment' ? Number(order.total) : null);
  if (base === null || !(base > 0)) return { ok: false, orderNumber, kind, reason: 'payment type does not match the order' };
  if (kind === 'full' && order.paymentStatus === 'Paid') return { ok: true, orderNumber, kind, amount: paid, already: true };
  if (kind === 'advance' && order.advancePaid > 0) return { ok: true, orderNumber, kind, amount: paid, already: true };
  // bKash: exactly the due amount. Card: the due amount + the card fee (whole taka), in USD at the saved rate.
  const withFee = base + cardFeeFor(base);
  const okAmount = usd
    ? kind === 'full' && Math.abs(paid - toUsd(withFee, rate)) < 0.01
    : Math.abs(paid - base) < 0.01 || (card && kind === 'full' && Math.abs(paid - withFee) < 0.01);
  if (!okAmount) return { ok: false, orderNumber, kind, reason: `amount mismatch ${paid} ${currency} vs ${base}` };
  const amount = usd ? withFee : paid; // saved on the order in taka
  const fee = Math.round((amount - base) * 100) / 100;
  await markPaid(orderNumber, {
    gateway: 'ShadhinPay',
    tranId: String(p.paymentId || ''),
    bankTranId: String(p.vendorTxnId || p.providerTxnId || p.trxId || ''),
    channel: `${String(p.vendor || '')}${fee > 0 ? ` (card fee ৳${fee})` : ''}${usd ? ` $${paid} @ ${rate}` : ''}`,
    amount,
  }, kind);
  return { ok: true, orderNumber, kind, amount };
}
