// GET /api/plan?action=catalog  (public)
// Every approved product in one answer, cached by Vercel's CDN for 15 minutes (and served stale while it refreshes),
// so customers' visits do not each read ~260 product documents from Firestore (the free plan allows 50,000 reads a day).
// The team still watches products live in Firestore (Admin). Prices are checked again on the server before payment.
import { FS, PROJECT, accessToken, val, quotaMsg } from '../_sslc.js';

const MAX_BYTES = 3800000; // Vercel answers at most ~4.5 MB; bigger = the browser reads Firestore itself

export default async function catalog(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'GET only.' });
  try {
    const token = await accessToken();
    const r = await fetch(`${FS}/documents:runQuery`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'products' }], where: { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'approved' } } } } }),
    });
    if (r.status === 429) return res.status(503).json({ error: quotaMsg(), code: 'quota' });
    if (!r.ok) return res.status(502).json({ error: 'Could not read the products.' });
    const rows = await r.json();
    const products = rows.filter((x) => x.document).map((x) => Object.fromEntries(Object.entries(x.document.fields || {}).map(([k, v]) => [k, val(v)])))
      .sort((a, b) => Number(b.id) - Number(a.id));
    // Shop the Look keeps a sold-out piece in its look (same numbers, "Out of stock") even after the nightly stock check
    // hid the product: such pieces come in a small separate list (shown only, never sold; no stock, no supplier fields)
    let lookOut = [];
    try {
      const have = new Set(products.map((p) => String(p.id)));
      const lr = await fetch(`${FS}/documents/looks?pageSize=300`, { headers: { Authorization: `Bearer ${token}` } });
      const lj = lr.ok ? await lr.json() : {};
      const ids = [...new Set((lj.documents || []).map((d) => Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, val(v)])))
        .filter((l) => l.active).flatMap((l) => (l.items || []).map((it) => String(it.id))).filter((id) => /^[\w-]{1,80}$/.test(id) && !have.has(id)))].slice(0, 100);
      if (ids.length) {
        const g = await fetch(`${FS}/documents:batchGet`, {
          method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ documents: ids.map((id) => `projects/${PROJECT}/databases/(default)/documents/products/${id}`) }),
        });
        const rows2 = g.ok ? await g.json() : [];
        const KEEP = ['id', 'name', 'image', 'images', 'colorImages', 'colors', 'price', 'originalPrice', 'category', 'gender'];
        lookOut = rows2.filter((x) => x.found).map((x) => Object.fromEntries(Object.entries(x.found.fields || {}).map(([k, v]) => [k, val(v)])))
          .filter((p) => p.status === 'hidden')
          .map((p) => ({ ...Object.fromEntries(KEEP.filter((k) => p[k] !== undefined).map((k) => [k, p[k]])), stock: 0, lookOut: true }));
      }
    } catch (e) { lookOut = []; }
    const body = JSON.stringify({ at: new Date().toISOString(), products, lookOut });
    if (body.length > MAX_BYTES) return res.status(413).json({ error: 'too-big' });
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=900, stale-while-revalidate=86400');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(200).send(body);
  } catch (e) {
    return res.status(500).json({ error: 'server' });
  }
}
