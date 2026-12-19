import React, { useState, useEffect, useRef } from 'react';
import Img from './Img';
import SupplierSendBox from './SupplierSendBox';
import { callSupplierOrder } from '../supplierOrder';
import { askConfirm, askInput } from './AlertCenter';
import { ORDER_STATUSES, DELIVERY_AREA_BN, parcelGroups, splitByParcel, toBanglaDigits } from '../data/shopConfig';
import { requestDelivered, confirmDelivered, rejectDelivered, markDeliveryReceived } from '../orders';
import { updateOrderStatus, isPaidOrder, requestCancelOrder, declineCancelRequest, markOrderPaid, markOrderReturned, deleteOrders, watchOrderSupply, markSupplierOrdered, unmarkSupplierOrdered, supplierKey } from '../orders';
import { formatDateTime, toDate } from '../utils/dates';
import { phoneKey, emailKey } from '../data/shopConfig';
import { watchBlocked, blockPhone, blockEmail, unblockPhone, unblockEmail } from '../blocklist';
import { checkOrderPrices, orderVisibleIds, orderMarkup, lookOffPercent, effectiveTier } from '../data/priceCheck';
import { effectiveFeatures } from '../data/shopBrand';
import { watchPlans, watchPromos } from '../storeSettings';
import { watchLooks } from '../looks';
import { watchAllLandings } from '../landingPages';
import { lookSellIds, sizeFree, shopLookPieceIds } from '../data/catalog';
import { watchAllShops } from '../shops';
import { courierVerdict, checkCourierMany } from '../courierCheck';

const STATUS_STYLE = {
  Pending: 'bg-yellow-500/15 text-yellow-600',
  Processing: 'bg-blue-500/15 text-blue-500',
  Shipped: 'bg-purple-500/15 text-purple-500',
  Delivered: 'bg-green-500/15 text-green-600',
  Cancelled: 'bg-red-500/15 text-red-500',
};

const PAYMENT_STYLE = {
  Paid: 'text-green-600',
  'Awaiting payment': 'text-yellow-600',
  'Awaiting verification': 'text-orange-600',
  'Cash on Delivery': 'text-gray-500',
};

const csv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

export default function OrdersPanel({ orders, products = [], productCosts = {}, isDarkMode, formatPrice, adminName, loggedInUserEmail, canUnblock, isOwner, canDeliver = false, showSupplier = true, focusId = null }) {
  // focusId: show only that order, already open, without the filters / blocked list (Admin CRM → customer → order history)
  const [filter, setFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  // History starts on today's date (the device's own date). Both dates can be changed, or cleared with "All dates".
  const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const [fromDate, setFromDate] = useState(todayStr);
  const [toDate_, setToDate] = useState(todayStr);
  const [blocked, setBlocked] = useState({ phones: {}, emails: {} });
  const [showBlocked, setShowBlocked] = useState(false);
  const [copiedId, setCopiedId] = useState('');
  const [openIds, setOpenIds] = useState(() => (focusId ? { [focusId]: true } : {})); // which orders are expanded (all start collapsed)
  const toggleOpen = (id) => setOpenIds((m) => ({ ...m, [id]: !m[id] }));
  // Paid orders: Manager / Admin send a cancel request (reason box), the Owner decides
  const [reqOpen, setReqOpen] = useState({});
  const [reqText, setReqText] = useState({});

  useEffect(() => {
    const stop = watchBlocked(setBlocked);
    return () => stop();
  }, []);

  // Which supplier shops each order was already placed at (private, team members only)
  const [supply, setSupply] = useState({});
  useEffect(() => {
    if (!showSupplier) return undefined; // Admins never see supplier details
    const stop = watchOrderSupply(setSupply, (err) => console.error('Could not load supplier orders:', err));
    return () => stop();
  }, []);

  // The browser saves the order, so its prices are checked against the live products / shop before it is confirmed
  // (only Pending orders: later the store price may change on purpose)
  const [shops, setShops] = useState({});
  useEffect(() => watchAllShops((list) => setShops(Object.fromEntries(list.map((s) => [s.slug, s]))), () => {}), []);
  const [plans, setPlans] = useState(null);
  useEffect(() => watchPlans(setPlans), []);
  const [promos, setPromos] = useState(null);
  useEffect(() => watchPromos(setPromos), []);
  // the looks (when a Pending order has a full-look discount, or comes from a shop: Premium shops sell look pieces)
  const [lookItems, setLookItems] = useState(null);
  const [lookDocs, setLookDocs] = useState([]);
  const needLooks = orders.some((o) => o.status === 'Pending' && (o.lookOff || o.shop));
  useEffect(() => (needLooks ? watchLooks((l) => { setLookDocs(l); setLookItems(Object.fromEntries(l.map((x) => [x.id, { items: x.items || [], pct: lookOffPercent(x.who) }]))); }) : undefined), [needLooks]);
  // landing pages: their offer prices, for Pending orders with an item from a landing page (items[].landing)
  const [landings, setLandings] = useState(null);
  const needLandings = orders.some((o) => o.status === 'Pending' && (o.items || []).some((it) => it && it.landing));
  useEffect(() => (needLandings ? watchAllLandings(setLandings) : undefined), [needLandings]);
  // Courier history badge (BD Courier, api/plan.js?action=courier-check) on open orders of the last 7 days.
  // Saved answers are reused (30 days); new numbers use the team's daily check limit, at most 10 per open.
  const [courier, setCourier] = useState({});
  const askedCourier = useRef(new Set());
  const courierOpen = (o) => !['Cancelled', 'Delivered'].includes(o.status) && !o.returned && (Date.now() - (toDate(o.createdAt) || 0)) < 7 * 864e5;
  const courierKeys = [...new Set((focusId ? orders.filter((o) => o.id === focusId) : orders).filter(courierOpen).map((o) => phoneKey(o.customer?.phone)))].filter((k) => /^01[3-9][0-9]{8}$/.test(k)).sort().join(',');
  useEffect(() => {
    const want = courierKeys ? courierKeys.split(',').filter((k) => !askedCourier.current.has(k)) : [];
    if (!want.length) return undefined;
    const t = setTimeout(() => {
      want.forEach((k) => askedCourier.current.add(k));
      checkCourierMany(want).then((r) => setCourier((m) => ({ ...m, ...r }))).catch((e) => console.error('Courier check:', e.message || e));
    }, 800);
    return () => clearTimeout(t);
  }, [courierKeys]);
  const COURIER_TONE = { green: 'bg-green-600/15 text-green-700', amber: 'bg-amber-500/20 text-amber-700', red: 'bg-red-600 text-white', gray: 'bg-gray-500/15 text-gray-500' };

  // Possible duplicate: another not-cancelled order from the same phone within 24 hours with a same product
  const dupOf = (() => {
    const out = {};
    const live_ = orders.filter((o) => o.status !== 'Cancelled');
    const byPhone = {};
    live_.forEach((o) => { const k = phoneKey(o.customer?.phone); if (k) (byPhone[k] = byPhone[k] || []).push(o); });
    const itemKeys = (o) => new Set((o.items || []).map((i) => String(i.id || i.name || '')).filter(Boolean));
    Object.values(byPhone).forEach((list) => {
      if (list.length < 2) return;
      list.forEach((a) => list.forEach((b) => {
        if (a.id === b.id) return;
        if (Math.abs((toDate(a.createdAt) || 0) - (toDate(b.createdAt) || 0)) > 864e5) return;
        const ka = itemKeys(a);
        if ([...itemKeys(b)].some((k) => ka.has(k))) (out[a.id] = out[a.id] || []).push(b.orderNumber);
      }));
    });
    return out;
  })();
  const productsById = Object.fromEntries(products.map((p) => [String(p.id), p]));
  const priceCheck = (o) => {
    if (o.status !== 'Pending' || !products.length) return { ok: true, problems: [] };
    const shop = o.shop ? shops[o.shop] : null;
    const looksOn = !!shop && (shop.planExempt || !!effectiveFeatures(shop, effectiveTier(shop), (plans || {}).tierFeatures).looks);
    return checkOrderPrices(o, productsById, shop, orderVisibleIds(o, shop, productsById, plans), promos,
      lookItems && Object.fromEntries(Object.entries(lookItems).map(([k, v]) => [k, { ids: lookSellIds(v.items, productsById), pct: v.pct }])),
      looksOn ? shopLookPieceIds(lookDocs, productsById) : null, landings);
  };

  // ---- Dropshipping: cost, profit and the text to paste into the supplier's site ----
  // Supplier's own delivery fee per supplier order (same for every area for now)
  const SUPPLIER_DELIVERY_BY_AREA = { 'Inside Dhaka': 70, 'Outside Dhaka': 130 };
  // SelfShop: base fee for the first item + a small extra for every additional item (seen at 3 items: 70 + 30 extra)
  const SUPPLIER_EXTRA_PER_ITEM = 15;
  const supplierDelivery = (o, units) => (SUPPLIER_DELIVERY_BY_AREA[o.deliveryArea] || SUPPLIER_DELIVERY_BY_AREA['Outside Dhaka']) + SUPPLIER_EXTRA_PER_ITEM * Math.max(0, (units || 1) - 1);
  // With Partial Payment + advance delivery "No", SelfShop's displayed profit already includes the delivery fee you pay now (profit = selling - cost + delivery), so it comes back to you
  const DELIVERY_REFUNDED = true;
  // Per order: tick if the customer already paid the delivery charge to you in advance (bKash / Nagad)
  const [advance, setAdvance] = useState({});
  // Cost comes from the private "productCosts" (set in the product form). Items are grouped by supplier shop.
  const supplyInfo = (o) => {
    const groups = {};
    const missing = [];
    let cost = 0;
    (o.items || []).forEach((it) => {
      const c = productCosts[String(it.id)];
      const qty = parseInt(it.quantity, 10) || 0;
      if (!c || c.supplierCost === undefined || c.supplierCost === null || c.supplierCost === '') { missing.push(it.name); return; }
      const name = String(c.supplierName || 'Supplier').trim() || 'Supplier';
      const g = groups[supplierKey(name)] || (groups[supplierKey(name)] = { key: supplierKey(name), name, items: [], cost: 0, sell: 0, units: 0 });
      // the supplier's price for this color when the colors are priced differently, otherwise the one product price
      const ccs = c.colorCosts || {};
      const ccKey = Object.keys(ccs).find((k) => k.toLowerCase() === String(it.color || '').trim().toLowerCase());
      const unitCost = ccKey !== undefined ? (Number(ccs[ccKey]) || 0) : (Number(c.supplierCost) || 0);
      const line = unitCost * qty;
      const cl = c.colorLinks || {};
      const colorKey = Object.keys(cl).find((k) => k.toLowerCase() === String(it.color || '').trim().toLowerCase());
      const ca = c.colorAltLinks || {};
      const caKey = Object.keys(ca).find((k) => k.toLowerCase() === String(it.color || '').trim().toLowerCase());
      g.items.push({ ...it, colorAlts: caKey ? ca[caKey] : [], link: (colorKey && cl[colorKey]) || c.supplierLink || '', unitCost, alts: Array.isArray(c.extraSuppliers) ? c.extraSuppliers : [] });
      g.cost += line;
      g.sell += (Number(it.price) || 0) * qty;
      g.units += qty;
      cost += line;
    });
    const revenue = (Number(o.subtotal) || 0) - (Number(o.discount) || 0);
    // an admin's shop sold this above the store price: that markup belongs to the shop owner
    const markup = orderMarkup(o); // minus the shop's own promo code (src/data/priceCheck.js)
    const list = Object.values(groups);
    list.forEach((g) => { g.delivery = supplierDelivery(o, g.units); });
    const delivery = list.reduce((a, g) => a + g.delivery, 0);
    const total = Number(o.total) || 0;
    const online = o.paymentMethod === 'Online Payment' || o.paymentMethod === 'Manual bKash / Nagad';
    const sellTotal = list.reduce((a, g) => a + g.sell, 0) || 1;
    const adv = !online && (!!advance[o.id] || Number(o.advancePaid) > 0);
    const shipping = Number(o.shipping) || 0;
    // what to enter / pay on the supplier's confirm page, per supplier order
    list.forEach((g) => {
      const share = g.sell / sellTotal;
      const customerPart = Math.round(total * share);
      if (online) {
        g.plan = { mode: 'full', sellingPrice: g.cost, payNow: g.cost + g.delivery, collect: 0 };
      } else if (adv) {
        const sp = Math.max(0, Math.round((total - shipping) * share));
        g.plan = { mode: 'advance', sellingPrice: sp, payNow: g.delivery, collect: sp };
      } else {
        g.plan = { mode: 'door', sellingPrice: Math.max(0, customerPart - g.delivery), payNow: g.delivery, collect: customerPart };
      }
    });
    // real profit = what the customer pays in total - supplier cost - supplier delivery (paid upfront)
    // delivery taken at the door (no advance): the supplier's courier fee is charged again and not refunded
    const extra = (!online && !adv && !DELIVERY_REFUNDED) ? delivery : 0;
    return { groups: list, missing, cost, revenue, delivery, total, online, adv, markup, profit: total - cost - delivery - extra, hasSupplier: list.length > 0 };
  };
  const placedAt = (o, g) => (supply[o.id] && supply[o.id].placed && supply[o.id].placed[g.key]) || null;

  // City / Zone / Area / House-Road are saved on separate labelled lines in the address
  const parseAddress = (addr) => {
    const out = {};
    String(addr || '').split('\n').forEach((line) => {
      const m = line.match(/^\s*(House\/Road|Area|Zone|City)\s*:\s*(.*)$/i);
      if (m) out[m[1].toLowerCase()] = m[2].trim();
    });
    return out;
  };

  // Everything the supplier's "confirm order" page asks for, in one block (no cost / profit inside)
  const supplierText = (o, g) => {
    const money = (n) => `${Number(n || 0).toLocaleString('en-US')} BDT`;
    const a = parseAddress(o.customer?.address);
    const lines = [
      `${g.name.toUpperCase()} ORDER (Dorzi ${o.orderNumber})`,
      '',
      `Customer name: ${o.customer?.name || ''}`,
      `Customer phone: ${o.customer?.phone || ''}`,
    ];
    if (a.city || a.zone) {
      lines.push(`City / District: ${a.city || ''}`, `Zone: ${a.zone || ''}`);
      if (a.area) lines.push(`Area: ${a.area}`);
      lines.push(`Customer address: ${a['house/road'] || ''}`);
    } else {
      lines.push('Customer address:', `${o.customer?.address || ''}`);
    }
    if (o.customer?.notes) lines.push(`Custom note: ${o.customer.notes}`);
    lines.push('', 'PRODUCTS:');
    g.items.forEach((it, i) => {
      const bits = [it.size && it.size !== 'Standard' ? `Size ${it.size}` : '', it.color ? `Color ${it.color}` : ''].filter(Boolean).join(', ');
      lines.push(`${i + 1}. ${it.name}${bits ? ` (${bits})` : ''} x ${it.quantity}`);
      if (it.link) lines.push(`   ${it.link}`);
    });
    lines.push('', `Selling price (items): ${money(g.sell)}`);
    if (o.discount > 0) lines.push(`Order discount given to customer: -${money(o.discount)}`);
    lines.push(`Delivery charge taken by Dorzi: ${o.shipping === 0 ? 'FREE' : money(o.shipping)}`);
    lines.push(`Customer pays in total: ${money(o.total)}${o.paymentStatus === 'Paid' ? ' (already paid)' : ''}`);
    return lines.join('\n');
  };
  const copyText = async (text, id) => {
    try { await navigator.clipboard.writeText(text); }
    catch (e) {
      const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch (e2) {}
      document.body.removeChild(ta);
    }
    setCopiedId(id);
    setTimeout(() => setCopiedId((c) => (c === id ? '' : c)), 2000);
  };
  const doMarkPlaced = async (o, g) => {
    const no = await askInput(`You placed this order at ${g.name}.\n\nWrite the ${g.name} order number (optional), then press OK.`, { placeholder: 'e.g. order number from ' + g.name });
    if (no === null) return;
    run(o.id, () => markSupplierOrdered(o.id, g, no, staff));
  };
  const doUnmarkPlaced = async (o, g) => {
    if (!(await askConfirm(`Remove the "ordered at ${g.name}" mark from this order?`))) return;
    run(o.id, () => unmarkSupplierOrdered(o.id, g.name));
  };

  const staff = { email: loggedInUserEmail, name: adminName || loggedInUserEmail };
  const myEmail = String(loggedInUserEmail || '').toLowerCase();
  // "Request delivered": an Admin who sold or confirmed a Confirmed / Shipped order asks the Owner / a Manager to mark it Delivered
  const canRequestDelivered = (o) => !canDeliver && ['Processing', 'Shipped'].includes(o.status) && !o.deliveredRequest
    && (String(o.soldBy || '').toLowerCase() === myEmail || String(o.confirmedBy || '').toLowerCase() === myEmail);
  const myRejected = (o) => !!o.deliveredReject && String(o.deliveredReject.requestBy || '').toLowerCase() === myEmail;
  const askDelivered = async (o) => {
    if (!(await askConfirm(`Ask the Owner / a Manager to mark order ${o.orderNumber} as Delivered?`))) return;
    run(o.id, () => requestDelivered(o.id, staff));
  };
  const doConfirmDelivered = async (o) => {
    if (!(await askConfirm(`Mark order ${o.orderNumber} as Delivered (requested by ${o.deliveredRequest.byName || o.deliveredRequest.by})?`))) return;
    run(o.id, async () => {
      const { skipped } = await confirmDelivered(o.id, staff);
      if (skipped && skipped.length) alert('The order was updated, but the stock of these items was NOT changed:\n' + skipped.join('\n'));
    });
  };
  const doRejectDelivered = async (o) => {
    const note = await askInput(`Reject the delivery request for ${o.orderNumber}? Write a short note for ${o.deliveredRequest.byName || 'the Admin'} (optional):`, { placeholder: 'e.g. courier has not delivered it yet' });
    if (note === null || note === undefined) return;
    run(o.id, () => rejectDelivered(o.id, o, note, staff));
  };
  // Orders where the customer went to the payment page but has not paid (cancelled / closed the page): kept out of the normal list
  // (only orders placed since online payment started on 3 Nov 2026 count; older ones always show)
  const GATE = new Date('2026-11-03T00:00:00+08:00');
  // bKash Send Money (manualPay) whose TrxID the Owner has not checked yet: stays in the list, but cannot be confirmed
  const needsVerify = (o) => !!o.manualPay && o.paymentStatus !== 'Paid'
    && (o.paymentMethod !== 'Cash on Delivery' || !(Number(o.advancePaid) > 0));
  // what the customer still has to pay before the order can go on: { kind, amount } or null
  const payDue = (o) => {
    if (o.status !== 'Pending' || o.paymentStatus === 'Paid' || o.manualPay) return null;
    if (o.paymentMethod === 'Online Payment') return { kind: 'full', amount: Number(o.total) || 0 };
    if (o.paymentMethod === 'Cash on Delivery' && Number(o.shipping) > 0 && !(Number(o.advancePaid) > 0)) return { kind: 'advance', amount: Number(o.shipping) || 0 };
    return null;
  };
  // the page where the customer pays an order that is already saved (bKash / card / Send Money)
  const payLink = (o) => { const d = payDue(o); return d ? `https://www.dorzi.store/?pay=due&order=${encodeURIComponent(o.orderNumber)}&kind=${d.kind}&amt=${Math.round(d.amount)}` : ''; };
  const isUnpaid = (o) => {
    if (o.status !== 'Pending') return false;
    if (o.manualPay) return false; // Send Money: shown in the list for the Owner to check
    const d = toDate(o.createdAt);
    if (!d || d < GATE) return false;
    if (o.paymentMethod === 'Online Payment') return o.paymentStatus !== 'Paid';
    return o.paymentMethod === 'Cash on Delivery' && Number(o.shipping) > 0 && !(Number(o.advancePaid) > 0);
  };
  const unpaidList = orders.filter(isUnpaid);
  const live = orders.filter((o) => !isUnpaid(o));
  const countOf = (s) => live.filter((o) => o.status === s).length;

  const q = search.trim().toLowerCase();
  // Search matches the order number, name, phone, the payment TrxID / sender number, and the product names
  const searchBits = (o) => [
    o.orderNumber, o.customer?.name, o.customer?.phone,
    o.paymentTranId, o.paymentBankTranId, o.advanceTranId, o.advanceBankTranId,
    ...(Array.isArray(o.items) ? o.items.map((it) => it && it.name) : []),
  ];
  // History = finished orders (Delivered / Cancelled), optionally limited to a date range
  const FINISHED = ['Delivered', 'Cancelled'];
  const rangeStart = fromDate ? new Date(`${fromDate}T00:00:00`) : null;
  const rangeEnd = toDate_ ? new Date(`${toDate_}T23:59:59.999`) : null;
  const inRange = (o) => {
    const d = toDate(o.createdAt);
    if (!d) return false;
    return (!rangeStart || d >= rangeStart) && (!rangeEnd || d <= rangeEnd);
  };
  const historyList = orders.filter((o) => FINISHED.includes(o.status) && inRange(o));
  const visible = focusId ? orders.filter((o) => o.id === focusId) : (filter === 'Unpaid' ? unpaidList : live).filter((o) => {
    if (filter === 'Unpaid') return !q || searchBits(o).some((v) => String(v || '').toLowerCase().includes(q));
    if (filter === 'History') return FINISHED.includes(o.status) && inRange(o) && (!q || searchBits(o).some((v) => String(v || '').toLowerCase().includes(q)));
    if (filter !== 'All' && o.status !== filter) return false;
    if (!q) return true;
    return searchBits(o).some((v) => String(v || '').toLowerCase().includes(q));
  });

  // ---- dropshipping.com.bd: confirming an order also sends it there (Owner / Manager, SupplierSendBox) ----
  const [sendReady, setSendReady] = useState({});
  const onSendReady = (id, r) => setSendReady((m) => (m[id] === r ? m : { ...m, [id]: r }));
  const fromMohasagor = (o) => showSupplier && supplyInfo(o).groups.some((g) => g.items.some((it) => /dropshipping\.com\.bd\/shop\//i.test(it.link)));
  const sendBox = (o) => (['Pending', 'Processing', 'Shipped', 'Delivered'].includes(o.status) && fromMohasagor(o) && !isUnpaid(o) && !needsVerify(o)
    ? <SupplierSendBox order={o} isOwner={isOwner} isDarkMode={isDarkMode} formatPrice={formatPrice} onReady={onSendReady}
        demo={import.meta.env.DEV ? { order: o, costs: Object.fromEntries((o.items || []).map((it) => [String(it.id), productCosts[String(it.id)] || null])) } : null} />
    : null);
  // tracking of sent orders: asked when the Orders page opens, the server asks the supplier at most once an hour
  useEffect(() => { if (showSupplier && !import.meta.env.DEV) callSupplierOrder('status').catch((e) => console.error('Supplier tracking:', e.message)); }, [showSupplier]);
  const confirmAndSend = async (o, warning) => {
    const r = sendReady[o.id];
    if (!r) { setStatus(o, 'Processing', warning); return; }
    if (!(await askConfirm(`${warning ? `${warning}\n\n` : ''}Confirm order ${o.orderNumber} and send it to dropshipping.com.bd?\n\nArea: ${r.area}\nDelivery man collects: ${formatPrice(r.collect)}\n\nThis is a real order. They start packing it at once.`))) return;
    // sent only when the confirm went through (stock was enough)
    if (await setStatus(o, 'Processing', '')) await r.send();
  };

  const run = async (orderId, fn) => {
    setError('');
    setBusyId(orderId);
    let ok = true;
    try { await fn(); } catch (err) { ok = false; setError(err.code === 'permission-denied' ? 'Permission denied. Make sure the latest Firestore rules are published.' : (err.message || 'Could not update the order.')); }
    setBusyId(null);
    return ok;
  };

  const setStatus = async (o, status, confirmText) => {
    if (confirmText && !(await askConfirm(confirmText))) return false;
    return run(o.id, async () => {
      const { skipped } = await updateOrderStatus(o.id, status, staff);
      if (skipped && skipped.length) {
        alert('The order was updated, but the stock of these items was NOT changed (they are not in Firestore yet, or the size no longer exists):\n' + skipped.join('\n') + '\nUpdate their stock by hand.');
      }
    });
  };

  const cancelConfirmText = (o) => isPaidOrder(o)
    ? `Cancel order ${o.orderNumber}?\n\nThis order is already PAID online. Cancelling does NOT refund the customer automatically: refund them yourself (ShadhinPay or UddoktaPay panel, or bKash / Nagad) after cancelling.`
    : `Cancel order ${o.orderNumber}?`;
  const sendCancelRequest = (o) => {
    const text = (reqText[o.id] || '').trim();
    if (text.length < 5) { setError('Please write why this paid order should be cancelled (at least 5 letters).'); return; }
    run(o.id, async () => {
      const { notified } = await requestCancelOrder(o.id, text, staff);
      setReqOpen((m) => ({ ...m, [o.id]: false }));
      setReqText((m) => ({ ...m, [o.id]: '' }));
      alert(notified ? 'Cancel request sent. The Owner got a notification and will decide.' : 'Cancel request sent. The Owner will see it in the Orders tab.');
    });
  };
  const declineRequest = async (o) => {
    const note = await askInput(`Decline the cancel request for ${o.orderNumber}? You can write a short note for the team (optional).`, { placeholder: 'e.g. Customer already confirmed, parcel is ready' });
    if (note === null) return;
    run(o.id, () => declineCancelRequest(o.id, o, note, staff));
  };

  const doBlockPhone = async (o) => {
    if (!(await askConfirm(`Block the phone number ${o.customer?.phone}? New orders from this number will be refused.`))) return;
    run(o.id, () => blockPhone(o.customer.phone, o.orderNumber, staff));
  };
  const doBlockEmail = async (o) => {
    if (!(await askConfirm(`Block the account ${o.email}? New orders from this account will be refused.`))) return;
    run(o.id, () => blockEmail(o.email, o.orderNumber, staff));
  };
  const doUnblock = async (kind, key) => {
    if (!(await askConfirm('Unblock this customer?'))) return;
    run(key, () => (kind === 'phone' ? unblockPhone(key) : unblockEmail(key)));
  };
  const blockedCount = Object.keys(blocked.phones).length + Object.keys(blocked.emails).length;

  // One block of text with everything a supplier / courier needs, ready to paste into WhatsApp
  const orderText = (o) => {
    const money = (n) => `${Number(n || 0).toLocaleString('en-US')} BDT`;
    const lines = [
      `ORDER ${o.orderNumber}`,
      `Date: ${formatDateTime(o.createdAt)}`,
      '',
      `Name: ${o.customer?.name || ''}`,
      `Phone: ${o.customer?.phone || ''}`,
      'Address:',
      `${o.customer?.address || ''}`,
      `Delivery area: ${o.deliveryArea || ''}`,
    ];
    if (o.customer?.notes) lines.push(`Customer comment: ${o.customer.notes}`);
    lines.push('', 'PRODUCTS:');
    (o.items || []).forEach((it, i) => {
      const bits = [it.size && it.size !== 'Standard' ? `Size ${it.size}` : '', it.color ? `Color ${it.color}` : ''].filter(Boolean).join(', ');
      lines.push(`${i + 1}. ${it.name}${bits ? ` (${bits})` : ''} x ${it.quantity} = ${money(it.price * it.quantity)}`);
    });
    lines.push('', `Subtotal: ${money(o.subtotal)}`);
    if (o.discount > 0) lines.push(`Discount${o.discountLabel ? ` (${o.discountLabel})` : ''}: -${money(o.discount)}`);
    if (o.lookOff && o.lookOff.amount > 0) lines.push(`Full look 10% off: -${money(o.lookOff.amount)}`);
    if (o.coupon && o.coupon.amount > 0) lines.push(`Promo ${o.coupon.code} (${o.coupon.percent}%): -${money(o.coupon.amount)}`);
    lines.push(`Delivery: ${o.shipping === 0 ? 'FREE' : money(o.shipping)}`, `TOTAL: ${money(o.total)}`, '');
    const toCollect = o.paymentStatus === 'Paid' ? 0 : Math.max(0, o.total - (Number(o.advancePaid) || 0));
    lines.push(`Payment: ${o.paymentMethod} (${o.paymentStatus})`, `Collect from customer: ${money(toCollect)}`);
    return lines.join('\n');
  };
  // Evan 13 Dec 2026: a ready Bangla message for the customer's WhatsApp (one click opens WhatsApp with it; it can be
  // edited there before Send): order, products, what is paid / left, and with 2+ parcels how much each delivery man gets
  const customerWaText = (o) => {
    const tk = (n) => `৳${Number(n || 0).toLocaleString('en-US')}`;
    const items = o.items || [];
    const dueNow = payDue(o);
    const lines = [`আসসালামু আলাইকুম ${o.customer?.name || ''},`, dueNow ? `Dorzi (দর্জি) তে আপনার অর্ডার ${o.orderNumber} নেওয়া হয়েছে। পেমেন্ট হলেই অর্ডার কনফার্ম হবে।` : `Dorzi (দর্জি) তে আপনার অর্ডার ${o.orderNumber} কনফার্ম হয়েছে। ধন্যবাদ!`, '', 'পণ্য:'];
    items.forEach((it, i) => {
      const noSize = productsById[String(it.id)] && sizeFree(productsById[String(it.id)]); // Three Piece / Saree / Bags: size hidden
      const bits = [it.color, it.size && it.size !== 'Standard' && !noSize ? `Size ${it.size}` : ''].filter(Boolean).join(', ');
      lines.push(`${toBanglaDigits(i + 1)}. ${it.name}${bits ? ` (${bits})` : ''} × ${it.quantity}`);
    });
    lines.push('', `মোট: ${tk(o.total)}${Number(o.shipping) > 0 ? ` (ডেলিভারি চার্জ ${tk(o.shipping)} সহ)` : ' (ডেলিভারি ফ্রি)'}`);
    const paid = o.paymentStatus === 'Paid';
    const adv = Number(o.advancePaid) || 0;
    const due = paid ? 0 : Math.max(0, (Number(o.total) || 0) - adv);
    if (dueNow) {
      lines.push('', dueNow.kind === 'full' ? `এখন ${tk(dueNow.amount)} পেমেন্ট করুন এই লিংকে (বিকাশ, কার্ড বা বিকাশে সেন্ড মানি):` : `আগে ডেলিভারি চার্জ ${tk(dueNow.amount)} পেমেন্ট করুন এই লিংকে (বিকাশ, কার্ড বা বিকাশে সেন্ড মানি), বাকি ${tk(due - dueNow.amount)} পণ্য হাতে পেয়ে দিবেন:`, payLink(o));
    } else if (paid) lines.push('পুরো টাকা অনলাইনে পরিশোধ হয়েছে। পণ্য হাতে পেলে আর কিছু দিতে হবে না।');
    else if (adv > 0) lines.push(`ডেলিভারি চার্জ ${tk(adv)} পরিশোধ হয়েছে। বাকি ${tk(due)} পণ্য হাতে পেয়ে দিবেন।`);
    else lines.push(`পণ্য হাতে পেয়ে ${tk(due)} দিবেন।`);
    const groups = parcelGroups(items, productsById);
    if (groups.length > 1) {
      const parts = splitByParcel(due, groups);
      lines.push('', `আপনার পণ্যগুলো ${toBanglaDigits(groups.length)}টি আলাদা Warehouse থেকে ${toBanglaDigits(groups.length)}টি পার্সেলে আসবে:`);
      groups.forEach((g, i) => lines.push(`পার্সেল ${toBanglaDigits(i + 1)}: ${g.names.join(', ')}${due > 0 ? ` → এই পার্সেলের ডেলিভারি ম্যানকে ${tk(parts[i])}` : ''}`));
      if (due > 0) lines.push('পার্সেল আলাদা আলাদা আসবে, তাই টাকাও আলাদা দিবেন। পুরো টাকা একজনকে দিবেন না।');
    }
    lines.push('', 'কোনো প্রশ্ন থাকলে এখানেই মেসেজ দিন।', 'Dorzi · দর্জি');
    return lines.join('\n');
  };
  const customerWaLink = (o) => {
    const d = String(o.customer?.phone || '').replace(/\D/g, '').replace(/^88/, '');
    return d.length >= 10 ? `https://wa.me/88${d}?text=${encodeURIComponent(customerWaText(o))}` : '';
  };
  const copyOrder = async (o) => {
    const text = orderText(o);
    try { await navigator.clipboard.writeText(text); }
    catch (e) {
      const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch (e2) {}
      document.body.removeChild(ta);
    }
    setCopiedId(o.id);
    setTimeout(() => setCopiedId((c) => (c === o.id ? '' : c)), 2000);
  };

  const clearHistory = async () => {
    if (!isOwner) return;
    if (!rangeStart || !rangeEnd) { setError('Choose both dates (From and To) to clear history.'); return; }
    if (rangeStart > rangeEnd) { setError('The From date must be before the To date.'); return; }
    if (historyList.length === 0) { setError('There are no finished orders in this date range.'); return; }
    if (!(await askConfirm(`Permanently delete ${historyList.length} finished order(s) (Delivered / Cancelled) from ${fromDate} to ${toDate_}?\n\nThis cannot be undone. Tip: press "Export Orders to CSV" first to keep a copy.\nThe customers will also stop seeing these orders in their account.`))) return;
    setError('');
    setBusyId('history');
    try { await deleteOrders(historyList.map((o) => o.id)); alert('History cleared.'); }
    catch (err) { setError(err.code === 'permission-denied' ? 'Permission denied. Publish the latest Firestore rules (only the Owner can clear history).' : (err.message || 'Could not clear history.')); }
    setBusyId(null);
  };

  const exportCSV = () => {
    const rows = ['Order Number,Date,Customer,Phone,Address,Delivery Area,Items,Subtotal (BDT),Discount (BDT),Delivery (BDT),Total (BDT),Payment Method,Payment Status,Status'];
    (filter === 'History' ? historyList : orders).forEach((o) => {
      const items = (o.items || []).map((i) => `${i.name}${i.size && i.size !== 'Standard' ? ` (${i.size})` : ''} x${i.quantity}`).join('; ');
      rows.push([o.orderNumber, formatDateTime(o.createdAt), o.customer?.name, o.customer?.phone, o.customer?.address, o.deliveryArea, items, o.subtotal, o.discount || 0, o.shipping, o.total, o.paymentMethod, o.paymentStatus, o.status].map(csv).join(','));
    });
    const blob = new Blob([rows.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `dorzi-orders-${Date.now()}.csv`;
    a.click();
  };

  const cardClass = `p-5 sm:p-6 rounded-lg border space-y-4 ${isDarkMode ? 'bg-[#161616] border-gray-800' : 'bg-white border-gray-200 shadow-sm'}`;
  const innerClass = `rounded border p-3 text-xs space-y-1 ${isDarkMode ? 'bg-[#121212] border-gray-800' : 'bg-gray-50 border-gray-200'}`;
  const btn = 'px-4 py-2 rounded text-[11px] font-bold uppercase tracking-wider transition disabled:opacity-50';

  return (
    <div className="space-y-5">
      {focusId && error && <p className="text-xs p-3 rounded border border-red-500/40 text-red-500 bg-red-500/10">{error}</p>}
      {!focusId && (<>
      {/* summary + filters */}
      <div className={`${cardClass} !space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-gray-500">Total orders: <strong className="font-bold">{orders.length}</strong></p>
          <button onClick={exportCSV} className="bg-[#D4AF37] text-black text-xs font-bold px-4 py-2 rounded uppercase tracking-wider">Export Orders to CSV</button>
        </div>
        <div className="flex flex-wrap gap-2">
          {['All', ...ORDER_STATUSES, 'History', ...(unpaidList.length ? ['Unpaid'] : [])].map((s) => (
            <button
              key={s}
              onClick={() => setFilter(s)}
              className={`px-3 py-1.5 rounded text-[11px] font-bold uppercase tracking-wider transition ${filter === s ? 'bg-[#D4AF37] text-black' : 'bg-gray-200 dark:bg-[#222] text-gray-700 dark:text-gray-300'}`}
            >
              {s === 'Unpaid' ? 'Unpaid (not paid online)' : s} ({s === 'All' ? live.length : s === 'Unpaid' ? unpaidList.length : s === 'History' ? live.filter((o) => FINISHED.includes(o.status)).length : countOf(s)})
            </button>
          ))}
        </div>
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by order number, name, phone, TrxID or product..."
          className={`w-full border p-2.5 text-xs rounded focus:outline-none focus:border-[#D4AF37] ${isDarkMode ? 'bg-[#121212] border-gray-700 text-white' : 'bg-gray-50 border-gray-300 text-black'}`}
        />
        {filter === 'History' && (
          <div className={`${innerClass} !space-y-3`}>
            <p className="text-gray-500">History shows finished orders (Delivered and Cancelled). It opens on today's date. Change the From / To dates to see other days (or press All dates), {isOwner ? 'and clear them to keep the panel clean.' : 'for your records.'}</p>
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-[11px] font-semibold text-gray-500">From
                <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className={`block mt-1 border p-2 text-xs rounded ${isDarkMode ? 'bg-[#121212] border-gray-700 text-white' : 'bg-white border-gray-300 text-black'}`} />
              </label>
              <label className="text-[11px] font-semibold text-gray-500">To
                <input type="date" value={toDate_} onChange={(e) => setToDate(e.target.value)} className={`block mt-1 border p-2 text-xs rounded ${isDarkMode ? 'bg-[#121212] border-gray-700 text-white' : 'bg-white border-gray-300 text-black'}`} />
              </label>
              <button type="button" onClick={() => { setFromDate(todayStr()); setToDate(todayStr()); }} className="text-xs underline text-gray-500 pb-2">Today</button>
              {(fromDate || toDate_) && <button type="button" onClick={() => { setFromDate(''); setToDate(''); }} className="text-xs underline text-gray-500 pb-2">All dates</button>}
              <span className="text-xs text-gray-500 pb-2">{historyList.length} order(s) in this range</span>
              {isOwner
                ? <button type="button" disabled={busyId === 'history'} onClick={clearHistory} className="ml-auto bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold uppercase tracking-wider px-4 py-2 rounded disabled:opacity-50">{busyId === 'history' ? 'Clearing...' : 'Clear history'}</button>
                : <span className="ml-auto text-[11px] text-gray-500 pb-2">Only the Owner can clear history.</span>}
            </div>
          </div>
        )}
        {error && <p className="text-xs p-3 rounded border border-red-500/40 text-red-500 bg-red-500/10">{error}</p>}
        {!canDeliver && orders.some(myRejected) && (
          <div className="text-xs p-3 rounded border border-red-500/40 text-red-500 bg-red-500/10">
            <p className="font-bold">Delivery request rejected</p>
            {orders.filter(myRejected).map((o) => <p key={o.id}>{o.orderNumber}: rejected by {o.deliveredReject.byName || o.deliveredReject.by}{o.deliveredReject.note ? ` · "${o.deliveredReject.note}"` : ''}</p>)}
          </div>
        )}
        {canDeliver && orders.some((o) => o.deliveredRequest) && (
          <p className="text-xs p-3 rounded border border-[#D4AF37]/50 text-[#D4AF37] bg-[#D4AF37]/10 font-semibold">{orders.filter((o) => o.deliveredRequest).length} order(s) wait for you to confirm delivery: {orders.filter((o) => o.deliveredRequest).map((o) => o.orderNumber).join(', ')}</p>
        )}
      </div>

      {/* blocked customers */}
      <div className={`${cardClass} !space-y-3`}>
        <button onClick={() => setShowBlocked(!showBlocked)} className="w-full flex items-center justify-between text-xs font-bold uppercase tracking-wider">
          <span>Blocked customers ({blockedCount})</span>
          <span className="text-[#D4AF37]">{showBlocked ? 'Hide' : 'Show'}</span>
        </button>
        {showBlocked && (
          blockedCount === 0
            ? <p className="text-xs text-gray-500">Nobody is blocked. To block someone, open one of their orders below and use the Block buttons.</p>
            : (
              <div className="space-y-2">
                {Object.entries(blocked.phones).map(([key, b]) => (
                  <div key={'p' + key} className="flex flex-wrap items-center justify-between gap-2 text-xs border rounded p-2.5">
                    <span><strong>Phone</strong> {b.phone || key} <span className="text-gray-500">· blocked by {b.blockedByName || b.blockedBy} {b.at ? `· ${formatDateTime(b.at)}` : ''} {b.orderNumber ? `· ${b.orderNumber}` : ''}</span></span>
                    {canUnblock && <button onClick={() => doUnblock('phone', key)} className="px-3 py-1.5 rounded text-[11px] font-semibold border hover:border-[#D4AF37]">Unblock</button>}
                  </div>
                ))}
                {Object.entries(blocked.emails).map(([key, b]) => (
                  <div key={'e' + key} className="flex flex-wrap items-center justify-between gap-2 text-xs border rounded p-2.5">
                    <span><strong>Account</strong> {b.email || key} <span className="text-gray-500">· blocked by {b.blockedByName || b.blockedBy} {b.at ? `· ${formatDateTime(b.at)}` : ''} {b.orderNumber ? `· ${b.orderNumber}` : ''}</span></span>
                    {canUnblock && <button onClick={() => doUnblock('email', key)} className="px-3 py-1.5 rounded text-[11px] font-semibold border hover:border-[#D4AF37]">Unblock</button>}
                  </div>
                ))}
                {!canUnblock && <p className="text-[11px] text-gray-500">Only the Owner or a Manager can unblock.</p>}
              </div>
            )
        )}
      </div>

      </>)}
      {visible.length === 0 && (
        <p className="text-sm text-gray-500 text-center py-10">
          {orders.length === 0 ? 'No orders yet. New orders from customers will appear here automatically.' : 'No orders match this filter.'}
        </p>
      )}

      {visible.map((o) => {
        const busy = busyId === o.id;
        const isOpen = !!openIds[o.id];
        const history = Array.isArray(o.history) ? [...o.history].sort((a, b) => (toDate(a.at) || 0) - (toDate(b.at) || 0)) : [];
        return (
          <div key={o.id} className={`${cardClass} !space-y-0 !p-0 overflow-hidden`}>
            {/* short row: click to open / close the details */}
            <button type="button" onClick={() => toggleOpen(o.id)} aria-expanded={isOpen}
              className={`w-full text-left flex items-center gap-3 p-3 sm:p-4 transition ${isDarkMode ? 'hover:bg-[#1d1d1d]' : 'hover:bg-gray-50'}`}>
              <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-0.5">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#D4AF37]">{o.orderNumber}{o.shop && showSupplier && <span className="ml-2 align-middle text-[10px] font-bold px-2 py-0.5 rounded bg-[#D4AF37]/20 text-[#D4AF37] uppercase tracking-wider">Shop order</span>}</p>
                  <p className="text-[11px] text-gray-500">{formatDateTime(o.createdAt)}</p>
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold truncate">{o.customer?.name}</p>
                  <p className="text-[11px] text-gray-500 truncate">{o.customer?.phone}</p>
                </div>
                <p className="text-[11px] text-gray-500 truncate sm:self-center">
                  {(o.items || []).reduce((n, i) => n + (parseInt(i.quantity, 10) || 0), 0)} item(s): {(o.items || []).map((i) => i.name).join(', ')}
                </p>
              </div>
              <div className="text-right shrink-0">
                <span className={`inline-block px-2.5 py-1 rounded text-[10px] font-bold uppercase tracking-wider ${STATUS_STYLE[o.status] || ''}`}>{o.status}</span>
                {o.returned && <span className="block mt-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-red-600 text-white">Returned</span>}
                {!priceCheck(o).ok && <span className="block mt-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-red-600 text-white">Price mismatch</span>}
                {(() => { const v = courierOpen(o) && courierVerdict(courier[phoneKey(o.customer?.phone)]); return v ? <span className={`block mt-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${COURIER_TONE[v.tone]}`}>{v.short}</span> : null; })()}
                {dupOf[o.id] && <span className="block mt-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-amber-500 text-black">Possible duplicate</span>}
                {o.deliveredRequest && <span className="block mt-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-[#D4AF37] text-black">{canDeliver ? `Delivery requested by ${o.deliveredRequest.byName || o.deliveredRequest.by}` : 'Delivery requested'}</span>}
                {!canDeliver && myRejected(o) && <span className="block mt-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-red-600 text-white">Delivery rejected</span>}
                {o.cancelRequest && o.cancelRequest.status === 'pending' && o.status !== 'Cancelled' && <span className="block mt-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-red-600 text-white">Cancel request</span>}
                <p className="text-sm font-bold mt-1">{formatPrice(o.total)}</p>
                {(() => {
                  const sp = supplyInfo(o);
                  if (!showSupplier || !sp.hasSupplier || o.status === 'Cancelled') return null;
                  const todo = o.status !== 'Pending' && sp.groups.some((g) => !placedAt(o, g));
                  return (
                    <p className="text-[10px] mt-0.5 font-semibold">
                      {sp.missing.length === 0 && <span className={sp.profit >= 0 ? 'text-green-600' : 'text-red-500'}>Profit {formatPrice(sp.profit)}</span>}
                      {todo && <span className="ml-1.5 text-amber-600">· order from {sp.groups.filter((g) => !placedAt(o, g)).map((g) => g.name).join(', ')}</span>}
                    </p>
                  );
                })()}
              </div>
              <span className="text-[#D4AF37] text-lg leading-none shrink-0" aria-hidden="true">{isOpen ? '▲' : '▼'}</span>
            </button>

            {isOpen && (
            <div className="p-4 sm:p-5 space-y-4 border-t">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* customer */}
              <div className={innerClass}>
                <p className="font-bold text-[11px] uppercase tracking-wider text-gray-500 mb-1">Customer</p>
                <p className="text-sm font-semibold">{o.customer?.name}</p>
                <p>Phone: <a href={`tel:${o.customer?.phone}`} className="text-[#D4AF37] font-semibold">{o.customer?.phone}</a></p>
                <p className="whitespace-pre-line"><span className="text-gray-500">Address:</span>{'\n'}{o.customer?.address}</p>
                <p>Area: {o.deliveryArea} {DELIVERY_AREA_BN[o.deliveryArea] ? `(${DELIVERY_AREA_BN[o.deliveryArea]})` : ''}</p>
                {o.customer?.notes && <p>Comment: <em>{o.customer.notes}</em></p>}
                {o.email && <p>Account: <strong>{o.email}</strong></p>}
                {(() => { const r = courier[phoneKey(o.customer?.phone)]; const v = courierVerdict(r); return v ? <p className="pt-1">Courier history: <strong className={v.tone === 'red' ? 'text-red-500' : v.tone === 'amber' ? 'text-amber-600' : v.tone === 'green' ? 'text-green-600' : ''}>{v.label}</strong>{r.total ? ` (${r.success} of ${r.total} received)` : ''}{(r.reports || []).length ? <span className="text-red-500 font-semibold"> · {r.reports.length} fraud report(s), see CRM</span> : ''}</p> : null; })()}
                {dupOf[o.id] && <p className="pt-1 text-amber-600 font-semibold">Possible duplicate of {dupOf[o.id].join(', ')} (same phone, same product, within 24 hours)</p>}
                <div className="flex flex-wrap gap-2 pt-2">
                  {blocked.phones[phoneKey(o.customer?.phone)]
                    ? <span className="px-3 py-1.5 rounded text-[11px] font-bold bg-red-600/15 text-red-500">Phone blocked</span>
                    : <button disabled={busy} onClick={() => doBlockPhone(o)} className="px-3 py-1.5 rounded text-[11px] font-semibold border border-red-500/50 text-red-500 hover:bg-red-500/10 disabled:opacity-50">Block this phone</button>}
                  {o.email && (blocked.emails[emailKey(o.email)]
                    ? <span className="px-3 py-1.5 rounded text-[11px] font-bold bg-red-600/15 text-red-500">Account blocked</span>
                    : <button disabled={busy} onClick={() => doBlockEmail(o)} className="px-3 py-1.5 rounded text-[11px] font-semibold border border-red-500/50 text-red-500 hover:bg-red-500/10 disabled:opacity-50">Block this account</button>)}
                </div>
              </div>

              {/* money */}
              <div className={innerClass}>
                <p className="font-bold text-[11px] uppercase tracking-wider text-gray-500 mb-1">Payment</p>
                <p>Method: <strong>{o.paymentMethod}</strong></p>
                <p>Status: <strong className={PAYMENT_STYLE[o.paymentStatus] || ''}>{o.paymentStatus}</strong></p>
                {(o.paymentTranId || o.paymentBankTranId || o.advanceTranId || o.advanceBankTranId) && (
                  <div className="my-1 rounded border border-green-500/50 bg-green-500/10 p-2 text-xs space-y-0.5">
                    {(o.paymentTranId || o.paymentBankTranId) && (
                      <>
                        <p className="font-bold">Online payment details</p>
                        {o.paymentTranId && <p>TrxID: <strong className="select-all">{o.paymentTranId}</strong></p>}
                        {o.paymentBankTranId && <p>Paid from: <strong className="select-all">{o.paymentBankTranId}</strong></p>}
                        {o.paymentChannel && <p>Channel: {o.paymentChannel}</p>}
                        {Number(o.paymentAmount) > 0 && <p>Amount: {formatPrice(o.paymentAmount)}</p>}
                      </>
                    )}
                    {(o.advanceTranId || o.advanceBankTranId) && (
                      <>
                        <p className="font-bold">Delivery charge payment</p>
                        {o.advanceTranId && <p>TrxID: <strong className="select-all">{o.advanceTranId}</strong></p>}
                        {o.advanceBankTranId && <p>Paid from: <strong className="select-all">{o.advanceBankTranId}</strong></p>}
                        {o.advanceChannel && <p>Channel: {o.advanceChannel}</p>}
                      </>
                    )}
                  </div>
                )}
                {o.manualPay && (
                  <div className={`my-1 rounded border p-2 text-xs ${needsVerify(o) ? 'border-orange-400/60 bg-orange-500/10' : 'border-green-500/50 bg-green-500/10'}`}>
                    <p className="font-bold">bKash Send Money: {formatPrice(o.paymentMethod === 'Cash on Delivery' ? o.shipping : o.total)}{o.paymentMethod === 'Cash on Delivery' ? ' (delivery charge)' : ' (full order)'}{needsVerify(o) ? ' · not checked yet' : ' · checked ✓'}</p>
                    <p>From number: <strong className="select-all">{o.manualPay.sender}</strong></p>
                    <p>TrxID: <strong className="select-all">{o.manualPay.trxId}</strong></p>
                    {needsVerify(o) && <p className="text-gray-500">{isOwner ? 'Check this exact TrxID and amount in your bKash app, then press the received button below.' : 'The Owner checks the TrxID in their bKash app.'}{orders.some((x) => x.id !== o.id && x.manualPay && x.manualPay.trxId === o.manualPay.trxId) ? ' ⚠️ The same TrxID is on another order!' : ''}</p>}
                  </div>
                )}
                {o.paymentMethod !== 'Online Payment' && o.paymentMethod !== 'Manual bKash / Nagad' && Number(o.shipping) > 0 && <p>Delivery charge advance: <strong className={Number(o.advancePaid) > 0 ? 'text-green-600' : 'text-red-600'}>{Number(o.advancePaid) > 0 ? `Paid ${formatPrice(o.advancePaid)}` : 'Not paid'}</strong></p>}
                <p>Subtotal: {formatPrice(o.subtotal)}</p>
                {o.discount > 0 && <p className="text-green-600">Discount{o.discountLabel ? ` (${o.discountLabel})` : ''}: - {formatPrice(o.discount)}</p>}
                {o.lookOff && o.lookOff.amount > 0 && <p className="text-green-600">Full look 10% off: - {formatPrice(o.lookOff.amount)}</p>}
                {o.coupon && o.coupon.amount > 0 && <p className="text-green-600">Promo {o.coupon.code} ({o.coupon.percent}%{o.shop ? ', from the shop markup' : ''}): - {formatPrice(o.coupon.amount)}</p>}
                <p>Delivery: {o.shipping === 0 ? 'FREE' : formatPrice(o.shipping)}</p>
                <p className="text-sm font-bold">Total: {formatPrice(o.total)}</p>
              </div>
            </div>

            {/* items */}
            <div>
              <p className="font-bold text-[11px] uppercase tracking-wider text-gray-500 mb-2">Products ordered</p>
              <div className="divide-y text-xs">
                {(o.items || []).map((it, i) => (
                  <div key={i} className="py-2 flex items-center gap-3">
                    {it.image && <Img src={it.image} w={48} alt="" className="w-10 h-10 object-cover rounded" />}
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold">{it.name}{it.landing && <span className="ml-2 align-middle text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-purple-100 text-purple-800">Landing: {it.landing}</span>}</p>
                      <p className="text-gray-500">
                        {it.category ? `${it.category} · ` : ''}{it.size && it.size !== 'Standard' ? `Size ${it.size} · ` : ''}{it.color ? `${it.color} · ` : ''}{formatPrice(it.price)} each
                      </p>
                    </div>
                    <span className="font-bold">&times; {it.quantity}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* supplier / dropshipping (private) */}
            {(() => {
              const sp = supplyInfo(o);
              if (!showSupplier) return null;
              if (!sp.hasSupplier && sp.missing.length === 0) return null;
              if (!sp.hasSupplier) return null;
              if (o.status === 'Pending') return null; // the supplier box opens after the order is confirmed
              const finished = o.status === 'Cancelled';
              return (
                <div className={`rounded border border-[#D4AF37]/50 bg-[#D4AF37]/5 p-3 text-xs space-y-3`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold text-[11px] uppercase tracking-wider text-[#D4AF37]">Supplier order · private (customers cannot see this)</p>
                    <p className="font-semibold">
                      Customer pays {formatPrice(sp.total)} − cost {formatPrice(sp.cost)} − supplier delivery {formatPrice(sp.delivery)} = <span className={sp.profit >= 0 ? 'text-green-600' : 'text-red-500'}>{sp.profit >= 0 ? 'profit' : 'LOSS'} {formatPrice(Math.abs(sp.profit))}</span>
                    </p>
                  </div>
                  {sp.markup > 0 && <p className="p-2 rounded bg-[#D4AF37]/10 text-[#D4AF37] font-semibold">This order came from a shop link. {formatPrice(sp.markup)} of the price is the Manager's shop markup (paid to that Manager), so your own profit before any Admin commission is {formatPrice(sp.profit - sp.markup)}.</p>}
                  {sp.missing.length > 0 && <p className="text-amber-600">Supplier price is not set for: {sp.missing.join(', ')}. The profit above does not include these items.</p>}
                  <p className="text-[11px] text-gray-500">Profit includes the delivery charge you collect ({o.shipping === 0 ? 'FREE' : formatPrice(o.shipping)}) and the supplier's delivery fee ({formatPrice(sp.delivery)}: base fee + {formatPrice(SUPPLIER_EXTRA_PER_ITEM)} for each extra item).</p>
                  {!sp.online && Number(o.advancePaid) > 0 && <p className="p-2 rounded bg-green-500/10 text-green-700 font-semibold">Delivery charge {formatPrice(o.advancePaid)} already paid online{o.advanceChannel ? ` (${o.advanceChannel})` : ''}. Collect only {formatPrice(Math.max(0, o.total - o.advancePaid))} on delivery.</p>}
                  {!sp.online && !(Number(o.advancePaid) > 0) && Number(o.shipping) > 0 && !finished && <p className="p-2 rounded bg-red-500/10 text-red-600 font-semibold">Delivery charge {formatPrice(o.shipping)} is NOT paid online yet. Do not confirm this order until the customer pays it (or tick the box below if they paid you another way).</p>}
                  {!sp.online && !finished && !(Number(o.advancePaid) > 0) && (
                    <label className="flex items-center gap-2 font-semibold cursor-pointer">
                      <input type="checkbox" checked={!!advance[o.id]} onChange={(e) => setAdvance((a) => ({ ...a, [o.id]: e.target.checked }))} className="accent-[#D4AF37]" />
                      Customer already paid the delivery charge to me in advance (bKash / Nagad)
                    </label>
                  )}
                  {sp.online && o.paymentStatus !== 'Paid' && !finished && <p className="p-2 rounded bg-red-500/10 text-red-600 font-semibold">Online payment is not marked Paid yet. Do not pay the supplier until the customer's money has reached you.</p>}
                  {o.status === 'Pending' && !finished && (
                    <p className="p-2 rounded bg-yellow-500/10 text-yellow-700 dark:text-yellow-400 font-semibold">Step 1: press "Confirm &amp; start processing" below. After that, order from the supplier shop.</p>
                  )}
                  {sp.groups.map((g) => {
                    const placed = placedAt(o, g);
                    const canOrder = !finished && o.status !== 'Pending';
                    return (
                      <div key={g.key} className={`rounded border p-3 space-y-2 ${isDarkMode ? 'bg-[#121212] border-gray-800' : 'bg-white border-gray-200'}`}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-bold">{g.name} <span className="font-normal text-gray-500">· cost {formatPrice(g.cost)}</span></p>
                          {placed
                            ? <span className="px-2 py-1 rounded text-[10px] font-bold bg-green-600/15 text-green-600 uppercase tracking-wider">Ordered at {g.name} ✓</span>
                            : <span className="px-2 py-1 rounded text-[10px] font-bold bg-amber-500/15 text-amber-600 uppercase tracking-wider">{canOrder ? 'Not ordered yet' : 'Waiting for confirmation'}</span>}
                        </div>
                        <ul className="text-[11px] text-gray-500 space-y-0.5">
                          {g.items.map((it, i) => (
                            <li key={i}>
                              {it.name}{it.size && it.size !== 'Standard' ? ` · Size ${it.size}` : ''}{it.color ? ` · ${it.color}` : ''} × {it.quantity} · {formatPrice(it.unitCost)} each
                              {it.link && <> · <a href={it.link} target="_blank" rel="noopener noreferrer" className="text-[#D4AF37] underline">open product</a></>}
                              {it.colorAlts && it.colorAlts.length > 0 && (
                                <span className="block pl-3 text-[10px] text-gray-400">
                                  Other {it.color} links: {it.colorAlts.map((a, k) => (
                                    <span key={k}>{k > 0 ? ' · ' : ''}{a.cost ? formatPrice(a.cost) : ''}{a.link && <> (<a href={a.link} target="_blank" rel="noopener noreferrer" className="text-[#D4AF37] underline">open</a>)</>}</span>
                                  ))}
                                </span>
                              )}
                              {it.alts && it.alts.length > 0 && (
                                <span className="block pl-3 text-[10px] text-gray-400">
                                  Other suppliers: {it.alts.map((a, k) => (
                                    <span key={k}>{k > 0 ? ' · ' : ''}{a.name} {formatPrice(a.cost)}{a.link && <> (<a href={a.link} target="_blank" rel="noopener noreferrer" className="text-[#D4AF37] underline">open</a>)</>}</span>
                                  ))}
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                        {!finished && g.plan && g.key !== 'dropshipping_com_bd' && (
                          <div className="rounded p-2 bg-blue-600/10 text-[11px] leading-relaxed">
                            <p className="font-bold text-blue-600 mb-0.5">On {g.name}'s confirm page:</p>
                            {g.plan.mode === 'full' ? (
                              <ul className="list-disc pl-4 space-y-0.5">
                                <li>Payment type: <strong>Full Payment</strong></li>
                                <li>Selling price: <strong>{formatPrice(g.plan.sellingPrice)}</strong></li>
                                <li>You pay now: <strong>{formatPrice(g.plan.payNow)}</strong> ({formatPrice(g.cost)} + {formatPrice(g.delivery)} delivery)</li>
                                <li>Customer due on delivery should show <strong>{formatPrice(0)}</strong></li>
                              </ul>
                            ) : g.plan.mode === 'advance' ? (
                              <ul className="list-disc pl-4 space-y-0.5">
                                <li>Payment type: <strong>Partial Payment</strong>, advance delivery: <strong>Yes</strong></li>
                                <li>Selling price: <strong>{formatPrice(g.plan.sellingPrice)}</strong></li>
                                <li>You pay now: <strong>{formatPrice(g.plan.payNow)}</strong> (delivery, not refunded)</li>
                                <li>Courier collects from customer: <strong>{formatPrice(g.plan.collect)}</strong> (no delivery charge)</li>
                              </ul>
                            ) : (
                              <ul className="list-disc pl-4 space-y-0.5">
                                <li>Payment type: <strong>Partial Payment</strong>, advance delivery: <strong>No</strong></li>
                                <li>Selling price: <strong>{formatPrice(g.plan.sellingPrice)}</strong></li>
                                <li>You pay now: <strong>{formatPrice(g.plan.payNow)}</strong> (delivery)</li>
                                <li>Courier collects from customer: <strong>{formatPrice(g.plan.collect)}</strong> (including delivery)</li>
                                <li className="text-gray-500">SelfShop's profit line already includes the {formatPrice(g.delivery)} delivery you pay now, so it comes back to you.</li>
                              </ul>
                            )}
                          </div>
                        )}
                        {placed && <p className="text-[11px] text-gray-500">Marked by {placed.byName || placed.by} · {formatDateTime(placed.at)}{placed.orderNo ? ` · ${g.name} order no: ${placed.orderNo}` : ''}</p>}
                        <div className="flex flex-wrap gap-2">
                          <button type="button" disabled={!canOrder} onClick={() => copyText(supplierText(o, g), `${o.id}|${g.key}`)}
                            className={`${btn} ${copiedId === `${o.id}|${g.key}` ? 'bg-green-600 text-white' : 'bg-blue-600 text-white hover:bg-blue-700'}`}>
                            {copiedId === `${o.id}|${g.key}` ? 'Copied ✓' : `Copy for ${g.name}`}
                          </button>
                          {new Set(g.items.map((it) => it.link).filter(Boolean)).size === 1 && canOrder && (
                            <a href={g.items.find((it) => it.link).link} target="_blank" rel="noopener noreferrer" className={`${btn} border border-gray-400 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-[#222]`}>Open {g.name}</a>
                          )}
                          {!placed && canOrder && <button type="button" disabled={busy} onClick={() => doMarkPlaced(o, g)} className={`${btn} bg-[#D4AF37] text-black hover:opacity-90`}>I ordered at {g.name}</button>}
                          {placed && !finished && <button type="button" disabled={busy} onClick={() => doUnmarkPlaced(o, g)} className="text-[11px] underline text-gray-500">Undo mark</button>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}

            {sendBox(o)}

            {/* history */}
            <div className="text-[11px] text-gray-500 space-y-0.5">
              <p>• Order placed · {formatDateTime(o.createdAt)}</p>
              {o.stockDeducted && <p className="text-green-600">• Stock deducted for this order</p>}
              {history.map((h, i) => (
                <p key={i}>• {h.status === 'Processing' ? 'Confirmed, processing started' : h.status} · by {h.byName || h.by} · {formatDateTime(h.at)}</p>
              ))}
            </div>

            {/* actions */}
            {/* cancel request on a PAID order */}
            {o.status !== 'Cancelled' && isPaidOrder(o) && !isOwner && !(o.cancelRequest && o.cancelRequest.status === 'pending') && reqOpen[o.id] && (
              <div className="rounded border border-red-500/50 bg-red-500/5 p-3 space-y-2 text-xs">
                <p className="font-bold text-red-600">This order is already paid online, so only the Owner can cancel it.</p>
                <p className="text-gray-500">Write why you want to cancel it. The Owner gets a notification and decides.</p>
                <textarea value={reqText[o.id] || ''} onChange={(e) => setReqText((m) => ({ ...m, [o.id]: e.target.value }))} rows={3} maxLength={500} placeholder="e.g. Customer called and does not want it, wrong size ordered, supplier is out of stock..." className={`w-full border rounded px-3 py-2 text-sm outline-none focus:border-[#D4AF37] ${isDarkMode ? 'bg-[#0f0f0f] border-gray-700' : 'bg-white border-gray-300'}`} />
                <div className="flex gap-2">
                  <button disabled={busy} onClick={() => sendCancelRequest(o)} className={`${btn} bg-red-600 text-white hover:bg-red-700`}>Send request to Owner</button>
                  <button type="button" onClick={() => setReqOpen((m) => ({ ...m, [o.id]: false }))} className={`${btn} border`}>Close</button>
                </div>
              </div>
            )}
            {o.cancelRequest && o.cancelRequest.status === 'pending' && o.status !== 'Cancelled' && (
              <div className="rounded border border-red-500/60 bg-red-500/10 p-3 space-y-2 text-xs">
                <p className="font-bold text-red-600 uppercase tracking-wider text-[11px]">Cancel request waiting for the Owner</p>
                <p><strong>{o.cancelRequest.byName || o.cancelRequest.by}</strong> wants to cancel this order{o.cancelRequest.at ? ` (${formatDateTime(o.cancelRequest.at)})` : ''}:</p>
                <p className="p-2 rounded bg-black/5 italic whitespace-pre-line">{o.cancelRequest.reason}</p>
                {isOwner ? (
                  <div className="flex flex-wrap gap-2">
                    <button disabled={busy} onClick={() => setStatus(o, 'Cancelled', cancelConfirmText(o))} className={`${btn} bg-red-600 text-white hover:bg-red-700`}>Approve &amp; cancel order</button>
                    <button disabled={busy} onClick={() => declineRequest(o)} className={`${btn} bg-gray-700 text-white hover:bg-gray-800`}>Decline request</button>
                  </div>
                ) : (
                  <p className="text-gray-500">Waiting for the Owner to decide. You will see the answer here.</p>
                )}
              </div>
            )}
            {o.cancelRequest && o.cancelRequest.status === 'declined' && o.status !== 'Cancelled' && (
              <p className="rounded border border-gray-500/40 p-2 text-xs text-gray-500">Cancel request declined by {o.cancelRequest.decidedByName || 'the Owner'}{o.cancelRequest.ownerNote ? `: "${o.cancelRequest.ownerNote}"` : '.'}</p>
            )}
            <div className="flex flex-wrap gap-2 border-t pt-3">
              <button type="button" onClick={() => copyOrder(o)} className={`${btn} ${copiedId === o.id ? 'bg-green-600 text-white' : 'bg-blue-600 text-white hover:bg-blue-700'}`}>
                {copiedId === o.id ? 'Copied ✓' : 'Copy order details'}
              </button>
              {payLink(o) && (
                <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(payLink(o)); setCopiedId(`pay-${o.id}`); setTimeout(() => setCopiedId(''), 2000); } catch (e) { /* ignore */ } }} title="The customer opens this link and pays this order: bKash, card or bKash Send Money"
                  className={`${btn} ${copiedId === `pay-${o.id}` ? 'bg-green-600 text-white' : 'border border-[#E2136E] text-[#E2136E] hover:bg-[#E2136E]/10'}`}>
                  {copiedId === `pay-${o.id}` ? 'Link copied ✓' : `Copy payment link (${formatPrice(payDue(o).amount)})`}
                </button>
              )}
              {customerWaLink(o) && (
                <a href={customerWaLink(o)} target="_blank" rel="noopener noreferrer" title="Opens WhatsApp with the order message for this customer (parcels and amounts included). Edit it there if needed, then Send."
                  className={`${btn} bg-[#25D366] text-white hover:opacity-90 inline-flex items-center`}>WhatsApp customer</a>
              )}
              {!priceCheck(o).ok && (
                <div className="w-full p-2 rounded bg-red-600/10 text-red-500 text-[11px]">
                  <p className="font-bold">The prices in this order do not match the store. The customer may have changed them. Check before confirming:</p>
                  {priceCheck(o).problems.map((t, i) => <p key={i}>• {t}</p>)}
                </div>
              )}
              {o.status === 'Pending' && needsVerify(o) && (
                <span className="self-center text-[11px] font-semibold text-orange-600">Waiting for the Owner to check the bKash TrxID, then it can be confirmed.</span>
              )}
              {o.status === 'Pending' && !isUnpaid(o) && !needsVerify(o) && (
                <button disabled={busy} onClick={() => confirmAndSend(o, priceCheck(o).ok ? '' : `The prices in order ${o.orderNumber} do not match the store:\n\n${priceCheck(o).problems.join('\n')}\n\nConfirm it anyway?`)} className={`${btn} bg-green-600 text-white hover:opacity-90`}>{sendReady[o.id] ? 'Confirm & send to dropshipping.com.bd' : <>Confirm &amp; start processing</>}</button>
              )}
              {o.status === 'Processing' && (
                <button disabled={busy} onClick={() => setStatus(o, 'Shipped')} className={`${btn} bg-purple-600 text-white hover:opacity-90`}>Mark as shipped</button>
              )}
              {o.status === 'Shipped' && canDeliver && !o.deliveredRequest && (
                <button disabled={busy} onClick={() => setStatus(o, 'Delivered')} className={`${btn} bg-green-600 text-white hover:opacity-90`}>Mark as delivered</button>
              )}
              {canDeliver && o.deliveredRequest && o.status !== 'Delivered' && o.status !== 'Cancelled' && (
                <>
                  <span className="self-center text-[11px] font-semibold text-[#D4AF37]">Delivery requested by {o.deliveredRequest.byName || o.deliveredRequest.by}</span>
                  <button disabled={busy} onClick={() => doConfirmDelivered(o)} className={`${btn} bg-green-600 text-white hover:opacity-90`}>Confirm delivered</button>
                  <button disabled={busy} onClick={() => doRejectDelivered(o)} className={`${btn} border border-red-500 text-red-500 hover:bg-red-500/10`}>Reject</button>
                </>
              )}
              {canRequestDelivered(o) && (
                <button disabled={busy} onClick={() => askDelivered(o)} className={`${btn} bg-green-600 text-white hover:opacity-90`}>Request delivered</button>
              )}
              {!canDeliver && o.deliveredRequest && <span className="self-center text-[11px] text-gray-500">Waiting for the Owner / a Manager to confirm delivery.</span>}
              {!canDeliver && myRejected(o) && !o.deliveredRequest && <span className="self-center text-[11px] text-red-500">Delivery request rejected by {o.deliveredReject.byName || o.deliveredReject.by}{o.deliveredReject.note ? `: ${o.deliveredReject.note}` : ''}</span>}
              {o.status === 'Delivered' && showSupplier && !o.returned && (
                <button disabled={busy} onClick={async () => {
                  const loss = await askInput(`Order ${o.orderNumber} came back (returned / refused)?\n\nWrite how much money the store LOST on it in taka (delivery both ways, supplier fee, anything not refunded). Write 0 if nothing was lost.`, { placeholder: 'e.g. 250' });
                  if (loss === null || loss === undefined || String(loss).trim() === '' || Number.isNaN(Number(loss)) || Number(loss) < 0) return;
                  const note = await askInput('Short note (optional):', { placeholder: 'e.g. customer refused at the door' });
                  run(o.id, () => markOrderReturned(o.id, loss, note || '', staff));
                }} className={`${btn} border border-red-500 text-red-500 hover:bg-red-500/10`}>Mark as returned</button>
              )}
              {o.returned && <span className="text-[11px] text-red-500 self-center font-semibold">Returned{o.returned.loss > 0 ? ` · loss ${formatPrice(o.returned.loss)}` : ''}{o.returned.note ? ` · ${o.returned.note}` : ''}. No commission or markup is paid on it.</span>}
              {/* also on Cash on Delivery: a WhatsApp customer who paid before delivery (Owner only). Hidden when the customer
                  already paid the delivery charge online (bKash): the rest is cash on delivery, finished by marking it Delivered. */}
              {o.paymentMethod === 'Cash on Delivery' && Number(o.shipping) > 0 && !(Number(o.advancePaid) > 0) && o.paymentStatus !== 'Paid' && !['Cancelled', 'Delivered'].includes(o.status) && isOwner && (
                <button disabled={busy} onClick={async () => {
                  const rest = formatPrice((Number(o.total) || 0) - (Number(o.shipping) || 0));
                  if (o.manualPay) {
                    if (await askConfirm(`Did ${formatPrice(o.shipping)} really come into your bKash?\n\nTrxID: ${o.manualPay.trxId}\nFrom: ${o.manualPay.sender}\n\nCheck it in your bKash app first. The rest (${rest}) is collected on delivery.`)) run(o.id, () => markDeliveryReceived(o, staff));
                    return;
                  }
                  const t = await askInput(`Delivery charge ${formatPrice(o.shipping)} came into your bKash (Send Money)?\n\nType the TrxID from your bKash app (the customer's WhatsApp message). The rest (${rest}) is collected on delivery.`, { placeholder: 'TrxID, e.g. 9H7K2LM3QA' });
                  if (t === null || t === undefined) return;
                  if (!/^[A-Za-z0-9]{6,20}$/.test(String(t).trim())) { await askConfirm('That does not look like a TrxID (6-20 letters / numbers). Nothing was changed.'); return; }
                  run(o.id, () => markDeliveryReceived(o, staff, String(t).trim()));
                }} className={`${btn} bg-[#E2136E] text-white hover:opacity-90`}>Delivery charge received</button>
              )}
              {(o.paymentStatus === 'Awaiting payment' || o.paymentStatus === 'Awaiting verification' || (o.paymentStatus === 'Cash on Delivery' && o.status !== 'Delivered' && !(Number(o.advancePaid) > 0))) && o.status !== 'Cancelled' && isOwner && (
                <button disabled={busy} onClick={() => run(o.id, () => markOrderPaid(o.id, staff))} className={`${btn} bg-[#D4AF37] text-black hover:opacity-90`}>Mark payment received</button>
              )}
              {o.status !== 'Cancelled' && o.status !== 'Delivered' && (isOwner || !isPaidOrder(o)) && (
                <button disabled={busy} onClick={() => setStatus(o, 'Cancelled', cancelConfirmText(o))} className={`${btn} bg-red-600 text-white hover:bg-red-700`}>Cancel order</button>
              )}
              {o.status !== 'Cancelled' && o.status !== 'Delivered' && !isOwner && isPaidOrder(o) && !(o.cancelRequest && o.cancelRequest.status === 'pending') && (
                <button disabled={busy} onClick={() => setReqOpen((m) => ({ ...m, [o.id]: !m[o.id] }))} className={`${btn} border border-red-500 text-red-500 hover:bg-red-500/10`}>Request cancellation</button>
              )}
              {o.status === 'Cancelled' && !isOwner && isPaidOrder(o) && (
                <span className="text-[11px] text-gray-500 self-center">Paid order: only the Owner can reopen it.</span>
              )}
              {isUnpaid(o) && isOwner && (
                <button disabled={busy} onClick={async () => { if (await askConfirm(`Delete the unpaid order ${o.orderNumber} for good?\n\nThe customer did not pay, so there is nothing to keep. This cannot be undone.`)) run(o.id, () => deleteOrders([o.id])); }} className={`${btn} bg-gray-800 text-white hover:bg-black`}>Delete order</button>
              )}
              {/* a cancelled order (also a paid test one): Owner only, rules allow it too; Admin / Manager never see it */}
              {o.status === 'Cancelled' && isOwner && (
                <button disabled={busy} onClick={async () => {
                  const paid = Number(o.advancePaid) > 0 || o.paymentStatus === 'Paid';
                  if (await askConfirm(`Delete the cancelled order ${o.orderNumber} for good?\n\n${paid ? `Money came in online for this order (${formatPrice(Number(o.advancePaid) || Number(o.total) || 0)}). After deleting, there is no record of it here.\n\n` : ''}The customer will also stop seeing it in their account. This cannot be undone.`)) run(o.id, () => deleteOrders([o.id]));
                }} className={`${btn} bg-gray-800 text-white hover:bg-black`}>Delete order</button>
              )}
              {isUnpaid(o) && (
                <span className="text-[11px] text-red-500 self-center font-semibold">Not paid online yet: it cannot be confirmed until the customer pays. You can cancel or delete it.</span>
              )}
              {o.status === 'Cancelled' && (isOwner || !isPaidOrder(o)) && (
                <button disabled={busy} onClick={() => setStatus(o, 'Pending', `Reopen order ${o.orderNumber} as Pending?`)} className={`${btn} bg-gray-700 text-white hover:bg-gray-800`}>Reopen as pending</button>
              )}
            </div>
            </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
