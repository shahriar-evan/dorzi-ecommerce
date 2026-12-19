// Dev server only (vite `apply: 'serve'`): answers /__supplier/* for supplier-test.html. Never part of a build or deploy.
// Keys are read from .env.local on this computer; the page only learns whether they are set.
import { loadEnv } from 'vite';
import { supplierStatus, mohasagorProducts, mohasagorCities, buildMohasagorOrder, selfshopProducts } from '../api/_plan/supplierapi.js';

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

async function readBody(req) {
  let s = '';
  for await (const c of req) { s += c; if (s.length > 100000) throw new Error('Too large.'); }
  return JSON.parse(s || '{}');
}

export default function supplierTestServer() {
  const cache = new Map(); // Mohasagor allows 5 requests a minute, so every answer is kept for 10 minutes
  const cached = async (key, run) => {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < 600000) return hit.data;
    const data = await run();
    cache.set(key, { at: Date.now(), data });
    return data;
  };
  return {
    name: 'supplier-test-server',
    apply: 'serve',
    configureServer(server) {
      // Admin > Supplier Import on localhost (vite has no /api; here only this computer can ask, so no sign-in check)
      server.middlewares.use('/api/plan', async (req, res, next) => {
        if (!/[?&]action=supplier(&|$)/.test(req.url) || req.method !== 'POST') return next();
        const send = (status, data) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(data)); };
        if (!LOCAL.has(String(req.headers.host || '').replace(/:\d+$/, ''))) return send(403, { error: 'Local only.' });
        try {
          const page = Number((await readBody(req)).page) || 1;
          return send(200, await cached(`m${page}`, () => mohasagorProducts(loadEnv('development', server.config.root, ['MOHASAGOR_']), page)));
        } catch (e) { return send(e.status || 500, { error: e.message }); }
      });
      server.middlewares.use('/__supplier', async (req, res) => {
        const send = (status, data) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(data)); };
        if (!LOCAL.has(String(req.headers.host || '').replace(/:\d+$/, ''))) return send(403, { error: 'Local only.' });
        const url = new URL(req.url, 'http://localhost');
        const page = Number(url.searchParams.get('page')) || 1;
        const env = loadEnv('development', server.config.root, ['MOHASAGOR_', 'SELFSHOP_']);
        try {
          if (url.pathname === '/status') return send(200, supplierStatus(env));
          if (url.pathname === '/mohasagor') return send(200, await cached(`m${page}`, () => mohasagorProducts(env, page)));
          if (url.pathname === '/cities') return send(200, await cached('cities', () => mohasagorCities(env)));
          if (url.pathname === '/selfshop') {
            const cat = url.searchParams.get('category');
            return send(200, await cached(`s${cat}${page}`, () => selfshopProducts(cat, page)));
          }
          if (url.pathname === '/order-preview' && req.method === 'POST') return send(200, buildMohasagorOrder(env, await readBody(req)));
          return send(404, { error: 'Not found.' });
        } catch (e) {
          return send(e.status || 500, { error: e.message });
        }
      });
    },
  };
}
