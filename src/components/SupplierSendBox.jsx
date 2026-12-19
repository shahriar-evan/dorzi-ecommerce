import React, { useEffect, useRef, useState } from 'react';
import { Store, Truck, AlertTriangle, Check } from 'lucide-react';
import { askConfirm, askInput } from './AlertCenter';
import { callSupplierOrder } from '../supplierOrder';

// Owner / Manager, inside an order: the part that comes from dropshipping.com.bd.
// Pending order: shows what will be sent; the Confirm button of the order confirms AND sends (onReady gives it `send`).
// Confirmed order that was not sent yet: its own Send button. Sent: order number, status and tracking.
// Sending is a REAL order at the supplier (no test mode), so an area that was only guessed must be picked by a person first.
const CODE_TEXT = { 1: 'New', 2: 'Waiting for their review', 3: 'Approved', 8: 'Packing', 4: 'With the courier', 5: 'Delivered', 6: 'Cancelled at the supplier', 7: 'Returned', 9: 'Returned' };

export default function SupplierSendBox({ order, demo, isOwner, isDarkMode, formatPrice, onReady }) {
  const [view, setView] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [city, setCity] = useState('');
  const [areaId, setAreaId] = useState('');
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = async () => {
    setErr(''); setBusy('load');
    try {
      const v = await callSupplierOrder('preview', { id: order.id }, demo);
      if (!alive.current) return;
      setView(v);
      if (v.city) { setCity(v.city.cityId ? String(v.city.cityId) : ''); setAreaId(v.city.exact && v.city.subCityId ? String(v.city.subCityId) : ''); }
    } catch (e) { if (alive.current) setErr(e.message); }
    if (alive.current) setBusy('');
  };
  useEffect(() => { load(); }, [order.id, order.paymentStatus, order.advancePaid]);

  const cities = (view && view.cities) || [];
  const cityRow = cities.find((c) => String(c.id) === city);
  const otherProblems = ((view && view.problems) || []).filter((t) => t !== 'Choose the city and area.');
  const ready = !!(view && view.items && !otherProblems.length && cityRow && areaId);

  const send = async () => {
    setErr(''); setBusy('send');
    try {
      const r = await callSupplierOrder('send', { id: order.id, cityId: Number(city), subCityId: Number(areaId) }, demo);
      if (!alive.current) return;
      if (r.notSaved) setErr(`Sent as ${r.orderId}, but Dorzi could not save it. Write this number down, then open this order again and press "It is there".`);
      if (r.unknown) setView({ sent: { state: 'unknown' } });
      else setView({ sent: { state: 'sent', supplierOrder: r.orderId, status: r.status, review: r.review, code: r.status === 'pending_review' ? 2 : 3 }, test: r.test });
    } catch (e) { if (alive.current) setErr(e.message); }
    if (alive.current) setBusy('');
  };
  // the order's own Confirm button uses this (null = only confirm, do not send)
  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(() => { if (onReady) onReady(order.id, ready ? { send: () => sendRef.current(), collect: view.money.collect, area: `${((cityRow.areas || []).find((a) => String(a[0]) === areaId) || [])[1] || ''}, ${cityRow.name}` } : null); }, [ready, city, areaId, order.id]);
  useEffect(() => () => { if (onReady) onReady(order.id, null); }, [order.id]);

  const sendNow = async () => {
    if (await askConfirm(`Send order ${order.orderNumber} to dropshipping.com.bd now?\n\nThis is a real order. They start packing it at once.`)) send();
  };
  const act = async (op, data) => {
    setErr(''); setBusy(op);
    try { await callSupplierOrder(op, { id: order.id, ...data }, demo); await load(); } catch (e) { if (alive.current) { setErr(e.message); setBusy(''); } }
  };
  const found = async () => {
    const no = await askInput('Write the order number from the dropshipping.com.bd panel.', { placeholder: 'M74560' });
    if (no) act('found', { orderNo: no });
  };
  const reset = async () => {
    if (await askConfirm('Only continue if you looked in the dropshipping.com.bd panel and this order is NOT there (or they cancelled it). Otherwise the customer gets two parcels.\n\nAllow sending it again?')) act('reset');
  };

  const select = `w-full rounded-lg border px-2 py-2 text-sm ${isDarkMode ? 'bg-[#0f0f0f] border-gray-700' : 'bg-white border-gray-300'}`;
  const small = 'rounded-lg border border-gray-400 px-3 py-2 text-xs font-bold disabled:opacity-50';
  const sent = view && view.sent;
  const t = order.tracking;

  return (
    <div className={`rounded-lg border p-3 text-sm space-y-3 ${isDarkMode ? 'bg-[#121212] border-gray-700' : 'bg-white border-gray-300'}`} data-supplier-send={order.id}>
      <p className="font-bold inline-flex items-center gap-1.5"><Store size={15} /> dropshipping.com.bd <span className="text-xs font-normal text-gray-500">private, customers cannot see this</span></p>
      {busy === 'load' && <p className="text-xs text-gray-500">Checking stock, price and area…</p>}
      {err && <p role="alert" className="rounded bg-red-600/10 p-2 text-xs font-semibold text-red-600 whitespace-pre-line">{err}</p>}
      {err && !view && busy !== 'load' && <button type="button" onClick={load} className={small}>Try again</button>}

      {view && view.marked && <p className="text-xs text-green-700 font-semibold">Marked as ordered by hand.</p>}

      {sent && sent.state === 'sent' && (
        <div className="space-y-1 text-xs">
          <p className={`font-bold text-sm inline-flex items-center gap-1 ${sent.code === 6 ? 'text-red-600' : 'text-green-700'}`}><Check size={15} /> Sent: {sent.supplierOrder} · {CODE_TEXT[sent.code] || CODE_TEXT[sent.status === 'pending_review' ? 2 : 3]}</p>
          {view.test && <p className="font-semibold text-amber-600">Localhost test: nothing was really sent.</p>}
          {sent.review && <p className="text-amber-600 font-semibold">Their note: {sent.review}</p>}
          {t && (t.courier || t.trackingId) && <p className="inline-flex items-center gap-1"><Truck size={13} /> {t.courier} {t.trackingId} {t.link && <a href={t.link} target="_blank" rel="noopener noreferrer" className="underline font-semibold">Open tracking</a>}</p>}
          {sent.code === 6 && isOwner && <button type="button" disabled={!!busy} onClick={reset} className={small}>Allow sending again</button>}
        </div>
      )}

      {sent && sent.state !== 'sent' && (
        <div className="space-y-2 rounded bg-red-600/10 p-2 text-xs">
          <p className="font-bold text-red-600 inline-flex items-center gap-1"><AlertTriangle size={14} /> No clear answer from dropshipping.com.bd</p>
          <p>The order may be there or not. Open their panel and look for {order.orderNumber} or {order.customer && order.customer.phone}.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!!busy} onClick={found} className={small}>It is there</button>
            {isOwner && <button type="button" disabled={!!busy} onClick={reset} className={small}>It is not there</button>}
          </div>
        </div>
      )}

      {view && view.items && (
        <>
          <ul className="text-xs space-y-0.5">
            {view.items.map((it, i) => <li key={i}>{it.name} × {it.quantity} · buy {formatPrice(it.cost)} · sell {formatPrice(it.price)}</li>)}
          </ul>
          <p className="text-xs">
            Delivery man collects <strong>{formatPrice(view.money.collect)}</strong>
            {view.money.parcels > 1 && ` (this parcel only, ${view.money.parcels} parcels in this order)`}
            {cityRow && <> · their delivery charge {formatPrice(cityRow.charge)}</>}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="text-xs font-semibold">City
              <select value={city} onChange={(e) => { setCity(e.target.value); setAreaId(''); }} className={select}>
                <option value="">Choose city</option>
                {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label className="text-xs font-semibold">Area
              <select value={areaId} onChange={(e) => setAreaId(e.target.value)} disabled={!cityRow} className={select}>
                <option value="">Choose area</option>
                {((cityRow && cityRow.areas) || []).map((a) => <option key={a[0]} value={a[0]}>{a[1]}</option>)}
              </select>
            </label>
          </div>
          {!areaId && <p className="text-xs font-semibold text-amber-600">Choose the area that fits the customer's address. The full address goes on the parcel too.</p>}
          {otherProblems.length > 0 && (
            <div className="rounded bg-amber-500/10 p-2 text-xs text-amber-700">
              <p className="font-bold">Cannot be sent yet:</p>
              {otherProblems.map((p) => <p key={p}>• {p}</p>)}
              <button type="button" disabled={!!busy} onClick={load} className={`${small} mt-2`}>Check again</button>
            </div>
          )}
          {order.status === 'Pending'
            ? ready && <p className="text-xs font-semibold text-green-700">Ready. Confirming the order also sends it.</p>
            : order.status === 'Processing' && <button type="button" disabled={!ready || !!busy} onClick={sendNow} className="rounded-lg border border-[#D4AF37] bg-black px-4 py-2 text-sm font-bold text-[#D4AF37] disabled:opacity-40">{busy === 'send' ? 'Sending…' : 'Send to dropshipping.com.bd'}</button>}
        </>
      )}
    </div>
  );
}
