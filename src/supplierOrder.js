import { auth } from './firebase';

// Owner / Manager: send an order to dropshipping.com.bd and read its tracking (server: api/_plan/supplierorder.js).
// Under `npm run dev` there is no server database, so the page sends the order along (demo) and the dev server answers
// with a pretend supplier: nothing is ever sent from localhost (scripts/supplierTestServer.js).
export async function callSupplierOrder(op, data = {}, demo = null) {
  const headers = { 'Content-Type': 'application/json' };
  if (!import.meta.env.DEV) {
    if (!auth.currentUser) throw new Error('Please sign in again.');
    headers.Authorization = `Bearer ${await auth.currentUser.getIdToken()}`;
  }
  const r = await fetch('/api/plan?action=supplier-order', { method: 'POST', headers, body: JSON.stringify({ op, ...data, ...(import.meta.env.DEV && demo ? { demo } : {}) }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || (r.status === 504 ? 'No answer in time. Open this order again to see if it was sent.' : 'Something went wrong. Please try again.'));
  return j;
}
