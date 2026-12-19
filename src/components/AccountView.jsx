import React, { useState, useEffect } from 'react';
import Img from './Img';
import { askConfirm } from './AlertCenter';
import { Heart, User, Package, Wallet, Settings, LogOut, Store, Truck, Mail, MessageCircle } from 'lucide-react';
import SellerDashboard from './SellerDashboard';
import { formatDateTime, toDate } from '../utils/dates';
import { CANCEL_WINDOW_MINUTES } from '../orders';
import { imageFileToDataURL } from '../utils/imageUpload';
import { watchMySubscription, setMySubscription } from '../subscribers';
import { pushSupported, pushPermission, enablePush, disablePush, myPushOn } from '../push';
import { ReviewForm } from './Reviews';
import FindOrder from './FindOrder';
import { loadDeviceOrders } from '../guestOrders';
import OrderTimeline from './OrderTimeline';
import { sizeFree } from '../data/catalog';
import { WHATSAPP_NUMBER, toBanglaDigits } from '../data/shopConfig';
import { watchMyReviews, reviewId } from '../reviews';

const STATUS_STYLE = {
  Pending: 'bg-yellow-500/15 text-yellow-600',
  Processing: 'bg-blue-500/15 text-blue-500',
  Shipped: 'bg-purple-500/15 text-purple-500',
  Delivered: 'bg-green-500/15 text-green-600',
  Cancelled: 'bg-red-500/15 text-red-500',
};

const TABS = [
  { key: 'orders', label: 'My Orders', icon: Package },
  { key: 'saved', label: 'Saved Items', icon: Heart },
  { key: 'settings', label: 'Account Settings', icon: Settings },
  { key: 'sell', label: 'Sell on Dorzi', icon: Store },
  { key: 'wallet', label: 'My Wallet', icon: Wallet },
];

export default function AccountView({
  customerUser, displayName, photoURL, activeTab, setActiveTab, onSignIn, onSignOut, onSaveProfile, onCancelOrder,
  myOrders, savedProducts, toggleSaved, formatPrice, isDarkMode, setCurrentView, setSelectedProduct, products = [], isStaff = false, sellPlan = '', sellFocus = null }) {
  const [name, setName] = useState(displayName || '');
  const [photo, setPhoto] = useState(photoURL || '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [now, setNow] = useState(Date.now());
  const [sub, setSub] = useState({ exists: false, on: false });
  // my reviews (Delivered orders show Write / Edit review per product)
  const [myReviews, setMyReviews] = useState({});
  const hasDelivered = myOrders.some((o) => o.status === 'Delivered');
  useEffect(() => (customerUser && hasDelivered ? watchMyReviews(customerUser.uid, setMyReviews) : undefined), [customerUser, hasDelivered]);
  const [subBusy, setSubBusy] = useState(false);
  useEffect(() => {
    if (!customerUser || !customerUser.email) return undefined;
    return watchMySubscription(customerUser.email, setSub);
  }, [customerUser]);
  const [push, setPush] = useState({ supported: false, on: false, blocked: false });
  const [pushBusy, setPushBusy] = useState(false);
  const loadPush = async () => {
    const supported = await pushSupported();
    setPush({ supported, on: supported ? await myPushOn() : false, blocked: supported && pushPermission() === 'denied' });
  };
  useEffect(() => { if (customerUser) loadPush(); }, [customerUser]);
  const togglePush = async () => {
    setPushBusy(true);
    try {
      if (push.on) await disablePush();
      else await enablePush(customerUser);
    } catch (e) { console.error(e); setMsg('Error: could not change the notification setting.'); }
    await loadPush();
    setPushBusy(false);
  };
  const toggleOffers = async () => {
    setSubBusy(true);
    try { await setMySubscription(customerUser, !sub.on); } catch (e) { console.error(e); setMsg('Error: could not change the offer-email setting.'); }
    setSubBusy(false);
  };
  const [cancelling, setCancelling] = useState('');
  const [cancelMsg, setCancelMsg] = useState('');
  const [foundMsg, setFoundMsg] = useState('');
  const [deviceOrders, setDeviceOrders] = useState(null); // signed out: orders placed on this device
  const [openOrder, setOpenOrder] = useState(''); // the order whose details are open
  const [notHere, setNotHere] = useState(false);
  // signed in to open an order, but it is not in this account (it joined another one): say so after a few seconds
  const missing = !!customerUser && !!openOrder && !myOrders.some((o) => o.id === openOrder);
  useEffect(() => {
    setNotHere(false);
    if (!missing) return undefined;
    const t = setTimeout(() => setNotHere(true), 8000);
    return () => clearTimeout(t);
  }, [missing]);
  const [deviceError, setDeviceError] = useState(false);
  const loadDevice = () => loadDeviceOrders().then((l) => { setDeviceOrders(l); setDeviceError(false); }).catch(() => setDeviceError(true));
  useEffect(() => { if (!customerUser && activeTab === 'orders') loadDevice(); }, [customerUser, activeTab]);
  const lastPhone = (myOrders[0] && myOrders[0].customer && myOrders[0].customer.phone) || ''; // newest order's number

  // keeps the "minutes left to cancel" fresh
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // minutes left to cancel (0 when the time is over, the order moved on, or it was just placed and has no time yet)
  const msLeft = (o) => {
    if (o.status !== 'Pending') return 0;
    if (o.paymentStatus === 'Paid' || Number(o.advancePaid) > 0) return 0; // paid orders can only be cancelled by our team
    const d = toDate(o.createdAt);
    if (!d) return CANCEL_WINDOW_MINUTES * 60000;
    return Math.max(0, d.getTime() + CANCEL_WINDOW_MINUTES * 60000 - now);
  };
  const clock = (ms) => {
    const s = Math.ceil(ms / 1000);
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  };
  const cancelOrder = async (o) => {
    if (!(await askConfirm(`Cancel order ${o.orderNumber}?`))) return;
    setCancelMsg(''); setCancelling(o.id);
    try { await onCancelOrder(o.id); }
    catch (e) { setCancelMsg('Sorry, this order can no longer be cancelled here (the 30 minutes are over or the team already confirmed it). Please contact us on WhatsApp or contactdorzifashion@gmail.com.'); }
    setCancelling('');
  };

  // Profile arrives a moment after sign-in
  useEffect(() => { setName(displayName || ''); setPhoto(photoURL || ''); }, [displayName, photoURL]);

  const card = `rounded-lg border p-5 ${isDarkMode ? 'bg-[#161616] border-gray-800' : 'bg-white border-gray-200 shadow-sm'}`;
  const input = `w-full border rounded px-3 py-2.5 text-sm outline-none focus:border-[#D4AF37] ${isDarkMode ? 'bg-[#0f0f0f] border-gray-700' : 'bg-white border-gray-300'}`;

  // Tracking next to a product: signed in = open / close that order's details; signed out = Google sign-in first, and
  // the same order opens by itself after it (openOrder stays, this page is not left)
  // taka the delivery man takes (null = do not show: finished, or the money due now is not in yet)
  const cashDue = (o) => {
    if (!['Pending', 'Processing', 'Shipped'].includes(o.status)) return null;
    if (o.paymentStatus === 'Paid') return 0;
    if (o.paymentMethod !== 'Cash on Delivery' || !(Number(o.advancePaid) > 0 || o.shipping === 0)) return null;
    return Math.max(0, Math.round(Number(o.total) - (Number(o.advancePaid) || 0)));
  };
  // ready message to Dorzi: a cancel request before the order is confirmed, else a question
  const helpText = (o) => (o.status === 'Pending' ? `Hello Dorzi, I want to cancel my order ${o.orderNumber}.` : `Hello Dorzi, I need help with my order ${o.orderNumber}.`);
  const helpWa = (o) => `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(helpText(o))}`;
  const helpMail = (o) => `mailto:contactdorzifashion@gmail.com?subject=${encodeURIComponent(`${o.status === 'Pending' ? 'Cancel request' : 'Help with order'} ${o.orderNumber}`)}&body=${encodeURIComponent(helpText(o))}`;

  const isOpen = (o) => !!customerUser && openOrder === o.id;
  const tracking = (o) => {
    if (!customerUser) { setOpenOrder(o.id); onSignIn(); return; }
    setOpenOrder(openOrder === o.id ? '' : o.id);
  };

  // one order (My Orders, also signed out: this device's orders): its products one below the other, details on Tracking
  const orderCard = (o) => (
    <div key={o.id} className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-bold text-sm">{o.orderNumber}</p>
          <p className="text-xs text-gray-500">{formatDateTime(o.createdAt)}</p>
        </div>
        <span className={`inline-block px-3 py-1 rounded text-[11px] font-bold uppercase tracking-wider ${STATUS_STYLE[o.status] || ''}`}>{o.status}</span>
      </div>
      <ul className={`mt-3 divide-y ${isDarkMode ? 'divide-gray-800' : 'divide-gray-100'}`}>
        {(o.items || []).map((it, i) => (
          <li key={i} className="flex items-center gap-3 py-3">
            {it.image
              ? <Img src={it.image} w={56} loading="lazy" alt={it.name} className="w-14 h-16 rounded object-cover object-top shrink-0" />
              : <span className={`w-14 h-16 rounded shrink-0 flex items-center justify-center text-gray-400 ${isDarkMode ? 'bg-[#0f0f0f]' : 'bg-gray-100'}`}><Package size={18} /></span>}
            <div className="min-w-0 flex-1 text-xs">
              <p className="font-semibold">{it.name}</p>
              <p className="text-gray-500 mt-0.5">{[`Qty ${it.quantity}`, it.size && it.size !== 'Standard' && !sizeFree(it) ? it.size : '', it.color].filter(Boolean).join(' · ')}</p>
            </div>
            <button type="button" onClick={() => tracking(o)} aria-expanded={isOpen(o)} className={`shrink-0 flex items-center gap-1.5 px-3 py-2 rounded border border-[#D4AF37] text-xs font-bold transition ${isOpen(o) ? 'bg-[#D4AF37] text-black' : 'text-[#D4AF37] hover:bg-[#D4AF37]/10'}`}>
              <Truck size={14} /> Tracking
            </button>
          </li>
        ))}
      </ul>
      {isOpen(o) && (<>
      <div className="mt-3 pt-5 border-t"><OrderTimeline status={o.status} isDarkMode={isDarkMode} /></div>
      {/* the courier's own tracking of a parcel (server writes orders.tracking; no supplier name in it) */}
      {o.tracking && o.status !== 'Cancelled' && (
        <div className={`mt-4 rounded p-3 text-xs space-y-1 ${isDarkMode ? 'bg-[#0f0f0f]' : 'bg-gray-50'}`}>
          <p className="font-bold text-sm flex items-center gap-1.5"><Truck size={15} /> {o.tracking.courier ? `Courier: ${o.tracking.courier}` : 'Your parcel'} · {o.tracking.status}</p>
          {(o.items || []).length > 1 && (o.tracking.items || []).length > 0 && <p className="text-gray-500">{o.tracking.items.join(', ')}</p>}
          {o.tracking.trackingId && <p>Tracking number: <span className="font-semibold select-all">{o.tracking.trackingId}</span></p>}
          {/^https:\/\//.test(o.tracking.link || '') && <a href={o.tracking.link} target="_blank" rel="noopener noreferrer" className="inline-block mt-1 px-4 py-2 rounded bg-[#D4AF37] text-black font-bold">Track parcel</a>}
        </div>
      )}
      {o.status === 'Delivered' && !o.returned && (
        <ul className="mt-4 text-xs space-y-2">
          {(o.items || []).slice(0, 30).map((it, i) => (
            <li key={i}><span className="font-semibold">{it.name}</span>
              <div className="mt-0.5"><ReviewForm order={o} item={it} index={i} user={{ ...customerUser, displayName: displayName || customerUser.displayName }} existing={myReviews[reviewId(o.orderNumber, String(it.id))]} isDarkMode={isDarkMode} /></div>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 pt-3 border-t text-xs flex flex-wrap justify-between gap-2">
        <span className="text-gray-500">{o.paymentMethod} &middot; {o.deliveryArea}{o.discount > 0 ? ` · Discount ${formatPrice(o.discount)}` : ''}</span>
        <span className="font-bold text-sm text-[#D4AF37]">{formatPrice(o.total)}</span>
      </div>
      {o.paymentStatus === 'Paid' && <p className="mt-1 text-xs font-semibold text-green-600">Paid in full</p>}
      {o.paymentMethod === 'Cash on Delivery' && Number(o.advancePaid) > 0 && (
        <p className="mt-1 text-xs font-semibold text-green-600">Delivery charge paid: {formatPrice(o.advancePaid)}{o.status !== 'Delivered' && o.status !== 'Cancelled' ? ` · Pay on delivery: ${formatPrice(Math.max(0, o.total - o.advancePaid))}` : ''}</p>
      )}
      {cashDue(o) !== null && (
        <p className="mt-2 text-sm font-bold">{cashDue(o) > 0 ? `পণ্য হাতে পেয়ে ডেলিভারি ম্যানকে দিতে হবে ৳${toBanglaDigits(cashDue(o))}` : 'ডেলিভারি ম্যানকে কোনো টাকা দিতে হবে না'}</p>
      )}
      {o.customer && (
        <div className={`mt-3 rounded p-3 text-xs space-y-0.5 ${isDarkMode ? 'bg-[#0f0f0f]' : 'bg-gray-50'}`}>
          <p className="font-semibold">{o.customer.name}</p>
          <p>Phone: <span className="font-semibold">{o.customer.phone}</span></p>
          <p className="text-gray-500">{o.customer.address}</p>
        </div>
      )}
      {['Pending', 'Processing', 'Shipped'].includes(o.status) && msLeft(o) === 0 && (
        <div className="mt-4">
          <p className="text-xs text-gray-500">{o.status === 'Pending'
            ? 'You can ask us to cancel this order until Dorzi confirms it. Once it is confirmed, it cannot be cancelled. To send a cancel request, message us:'
            : 'Dorzi has confirmed this order, so it cannot be cancelled now. For any help, message us:'}</p>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <a href={helpWa(o)} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 py-3 rounded bg-[#25D366] text-white text-xs font-bold hover:opacity-90 transition"><MessageCircle size={16} /> WhatsApp</a>
            <a href={helpMail(o)} className="flex items-center justify-center gap-2 py-3 rounded border border-[#D4AF37] text-[#D4AF37] text-xs font-bold hover:bg-[#D4AF37]/10 transition"><Mail size={16} /> Email</a>
          </div>
        </div>
      )}
      {msLeft(o) > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <button disabled={cancelling === o.id} onClick={() => cancelOrder(o)} className="px-5 py-2.5 rounded text-sm font-bold border-2 border-red-500 text-red-500 hover:bg-red-500 hover:text-white transition disabled:opacity-50">
            {cancelling === o.id ? 'Cancelling...' : 'Cancel order'}
          </button>
          <div className="text-sm">
            <span className="font-semibold">Time left to cancel: </span>
            <span className="font-mono font-bold text-base text-red-500 tabular-nums">{clock(msLeft(o))}</span>
            <p className="text-xs text-gray-500">You can cancel until this timer ends or the team confirms your order.</p>
          </div>
        </div>
      )}
      </>)}
    </div>
  );

  // Signed out: the orders placed on this device without signing in stay here
  if (!customerUser && activeTab === 'orders') {
    return (
      <div className="flex-1 max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 w-full space-y-4">
        <h1 className="text-xl sm:text-2xl font-serif font-bold mb-2">My Orders</h1>
        {deviceOrders === null && !deviceError && <p className="text-sm text-gray-500">Loading your orders…</p>}
        {deviceError && <p className="text-sm text-red-500">Could not load your orders right now. Please try again in a few minutes. (একটু পরে আবার চেষ্টা করুন)</p>}
        {(deviceOrders || []).map(orderCard)}
        {deviceOrders && deviceOrders.length === 0 && <div className={card}><p className="text-sm text-gray-500">No orders on this device yet.</p></div>}
        <div className={card}>
          <p className="font-bold text-sm mb-1">Find an order</p>
          <p className="text-xs text-gray-500 mb-4">Enter the order code and the phone number you used. (অর্ডার কোড ও ফোন নম্বর দিন)</p>
          <FindOrder isDarkMode={isDarkMode} onFound={loadDevice} />
        </div>
        <div className={`${card} text-center`}>
          <p className="text-xs text-gray-500 mb-3">Sign in with Google to see tracking and all details, on any device. (ট্র্যাকিং ও সব তথ্য দেখতে Google দিয়ে সাইন ইন করুন)</p>
          <button onClick={onSignIn} className="w-full sm:w-auto bg-[#D4AF37] text-black font-bold px-6 py-3 rounded text-xs uppercase tracking-widest">Continue with Google</button>
        </div>
      </div>
    );
  }

  // Saved items work without an account (they stay on this device). Orders, wallet and settings need a Google sign-in.
  if (!customerUser && activeTab === 'saved') {
    return (
      <div className="flex-1 max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 w-full">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <h1 className="text-xl sm:text-2xl font-serif font-bold">Saved Items {savedProducts.length > 0 && <span className="text-sm opacity-60">({savedProducts.length})</span>}</h1>
          <button onClick={onSignIn} className="border border-[#D4AF37] text-[#D4AF37] font-bold px-4 py-2 rounded text-[11px] uppercase tracking-widest hover:bg-[#D4AF37]/10">Sign in to keep them on every device</button>
        </div>
        {savedProducts.length === 0 ? (
          <div className={card}><p className="text-sm text-gray-500">You have not saved anything yet. Tap the heart on a product to save it here.</p></div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
            {savedProducts.map((p) => (
              <div key={p.id} className={`rounded-lg overflow-hidden border ${isDarkMode ? 'bg-[#181818] border-gray-800' : 'bg-white border-gray-200 shadow-sm'}`}>
                <div className="h-44 bg-gray-900 cursor-pointer" onClick={() => { setSelectedProduct(p); setCurrentView('product-detail'); }}>
                  <Img src={p.image} w={250} loading="lazy" alt={p.name} className="w-full h-full object-cover" />
                </div>
                <div className="p-3">
                  <p className="text-sm font-semibold line-clamp-1">{p.name}</p>
                  <p className="text-sm font-bold mt-1">{formatPrice(p.price)}</p>
                  <div className="grid grid-cols-2 gap-2 mt-3">
                    <button onClick={() => { setSelectedProduct(p); setCurrentView('product-detail'); }} className="bg-[#D4AF37] text-black text-[11px] font-bold py-2 rounded">View</button>
                    <button onClick={() => toggleSaved(p.id)} className="border text-[11px] font-semibold py-2 rounded hover:border-red-500 hover:text-red-500">Remove</button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (!customerUser) {
    return (
      <div className="flex-1 max-w-md mx-auto px-4 py-16 w-full text-center">
        <User size={40} className="mx-auto text-[#D4AF37] mb-4" />
        <h1 className="text-2xl font-serif font-bold mb-2">Sign in to Dorzi</h1>
        <p className="text-sm text-gray-500 mb-6">See your orders, save the products you love and manage your account.</p>
        <button onClick={onSignIn} className="w-full bg-[#D4AF37] text-black font-bold py-3 rounded text-xs uppercase tracking-widest hover:opacity-90 transition">
          Continue with Google
        </button>
      </div>
    );
  }

  const pickPhoto = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      setPhoto(await imageFileToDataURL(file, { maxSize: 256, quality: 0.8 }));
      setMsg('');
    } catch (err) {
      setMsg('Error: ' + err.message);
    }
  };

  const save = async () => {
    setBusy(true);
    setMsg('');
    try {
      await onSaveProfile({ name: name.trim().slice(0, 80), photoURL: photo });
      setMsg('Saved.');
    } catch (err) {
      setMsg('Error: could not save. ' + (err.message || ''));
    }
    setBusy(false);
  };

  const initial = (displayName || customerUser.email || '?').charAt(0).toUpperCase();

  return (
    <div className={`flex-1 ${activeTab === 'sell' ? 'max-w-7xl' : 'max-w-5xl'} mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 w-full`}>
      <div className="flex items-center justify-between gap-4 mb-8">
        <div className="flex items-center gap-4 min-w-0">
          {photoURL
            ? <img src={photoURL} alt="" className="w-14 h-14 rounded-full object-cover border border-[#D4AF37]" />
            : <div className="w-14 h-14 rounded-full bg-[#D4AF37] text-black font-bold text-xl flex items-center justify-center">{initial}</div>}
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-serif font-bold truncate">{displayName || 'My Account'}</h1>
            <p className="text-xs text-gray-500 truncate">{customerUser.email}</p>
          </div>
        </div>
        <button onClick={onSignOut} className="flex items-center gap-2 text-xs font-semibold border rounded px-3 py-2 hover:border-[#D4AF37] hover:text-[#D4AF37] transition">
          <LogOut size={14} /> Sign out
        </button>
      </div>

      <div className="flex flex-wrap gap-2 mb-6">
        {TABS.map(({ key, label, icon: Icon }) => (
          <button key={key} onClick={() => { setActiveTab(key); setMsg(''); }}
            className={`flex items-center gap-2 px-4 py-2.5 rounded text-xs font-bold uppercase tracking-wider transition ${activeTab === key ? 'bg-[#D4AF37] text-black' : (isDarkMode ? 'bg-[#181818] text-gray-300' : 'bg-gray-200 text-gray-700')}`}>
            <Icon size={14} /> {label}
            {key === 'saved' && savedProducts.length > 0 && <span className="ml-1 opacity-70">({savedProducts.length})</span>}
          </button>
        ))}
      </div>

      {activeTab === 'orders' && (
        <div className="space-y-4">
          {myOrders.length === 0 && (
            <div className={card}>
              <p className="text-sm text-gray-500">No orders yet.</p>
              <div className="mt-4 flex flex-wrap gap-3">
                <button onClick={() => setCurrentView('shop')} className="border border-[#D4AF37] text-[#D4AF37] font-bold px-6 py-2.5 rounded text-xs uppercase tracking-widest">Start shopping</button>
              </div>
            </div>
          )}
          {missing && (
            <p className={`text-xs p-3 rounded border ${notHere ? 'border-amber-500/40 text-amber-600 bg-amber-500/10' : 'border-gray-400/40 text-gray-500'}`}>
              {notHere ? `${openOrder} is not in this Google account. Sign in with the account you used first. (অর্ডারটি অন্য Google account-এ আছে)` : `Opening ${openOrder}…`}
            </p>
          )}
          {cancelMsg && <p className="text-xs p-3 rounded border border-red-500/40 text-red-500 bg-red-500/10">{cancelMsg}</p>}
          {myOrders.map(orderCard)}
        </div>
      )}

      {activeTab === 'orders' && (
        <div className={`${card} mt-4`}>
          <p className="font-bold text-sm">Ordered without signing in?</p>
          <p className="text-xs text-gray-500 mt-1 mb-4">Enter the order code and the phone number you used; the order will be added here. (লগইন ছাড়া অর্ডার করে থাকলে অর্ডার কোড ও ফোন নম্বর দিন, অর্ডারটি এখানে যোগ হবে)</p>
          <FindOrder isDarkMode={isDarkMode} onFound={({ linked, order }) => { if (linked) setOpenOrder(order.id); setFoundMsg(linked ? `${order.orderNumber} is in My Orders now. (অর্ডারটি যোগ হয়েছে)` : `${order.orderNumber}: ${order.status}. This order belongs to another account, so it cannot be added here. (অর্ডারটি অন্য account-এর)`); }} />
          {foundMsg && <p className="mt-3 text-xs p-3 rounded border border-green-600/40 text-green-600 bg-green-600/10">{foundMsg}</p>}
        </div>
      )}

      {activeTab === 'saved' && (
        savedProducts.length === 0 ? (
          <div className={card}><p className="text-sm text-gray-500">You have not saved anything yet. Tap the heart on a product to save it here.</p></div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
            {savedProducts.map((p) => (
              <div key={p.id} className={`rounded-lg overflow-hidden border ${isDarkMode ? 'bg-[#181818] border-gray-800' : 'bg-white border-gray-200 shadow-sm'}`}>
                <div className="h-44 bg-gray-900 cursor-pointer" onClick={() => { setSelectedProduct(p); setCurrentView('product-detail'); }}>
                  <Img src={p.image} w={250} loading="lazy" alt={p.name} className="w-full h-full object-cover" />
                </div>
                <div className="p-3">
                  <p className="text-sm font-semibold line-clamp-1">{p.name}</p>
                  <p className="text-sm font-bold mt-1">{formatPrice(p.price)}</p>
                  <div className="grid grid-cols-2 gap-2 mt-3">
                    <button onClick={() => { setSelectedProduct(p); setCurrentView('product-detail'); }} className="bg-[#D4AF37] text-black text-[11px] font-bold py-2 rounded">View</button>
                    <button onClick={() => toggleSaved(p.id)} className="border text-[11px] font-semibold py-2 rounded hover:border-red-500 hover:text-red-500">Remove</button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {activeTab === 'sell' && <SellerDashboard customerUser={customerUser} isStaff={isStaff} products={products} formatPrice={formatPrice} isDarkMode={isDarkMode} onSignIn={onSignIn} initialPlan={sellPlan} focus={sellFocus} />}

      {activeTab === 'settings' && (
        <div className={`${card} max-w-xl space-y-5`}>
          <div className="flex items-center gap-4">
            {photo
              ? <img src={photo} alt="" className="w-20 h-20 rounded-full object-cover border border-[#D4AF37]" />
              : <div className="w-20 h-20 rounded-full bg-[#D4AF37] text-black font-bold text-3xl flex items-center justify-center">{initial}</div>}
            <div className="space-y-2">
              <label className="inline-block cursor-pointer text-xs font-bold border border-[#D4AF37] text-[#D4AF37] rounded px-4 py-2 hover:bg-[#D4AF37]/10">
                Upload profile photo
                <input type="file" accept="image/*" onChange={pickPhoto} className="hidden" />
              </label>
              {photo && <button type="button" onClick={() => setPhoto('')} className="block text-xs text-red-500 underline">Remove photo</button>}
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1.5">Name</label>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Your name" className={input} />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1.5">Email</label>
            <input value={customerUser.email || ''} readOnly className={`${input} opacity-60`} />
          </div>
          {lastPhone && !isStaff && (
            <div>
              <label className="block text-xs font-semibold mb-1.5">Phone (from your last order)</label>
              <input value={lastPhone} readOnly className={`${input} opacity-60`} />
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold mb-1.5">Password</label>
            <p className="text-xs text-gray-500">You sign in with Google, so there is no Dorzi password. To change your password, update your Google account password at myaccount.google.com.</p>
          </div>
          <div className="flex items-start justify-between gap-4 border-t border-gray-500/20 pt-4">
            <div>
              <p className="text-xs font-semibold">Offer emails</p>
              <p className="text-xs text-gray-500 mt-1">Get discounts and new-arrival news at {customerUser.email}. Only when Dorzi has a real offer.</p>
            </div>
            <button type="button" onClick={toggleOffers} disabled={subBusy} aria-pressed={sub.on}
              className={`shrink-0 w-14 h-7 rounded-full relative transition-colors disabled:opacity-50 ${sub.on ? 'bg-[#D4AF37]' : 'bg-gray-500/40'}`}>
              <span className={`absolute top-0.5 w-6 h-6 rounded-full bg-white transition-all ${sub.on ? 'left-7' : 'left-0.5'}`} />
              <span className="sr-only">{sub.on ? 'On' : 'Off'}</span>
            </button>
          </div>
          {push.supported && (
            <div className="flex items-start justify-between gap-4 border-t border-gray-500/20 pt-4">
              <div>
                <p className="text-xs font-semibold">Notifications on this device</p>
                <p className="text-xs text-gray-500 mt-1">{push.blocked ? 'Notifications are blocked in your browser settings. Allow them for dorzi.store there, then come back.' : 'A pop-up alert when Dorzi has a new offer.'}</p>
              </div>
              <button type="button" onClick={togglePush} disabled={pushBusy || push.blocked} aria-pressed={push.on}
                className={`shrink-0 w-14 h-7 rounded-full relative transition-colors disabled:opacity-50 ${push.on ? 'bg-[#D4AF37]' : 'bg-gray-500/40'}`}>
                <span className={`absolute top-0.5 w-6 h-6 rounded-full bg-white transition-all ${push.on ? 'left-7' : 'left-0.5'}`} />
                <span className="sr-only">{push.on ? 'On' : 'Off'}</span>
              </button>
            </div>
          )}
          <div className="flex items-center gap-4">
            <button onClick={save} disabled={busy} className="bg-[#D4AF37] text-black font-bold px-8 py-3 rounded text-xs uppercase tracking-widest hover:opacity-90 disabled:opacity-50">{busy ? 'Saving...' : 'Save changes'}</button>
            {msg && <span className={`text-xs ${msg.startsWith('Error') ? 'text-red-500' : 'text-green-500'}`}>{msg}</span>}
          </div>
        </div>
      )}

      {activeTab === 'wallet' && (
        <div className={`${card} text-center py-12`}>
          <Wallet size={36} className="mx-auto text-[#D4AF37] mb-3" />
          <h2 className="text-lg font-serif font-bold">My Wallet</h2>
          <p className="text-sm text-gray-500 mt-1">Coming soon.</p>
        </div>
      )}
    </div>
  );
}
