import { PAY_PROVIDER } from './data/shopConfig';

// Opens the online payment page (SSLCommerz, UddoktaPay or ShadhinPay) for an order that is already saved.
// Resolves with the page address, or throws an Error with a message that can be shown to the customer.
// ShadhinPay needs a Bangladeshi bKash number: when the order's phone is not one (e.g. a Malaysian 011... number),
// the server answers { needPhone: true } and the customer is asked for their bKash number once.
export async function getPaymentUrl(orderNumber, method = 'any', phone = '') {
  let r;
  try {
    // UddoktaPay and ShadhinPay share one server function (Vercel allows only 12)
    r = await fetch(PAY_PROVIDER === 'sslcommerz' ? '/api/sslcommerz-init' : '/api/uddokta-init', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orderNumber, method, gateway: PAY_PROVIDER, ...(phone ? { phone } : {}) }) });
  } catch (e) {
    throw new Error('No internet connection. Please try again.');
  }
  const j = await r.json().catch(() => ({}));
  if (j.needPhone && !phone && typeof window !== 'undefined') {
    const typed = window.prompt('আপনার বিকাশ নম্বর দিন / Your bKash number (01XXXXXXXXX)');
    if (typed && typed.trim()) return getPaymentUrl(orderNumber, method, typed.trim());
  }
  if (!r.ok || !j.url) throw new Error(j.error || 'Online payment is not available right now.');
  return j.url;
}

export async function startOnlinePayment(orderNumber, method = 'any') {
  const url = await getPaymentUrl(orderNumber, method);
  window.location.href = url;
}
