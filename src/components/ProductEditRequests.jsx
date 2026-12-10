import React, { useEffect, useState } from 'react';
import { watchProductEdits, acceptProductEdit, rejectProductEdit, setCommissionForAll } from '../productsStore';
import { MAX_COMMISSION } from '../adminAuth';
import { formatDateTime } from '../utils/dates';
import { askConfirm } from './AlertCenter';

const LABELS = {
  name: 'Name', price: 'Price', originalPrice: 'Old price', description: 'Description', category: 'Category', gender: 'Collection',
  image: 'Main photo', images: 'Photos', colors: 'Colours', sizes: 'Sizes', sizeStock: 'Stock per size', colorStock: 'Stock per size + colour',
  stock: 'Stock', stockText: 'Stock text', colorImages: 'Colour photos', colorGallery: 'Colour galleries', isNew: 'New', isFeatured: 'Featured',
  isBestSeller: 'Best seller', alsoShowIn: 'Also show in', brand: 'Brand',
};
const isPic = (v) => typeof v === 'string' && (/^data:image\//.test(v) || /^https?:\/\/\S+\.(png|jpe?g|webp|gif|avif)(\?|$)/i.test(v));
const pics = (v) => (isPic(v) ? [v] : Array.isArray(v) ? v.filter(isPic) : v && typeof v === 'object' ? Object.values(v).flat().filter(isPic) : []);

function Value({ v, formatPrice, k }) {
  if (v === undefined || v === null || v === '') return <span className="text-gray-400 italic">empty</span>;
  const p = pics(v);
  if (p.length) return <span className="inline-flex flex-wrap gap-1">{p.slice(0, 6).map((u, i) => <img key={i} src={u} alt="" className="h-12 w-12 object-cover rounded border border-gray-500/30" />)}{p.length > 6 && <span className="text-[10px] text-gray-500">+{p.length - 6}</span>}</span>;
  if ((k === 'price' || k === 'originalPrice') && typeof v === 'number') return <span>{formatPrice(v)}</span>;
  if (typeof v === 'boolean') return <span>{v ? 'Yes' : 'No'}</span>;
  if (typeof v === 'object') {
    const t = Array.isArray(v) ? v.join(', ') : Object.entries(v).map(([a, b]) => `${a}: ${typeof b === 'object' ? JSON.stringify(b) : b}`).join(' · ');
    return <span className="break-words">{t.length > 300 ? `${t.slice(0, 300)}…` : t}</span>;
  }
  const t = String(v);
  return <span className="break-words whitespace-pre-line">{t.length > 400 ? `${t.slice(0, 400)}…` : t}</span>;
}

// Admin -> Products: Admins' changes to live products that wait for the Owner / a Manager (before -> after, Accept / Reject).
// An Admin sees their own waiting changes (Cancel).
export default function ProductEditRequests({ products, isBoss, email, formatPrice, isDarkMode }) {
  const [edits, setEdits] = useState([]);
  const [open, setOpen] = useState({});
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  useEffect(() => watchProductEdits(isBoss, email, setEdits, () => setEdits([])), [isBoss, email]);
  if (!edits.length) return null;
  const byId = new Map(products.map((p) => [String(p.id), p]));
  const list = [...edits].sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const act = async (key, fn, ok) => { setBusy(key); setMsg(null); try { await fn(); setMsg({ type: 'ok', text: ok }); } catch (e) { setMsg({ type: 'err', text: e.code === 'permission-denied' ? 'Not allowed: publish the latest Firestore rules first.' : e.message }); } setBusy(''); };

  return (
    <div className={`mb-4 rounded-lg border p-4 space-y-3 ${isDarkMode ? 'bg-[#161616] border-amber-500/40' : 'bg-amber-50 border-amber-300'}`}>
      <div>
        <p className="text-sm font-bold">{isBoss ? 'Product changes waiting for you' : 'Your changes waiting for approval'} <span className="ml-1 px-2 py-0.5 rounded-full bg-red-600 text-white text-[11px] align-middle">{list.length}</span></p>
        <p className="text-[11px] text-gray-500 mt-0.5">{isBoss ? 'An Admin changed these live products. Customers still see the old version until you Accept. Open one to see what changed.' : 'The Owner or a Manager accepts them; until then customers see the old version.'}</p>
      </div>
      {msg && <p className={`text-xs ${msg.type === 'ok' ? 'text-green-600' : 'text-red-500'}`}>{msg.text}</p>}
      <div className="divide-y divide-gray-500/20">
        {list.map((e) => {
          const p = byId.get(String(e.pid));
          const keys = Object.keys(e.changes || {});
          const isOpen = !!open[e.id] || !isBoss;
          return (
            <div key={e.id} className="py-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <button type="button" onClick={() => setOpen((o) => ({ ...o, [e.id]: !o[e.id] }))} className="text-left">
                  <strong className="text-sm">{p ? p.name : `Product ${e.pid}`}</strong>{' '}
                  <span className="text-gray-500">· {e.byName || e.by} · {formatDateTime(e.at)} · {keys.length} change{keys.length === 1 ? '' : 's'}: {keys.map((k) => LABELS[k] || k).join(', ')}</span>
                  {isBoss && <span className="ml-1 text-[#B8860B] font-semibold">{isOpen ? 'Hide' : 'See changes'}</span>}
                </button>
                <div className="flex items-center gap-2">
                  {isBoss && <button type="button" disabled={!!busy || !p} onClick={() => act(e.id, () => acceptProductEdit(e), 'Change accepted: customers see it now.')} className="px-3 py-1.5 rounded bg-green-600 text-white font-bold disabled:opacity-50">Accept</button>}
                  <button type="button" disabled={!!busy} onClick={async () => { if (await askConfirm(isBoss ? 'Reject this change? The product stays as it is.' : 'Cancel your change?', { danger: true, confirmText: isBoss ? 'Reject' : 'Cancel change' })) act(e.id, () => rejectProductEdit(e.pid), isBoss ? 'Change rejected.' : 'Change cancelled.'); }} className="px-3 py-1.5 rounded border border-red-500 text-red-500 font-bold disabled:opacity-50">{isBoss ? 'Reject' : 'Cancel'}</button>
                </div>
              </div>
              {isOpen && (
                <div className={`rounded border overflow-x-auto ${isDarkMode ? 'border-gray-800' : 'border-gray-200 bg-white'}`}>
                  <table className="w-full text-xs">
                    <thead><tr className="text-left text-gray-500"><th className="p-2 w-36">What</th><th className="p-2">Before (live now)</th><th className="p-2">After (Admin's change)</th></tr></thead>
                    <tbody className="divide-y divide-gray-500/15">
                      {keys.map((k) => (
                        <tr key={k} className="align-top">
                          <td className="p-2 font-semibold">{LABELS[k] || k}</td>
                          <td className="p-2 text-red-500/90"><Value v={p ? p[k] : undefined} k={k} formatPrice={formatPrice} /></td>
                          <td className="p-2 text-green-600"><Value v={e.changes[k]} k={k} formatPrice={formatPrice} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Owner -> Products: one commission % for every product (15 = all 15%, 25 = all 25%)
export function CommissionForAll({ products, productCosts, productCommissions, isDarkMode }) {
  const [pct, setPct] = useState('15');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const counts = {};
  products.forEach((p) => { const c = productCommissions[String(p.id)]; const k = c ? `${c.pct}%` : 'none'; counts[k] = (counts[k] || 0) + 1; });
  const apply = async () => {
    const n = Math.round(Number(pct));
    if (!(n >= 1 && n <= MAX_COMMISSION)) { setMsg({ type: 'err', text: `Write 1 to ${MAX_COMMISSION}.` }); return; }
    if (!(await askConfirm(`Set the Admin commission to ${n}% on all ${products.length} products?`, { confirmText: `Set ${n}%` }))) return;
    setBusy(true); setMsg(null);
    try { const d = await setCommissionForAll(products, n, productCosts, productCommissions); setMsg({ type: 'ok', text: `Done: ${d} products are ${n}% now.` }); }
    catch (e) { setMsg({ type: 'err', text: e.message }); }
    setBusy(false);
  };
  return (
    <div className={`mb-3 flex flex-wrap items-center gap-2 rounded-lg border p-3 text-xs ${isDarkMode ? 'border-gray-800 bg-[#161616]' : 'border-gray-200 bg-white'}`}>
      <strong>Admin commission for all products</strong>
      <input type="number" min="1" max={MAX_COMMISSION} value={pct} onChange={(e) => setPct(e.target.value)} className={`w-20 border p-1.5 rounded ${isDarkMode ? 'bg-[#121212] border-gray-700 text-white' : 'bg-white border-gray-300'}`} />
      <span>%</span>
      <button type="button" disabled={busy} onClick={apply} className="px-3 py-1.5 rounded bg-[#D4AF37] text-black font-bold disabled:opacity-50">{busy ? 'Saving…' : 'Apply to all'}</button>
      <span className="text-gray-500">Now: {Object.entries(counts).map(([k, v]) => `${k} × ${v}`).join(' · ')}</span>
      {msg && <span className={msg.type === 'ok' ? 'text-green-600' : 'text-red-500'}>{msg.text}</span>}
    </div>
  );
}
