import React, { useState, useEffect } from 'react';
import Img from './Img';
import SearchSelect from './SearchSelect';
import { DISTRICT_BN, DISTRICT_OLD } from '../data/bdDistrictBn';
import { cardAllowed, cardFeeFor, CARD_FEE_PCT, CARD_MIN_TOTAL } from '../data/cardFee';
import { Trash2 } from 'lucide-react';
import { readSendMoneyDraft, saveSendMoneyDraft, clearSendMoneyDraft } from '../data/sendMoneyDraft';
import { deliveryAreaFor, DELIVERY_AREAS, DELIVERY_AREA_BN, PAYMENT_METHODS, PAYMENT_METHOD_BN, ONLINE_PAY_ON, manualBkash, PAY_PROVIDER, CARD_PAY_ON, MFS_LABEL, MFS_BN, toBanglaDigits, deliveryNote, freeDeliveryApplies, freeDeliveryMissing, normalizeSettings, splitByParcel } from '../data/shopConfig';
import { sizeFree } from '../data/catalog';

// promo code box: type a code, Apply (or Remove the applied one)
function PromoBox({ couponCode, couponMsg, onApply, isDarkMode }) {
  const [text, setText] = React.useState(couponCode || '');
  React.useEffect(() => { setText(couponCode || ''); }, [couponCode]);
  return (
    <div className="space-y-1">
      <div className="flex gap-2">
        <input value={text} onChange={(e) => setText(e.target.value.toUpperCase())} placeholder="Promo code · প্রোমো কোড" maxLength={15} aria-label="Promo code"
          className={`flex-1 min-w-0 border px-3 py-2 rounded text-sm uppercase tracking-wider ${isDarkMode ? 'bg-[#121212] border-gray-700 text-white' : 'bg-white border-gray-300 text-black'}`} />
        {couponCode
          ? <button type="button" onClick={() => { setText(''); onApply(''); }} className="px-3 py-2 rounded border border-gray-400 text-xs font-bold uppercase">Remove</button>
          : <button type="button" onClick={() => onApply(text)} className="px-4 py-2 rounded bg-[#D4AF37] text-black text-xs font-bold uppercase">Apply</button>}
      </div>
      {couponMsg && <p className={`text-xs ${couponMsg.type === 'ok' ? 'text-green-600' : 'text-red-500'}`}>{couponMsg.text}</p>}
    </div>
  );
}

export default function CheckoutView({
  lookOff = 0, lookLabel = 'Full look 10% off', parcels = [1], parcelNames = [],
  storeSettings, cart, checkoutForm, setCheckoutForm, checkoutError, deliveryCharge, grandTotal, formatPrice,
  handleCheckoutSubmit, isDarkMode, placingOrder, removeFromCart, updateCartQty, setCurrentView, subtotal, discount = 0, discountLabel = '', customerUser = null, authReady = true, onSignIn, reward = null, couponsOn = false, couponCode = '', couponAmount = 0, couponPercent = 0, couponMsg = null, onApplyCoupon = () => {},
}) {
  const set = (field, value) => setCheckoutForm({ ...checkoutForm, [field]: value });

  // Bangladesh districts -> thanas / upazilas -> areas (unions). Loaded when the checkout opens, not with the first page.
  const [places, setPlaces] = useState([]);
  useEffect(() => {
    let alive = true;
    import('../data/bdLocations.json').then((m) => { if (alive) setPlaces(m.default || m); });
    return () => { alive = false; };
  }, []);
  const cityOptions = React.useMemo(() => places.map((d) => ({
    value: d.n, label: d.n, sub: DISTRICT_BN[d.n] || '', keys: [DISTRICT_BN[d.n] || '', ...(DISTRICT_OLD[d.n] || [])],
  })), [places]);
  const districtObj = places.find((d) => d.n === checkoutForm.district);
  const upazilaObj = districtObj && districtObj.u.find((u) => u.n === checkoutForm.upazila);
  // picking a place also works out Inside / Outside Dhaka (so the delivery charge cannot be picked by hand)
  const setPlace = (patch) => {
    const next = { ...checkoutForm, ...patch };
    const d = places.find((x) => x.n === next.district);
    const z = d && d.u.find((x) => x.n === next.upazila);
    next.deliveryArea = deliveryAreaFor(next.district, next.upazila, !!(z && z.m));
    setCheckoutForm(next);
  };
  const methods = PAYMENT_METHODS.filter((m) => m !== 'Online Payment' || ONLINE_PAY_ON);
  const online = ONLINE_PAY_ON && checkoutForm.paymentMethod === 'Online Payment';
  const areaChosen = !!checkoutForm.deliveryArea;
  // what the customer pays online when pressing Place Order: Online Payment = everything, Cash on Delivery = the delivery charge
  const payNow = !ONLINE_PAY_ON ? 0 : online ? grandTotal : (areaChosen ? deliveryCharge : 0);
  // UddoktaPay / ShadhinPay: the pay button is always shown (bKash), even before a delivery area is chosen
  const showPayBtn = payNow > 0 || (PAY_PROVIDER !== 'sslcommerz' && ONLINE_PAY_ON);
  const payAmt = payNow > 0 ? ` ${formatPrice(payNow)}` : '';
  // ShadhinPay card: only when the whole order is paid online and it is big enough; the customer pays the card fee on top
  const spCard = PAY_PROVIDER === 'shadhinpay';
  // shown from the start of Online Payment; the amount appears once the delivery area (and so the delivery charge) is known
  const showCard = CARD_PAY_ON && (!spCard || (online && (!areaChosen || cardAllowed(payNow))));
  const cardFee = spCard && showCard && areaChosen ? cardFeeFor(payNow) : 0;
  const cardLabel = spCard ? (areaChosen ? `Pay with Card ${formatPrice(payNow + cardFee)}`: 'Pay with Card') : 'Pay with Card';
  const placeLabel = placingOrder ? 'Placing order...' : (payNow > 0 ? `Place Order & Pay ${formatPrice(payNow)}` : 'Place Order');
  // 3rd way to pay (Evan 13 Dec 2026): "Send Money" to the Owner's personal bKash, then the customer's number + TrxID.
  // Online Payment = the whole total, Cash on Delivery = only the delivery charge. The Owner checks the TrxID by hand.
  const manualNo = manualBkash(storeSettings);
  const showManual = !!manualNo && showPayBtn;
  // The box opens only on "Send Money to bKash". While it is open, the form is kept in this tab (sessionStorage), so a
  // customer who goes to the bKash app and comes back (even if the phone reloaded the page) finds it as they left it.
  const [manualOpen, setManualOpen] = useState(() => !!readSendMoneyDraft());
  const manualRef = React.useRef(null);
  const deskRef = React.useRef(null);
  // The box opens only after the delivery details above are filled; until then a red list says what is missing
  const [manualTried, setManualTried] = useState(false);
  const manualMissing = [
    String(checkoutForm.fullName || '').trim().length < 2 && 'Your Name (আপনার নাম)',
    !/^(\+?88)?01[3-9][0-9]{8}$/.test(String(checkoutForm.phone || '').replace(/[\s()-]/g, '')) && 'Phone (সঠিক ফোন নম্বর)',
    !checkoutForm.district && 'City (জেলা)',
    !checkoutForm.upazila && 'Zone (থানা / উপজেলা)',
    !String(checkoutForm.area || '').trim() && 'Area (এলাকা / ইউনিয়ন)',
    String(checkoutForm.address || '').trim().length < 5 && 'House / Road / Village (বাড়ি, রাস্তা, গ্রামের নাম)',
    !checkoutForm.agree && 'Terms & Conditions-এ টিক দিন',
  ].filter(Boolean);
  const showMissing = manualTried && !manualOpen && manualMissing.length > 0;
  const missingBox = (
    <div className="text-xs p-3 rounded border border-red-500/50 text-red-600 bg-red-500/10">
      <p className="font-bold mb-1">আগে এগুলো পূরণ করুন, তারপর সেন্ড মানি করুন: / Fill these first:</p>
      <ul className="list-disc pl-4 space-y-0.5">{manualMissing.map((m) => <li key={m}>{m}</li>)}</ul>
    </div>
  );
  const scrollTo = () => setTimeout(() => { try { const el = window.innerWidth >= 1024 ? deskRef.current : manualRef.current; el && el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { /* ignore */ } }, 50);
  const openManual = () => {
    setManualTried(true);
    if (manualMissing.length) { scrollTo(); return; }
    setManualOpen(true); scrollTo();
  };
  const closeManual = () => { setManualOpen(false); clearSendMoneyDraft(); };
  // back from bKash: put the saved fields back once (only the ones still empty)
  useEffect(() => {
    const d = readSendMoneyDraft();
    if (d && d.form) setCheckoutForm((f) => { const out = { ...f }; Object.entries(d.form).forEach(([k, v]) => { if (!out[k] && v) out[k] = v; }); return out; });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!manualOpen) return;
    const { agree, ...form } = checkoutForm; // eslint-disable-line no-unused-vars
    saveSendMoneyDraft(form);
  }, [manualOpen, checkoutForm]);
  const manualBtnLabel = `Send Money to bKash${payAmt}`;

  const panel = `rounded-lg border p-5 sm:p-7 ${isDarkMode ? 'bg-[#161616] border-gray-800' : 'bg-gray-50 border-gray-200'}`;
  const input = `w-full border p-3 text-sm rounded focus:outline-none focus:border-[#D4AF37] ${isDarkMode ? 'bg-[#121212] border-gray-700 text-white' : 'bg-white border-gray-300 text-black'}`;
  const label = 'block text-sm font-semibold mb-1.5';

  const manualPanel = (
    <div className={`rounded border-2 p-4 space-y-3 text-sm ${isDarkMode ? 'bg-[#121212] border-[#E2136E]/60' : 'bg-white border-[#E2136E]/50'}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="font-bold">বিকাশে সেন্ড মানি করে পেমেন্ট / Pay by bKash Send Money</p>
        <button type="button" onClick={closeManual} className="text-xs text-gray-500 underline shrink-0">Close</button>
      </div>
      {!areaChosen ? (
        <p className="text-xs font-semibold text-red-500">আগে উপরে জেলা ও থানা বাছাই করুন, তাহলে কত টাকা পাঠাতে হবে দেখাবে। / Select your city and zone first.</p>
      ) : (
        <>
          <p className="font-semibold">১) এই নম্বরে <span className="text-[#E2136E]">Send Money</span> করুন: {formatPrice(payNow)}{!online && <span className="font-normal text-xs"> (শুধু ডেলিভারি চার্জ, বাকি {formatPrice(grandTotal - payNow)} পণ্য হাতে পেয়ে দিবেন)</span>}</p>
          <div className="flex items-center gap-3">
            <span className="text-2xl font-bold tracking-wider select-all">{manualNo}</span>
            <button type="button" onClick={() => { try { navigator.clipboard.writeText(manualNo); } catch (e) { /* ignore */ } }} className="text-xs underline">Copy</button>
            <span className="text-[11px] px-2 py-0.5 rounded bg-[#E2136E]/10 text-[#E2136E] font-semibold">bKash Personal</span>
          </div>
          <p className="text-xs text-gray-500">পার্সোনাল নম্বর, তাই "Send Money" করুন (Payment বা Cash Out নয়)। ঠিক {formatPrice(payNow)} পাঠান।</p>
          <p className="font-semibold">২) টাকা পাঠানোর পর নিচে লিখুন:</p>
          <input className={input} inputMode="numeric" maxLength={14} placeholder="যে বিকাশ নম্বর থেকে পাঠিয়েছেন (01XXXXXXXXX)" value={checkoutForm.manualSender || ''} onChange={(e) => set('manualSender', e.target.value.replace(/[^0-9+]/g, ''))} />
          <input className={input} maxLength={10} placeholder="TrxID (যেমন 9H7K2LM3QA)" value={checkoutForm.manualTrx || ''} onChange={(e) => set('manualTrx', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
          <p className="text-xs text-gray-500">আমরা TrxID আর টাকার পরিমাণ মিলিয়ে অর্ডার কনফার্ম করব। ভুল TrxID দিলে অর্ডার দেরি হবে।</p>
          <button type="submit" name="payvia" value="manual" disabled={placingOrder} className="w-full bg-[#E2136E] text-white font-bold py-3.5 rounded text-sm tracking-wider hover:opacity-90 transition disabled:opacity-50">
            {placingOrder ? 'Placing order...' : 'টাকা পাঠিয়েছি · Place Order'}
          </button>
        </>
      )}
    </div>
  );

  if (cart.length === 0) {
    return (
      <div className="flex-1 max-w-3xl mx-auto px-4 py-20 text-center w-full">
        <h1 className="text-2xl font-serif font-bold mb-2">Your cart is empty</h1>
        <p className="text-sm text-gray-500 mb-6">Add something you like to your cart, then come back to checkout.</p>
        <button onClick={() => setCurrentView('shop')} className="bg-[#D4AF37] text-black text-xs font-bold px-6 py-3 tracking-widest uppercase rounded hover:opacity-90 transition">
          Start Shopping
        </button>
      </div>
    );
  }

  // No sign-in needed to order: guests can place an order with just their details. Signing in with Google is optional (it lets them see the order status).

  return (
    <div className="flex-1 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-36 lg:py-12 w-full">
      <button onClick={() => setCurrentView('shop')} className="text-xs text-gray-500 hover:text-[#D4AF37] mb-4">&larr; Continue shopping</button>
      <h1 className="text-3xl font-serif font-bold mb-4">Checkout</h1>
      <p className="text-sm font-semibold text-red-500 mb-6">
        বিঃদ্রঃ দ্রুত ডেলিভারী নিশ্চিত করার জন্য সঠিক ভাবে আপনার ঠিকানা লিখুন (জেলা উপজেলা উল্লেখ করুন)।
      </p>

      {!customerUser && (
        <div className={`mb-6 rounded-lg border p-4 text-xs sm:text-sm flex flex-wrap items-center justify-between gap-3 ${isDarkMode ? 'border-gray-800 bg-[#161616]' : 'border-gray-200 bg-gray-50'}`}>
          <p className="leading-relaxed">
            <strong>সাইন ইন ছাড়াই অর্ডার করতে পারবেন।</strong> আপনার অর্ডারের অবস্থা অনলাইনে দেখতে চাইলে Google দিয়ে সাইন ইন করুন (ঐচ্ছিক)।
          </p>
          <button type="button" onClick={onSignIn} disabled={!authReady} className="border border-[#D4AF37] text-[#D4AF37] font-bold px-4 py-2 rounded text-[11px] uppercase tracking-widest hover:bg-[#D4AF37]/10 disabled:opacity-60">
            {authReady ? 'Sign in with Google' : 'Please wait...'}
          </button>
        </div>
      )}

      <form id="dorzi-checkout-form" onSubmit={handleCheckoutSubmit} className="grid grid-cols-1 lg:grid-cols-5 gap-6 lg:gap-8 items-start">
        {/* BILLING & SHIPPING */}
        <div className={`${panel} lg:col-span-3 space-y-5`}>
          <h2 className="text-xl font-bold border-b pb-3">Billing &amp; Shipping Information</h2>

          <div>
            <label className={label}>Your Name (আপনার নাম) *</label>
            <input type="text" required maxLength={80} value={checkoutForm.fullName} onChange={(e) => set('fullName', e.target.value)} placeholder="Your Name" className={input} />
          </div>

          <div>
            <label className={label}>Phone (আপনার ফোন নম্বর) *</label>
            <input type="tel" required maxLength={20} value={checkoutForm.phone} onChange={(e) => set('phone', e.target.value.replace(/[^0-9+\-\s()]/g, ''))} placeholder="Phone Number" className={input} />
            <p className="mt-1 text-[10px] text-gray-500">We may call or WhatsApp this number about your order, also if you leave before ordering. (অর্ডার শেষ না করলেও আমরা এই নম্বরে যোগাযোগ করতে পারি।)</p>
          </div>

          <div className={`rounded border p-4 space-y-3 ${isDarkMode ? 'border-gray-700' : 'border-gray-300 bg-white'}`}>
            <p className="text-sm font-bold">Delivery City &amp; Zone (ডেলিভারি এলাকা)</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">City (জেলা) *</label>
                <SearchSelect
                  required isDarkMode={isDarkMode} className={input}
                  value={checkoutForm.district}
                  onChange={(v) => setPlace({ district: v, upazila: '', area: '' })}
                  options={cityOptions}
                  disabled={!places.length}
                  placeholder={places.length ? 'Select City' : 'Loading...'}
                  searchPlaceholder="জেলার নাম লিখুন (Dhaka / ঢাকা)"
                  emptyText="কোনো জেলা পাওয়া যায়নি"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Zone (থানা / উপজেলা) *</label>
                <select required disabled={!districtObj} value={checkoutForm.upazila} onChange={(e) => setPlace({ upazila: e.target.value, area: '' })} className={`${input} disabled:opacity-60`}>
                  <option value="">{districtObj ? 'Select Zone' : 'Select city first'}</option>
                  {districtObj && districtObj.u.map((u) => <option key={u.n} value={u.n}>{u.n}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Area (এলাকা / ইউনিয়ন) *</label>
                {upazilaObj && upazilaObj.a.length === 0 ? (
                  <input type="text" maxLength={60} value={checkoutForm.area} onChange={(e) => set('area', e.target.value)} placeholder="Type your area" className={input} />
                ) : (
                  <select disabled={!upazilaObj} value={checkoutForm.area} onChange={(e) => set('area', e.target.value)} className={`${input} disabled:opacity-60`}>
                    <option value="">{!upazilaObj ? 'Select zone first' : 'Select Area'}</option>
                    {upazilaObj && upazilaObj.a.map((a, i) => <option key={a[0] + i} value={a[0]}>{a[0]}{a[1] ? ` (PO: ${a[1]}${a[2] ? ', ' + a[2] : ''})` : ''}</option>)}
                  </select>
                )}
              </div>
            </div>
            <p className="text-[11px] text-gray-500">Selecting city &amp; zone helps ensure accurate courier delivery. Your exact village / road goes in the box below.</p>
          </div>

          <div>
            <label className={label}>House / Road / Village (বাড়ি, রাস্তা, গ্রামের নাম) *</label>
            <textarea required rows={3} maxLength={250} value={checkoutForm.address} onChange={(e) => set('address', e.target.value)} placeholder="House number, Road number, Village, nearby landmark" className={input} />
          </div>

          <div>
            <label className={label}>Comments (আপনার কোন মন্তব্য থাকলে এখানে লিখুন)</label>
            <textarea rows={3} maxLength={500} value={checkoutForm.notes} onChange={(e) => set('notes', e.target.value)} placeholder="আপনার কোন মন্তব্য থাকলে এখানে লিখুন" className={input} />
          </div>
        </div>

        {/* ORDER SUMMARY */}
        <div className={`${panel} lg:col-span-2 space-y-5`}>
          <h2 className="text-xl font-bold border-b pb-3">Order Summary</h2>
          <p className="text-sm text-gray-500">{cart.reduce((n, i) => n + i.quantity, 0)} item(s) in cart</p>

          <div className="space-y-3">
            {cart.map((item) => (
              <div key={item.cartItemId} className={`flex gap-3 p-3 rounded border ${isDarkMode ? 'bg-[#121212] border-gray-800' : 'bg-white border-gray-200'}`}>
                <div className="flex flex-col items-center gap-2 shrink-0">
                  <Img src={item.image} w={80} alt={item.name} className="w-16 h-16 object-cover rounded" />
                  <button type="button" onClick={() => removeFromCart(item.cartItemId)} aria-label="Remove from cart" className="w-16 inline-flex items-center justify-center gap-1 rounded bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold py-1 transition">
                    <Trash2 size={12} /> Remove
                  </button>
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold leading-snug">{item.name}</p>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {item.selectedColor && <>Color: {item.selectedColor}<br /></>}
                    {item.selectedSize && item.selectedSize !== 'Standard' && !sizeFree(item) && <>Size: {item.selectedSize}</>}
                  </p>
                  <div className="flex items-center gap-2 mt-2">
                    <div className={`inline-flex items-center border rounded ${isDarkMode ? 'border-gray-700' : 'border-gray-300'}`}>
                      <button type="button" disabled={item.quantity <= 1} onClick={() => updateCartQty(item.cartItemId, -1)} aria-label="Decrease quantity" className="w-8 h-8 text-lg leading-none font-bold hover:text-[#D4AF37] disabled:opacity-30 disabled:cursor-not-allowed">&minus;</button>
                      <span className="w-8 text-center text-sm font-bold">{item.quantity}</span>
                      <button type="button" onClick={() => updateCartQty(item.cartItemId, 1)} aria-label="Increase quantity" className="w-8 h-8 text-lg leading-none font-bold hover:text-[#D4AF37]">+</button>
                    </div>
                    <span className="text-xs text-gray-500">{formatPrice(item.price)} each</span>
                  </div>
                </div>
                <div className="text-right flex flex-col justify-end items-end">
                  <span className="text-sm font-bold">{formatPrice(item.price * item.quantity)}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="text-sm space-y-3 border-t pt-4">
            <div className="flex justify-between font-semibold">
              <span>Subtotal</span><span>{formatPrice(subtotal)}</span>
            </div>
            {lookOff > 0 && (
              <div className="flex justify-between font-semibold text-green-600">
                <span>{lookLabel} · ফুল লুক ছাড়</span><span>- {formatPrice(lookOff)}</span>
              </div>
            )}
            {discount > 0 && (
              <div className="flex justify-between font-semibold text-green-600">
                <span>Discount ({discountLabel})</span><span>- {formatPrice(discount)}</span>
              </div>
            )}
            {/* the shop's own promo code (only on a shop link whose plan has promo codes) */}
            {couponsOn && <PromoBox couponCode={couponCode} couponMsg={couponMsg} onApply={onApplyCoupon} isDarkMode={isDarkMode} />}
            {couponAmount > 0 && (
              <div className="flex justify-between font-semibold text-green-600">
                <span>Promo {couponCode} ({couponPercent}%)</span><span>- {formatPrice(couponAmount)}</span>
              </div>
            )}

            <div className="flex justify-between">
              <span>Delivery area</span>
              <span className="font-semibold">{areaChosen ? `${checkoutForm.deliveryArea} (${DELIVERY_AREA_BN[checkoutForm.deliveryArea]})` : 'Select your city & zone'}</span>
            </div>

            {(() => {
              const st = normalizeSettings(storeSettings);
              const base = (checkoutForm.deliveryArea === 'Inside Dhaka' ? st.deliveryInside : st.deliveryOutside) * parcels.length;
              const extra = areaChosen && deliveryCharge > base ? deliveryCharge - base : 0;
              return (
                <>
                  <div className="flex justify-between">
                    <span>Delivery charge{parcels.length > 1 && <span className="text-xs text-gray-500"> ({parcels.length} parcels)</span>}</span>
                    <span className="font-semibold">
                      {!areaChosen ? 'Select city & zone' : deliveryCharge === 0 ? 'FREE' : formatPrice(deliveryCharge - extra)}
                    </span>
                  </div>
                  {extra > 0 && (
                    <div className="flex justify-between text-red-500">
                      <span>Extra Delivery <span className="text-xs">(+{formatPrice(st.deliveryExtraPerItem)} per item)</span></span>
                      <span className="font-semibold">+ {formatPrice(extra)}</span>
                    </div>
                  )}
                </>
              );
            })()}

            <div className="flex justify-between text-lg font-bold border-t pt-3">
              <span>TOTAL</span><span className="text-[#D4AF37]">{formatPrice(grandTotal)}</span>
            </div>
          </div>

          {/* PAYMENT */}
          <div className="border-t pt-4 space-y-3">
            <h3 className="text-lg font-bold">Payment Methods</h3>
            <div className={`rounded border p-3 space-y-2 ${isDarkMode ? 'bg-[#121212] border-gray-800' : 'bg-white border-gray-200'}`}>
              {methods.map((m) => (
                <label key={m} className="flex items-center gap-2 text-sm cursor-pointer">
                  <input type="radio" name="paymentMethod" value={m} checked={checkoutForm.paymentMethod === m} onChange={() => set('paymentMethod', m)} className="accent-[#D4AF37]" />
                  <span>{m} <span className="text-gray-500">({PAYMENT_METHOD_BN[m]})</span></span>
                </label>
              ))}
            </div>

            {showManual && (manualOpen || showMissing) && <div ref={manualRef} className="lg:hidden">{manualOpen ? manualPanel : missingBox}</div>}

            <label className="flex items-start gap-2 text-xs cursor-pointer">
              <input type="checkbox" checked={checkoutForm.agree} onChange={(e) => set('agree', e.target.checked)} className="mt-0.5 accent-[#D4AF37]" />
              <span>I agree to the{' '}
                <button type="button" onClick={() => setCurrentView('terms')} className="font-bold underline hover:text-[#D4AF37]">Terms &amp; Conditions</button>,{' '}
                <button type="button" onClick={() => setCurrentView('privacy')} className="font-bold underline hover:text-[#D4AF37]">Privacy Policy</button> and{' '}
                <button type="button" onClick={() => setCurrentView('refund')} className="font-bold underline hover:text-[#D4AF37]">Return &amp; Refund Policy</button>
              </span>
            </label>

            {checkoutError && <p className="text-xs p-3 rounded border border-red-500/40 text-red-500 bg-red-500/10">{checkoutError}</p>}

            {showPayBtn ? (
              <div className="hidden lg:flex flex-col gap-3">
                {showManual && <button type="button" onClick={openManual} disabled={placingOrder} className="w-full flex items-center justify-center gap-2 border-2 border-[#E2136E] text-[#E2136E] font-bold py-3.5 rounded text-sm tracking-wider hover:bg-[#E2136E]/10 transition disabled:opacity-50">
                  {manualBtnLabel} <span className="font-normal text-xs">(সেন্ড মানি)</span>
                </button>}
                {showManual && (manualOpen || showMissing) && <div ref={deskRef}>{manualOpen ? manualPanel : missingBox}</div>}
                <button type="submit" name="payvia" value="bkash" disabled={placingOrder} className="w-full flex items-center justify-center gap-2 bg-[#E2136E] text-white font-bold py-4 rounded text-sm tracking-wider hover:opacity-90 transition disabled:opacity-50">
                  {placingOrder ? 'Placing order...' : `Pay with ${MFS_LABEL} (Online)${payAmt}`}
                </button>
                {showCard && <button type="submit" name="payvia" value="card" disabled={placingOrder} className="w-full flex items-center justify-center gap-2 bg-[#D4AF37] text-black font-bold py-4 rounded text-sm tracking-wider hover:opacity-90 transition disabled:opacity-50">
                  {placingOrder ? 'Placing order...' : cardLabel}
                </button>}
                {PAY_PROVIDER === 'shadhinpay' && <p className="text-center text-[11px] text-gray-500">Payments secured by ShadhinPay &middot; Empowered by Xeronce Pvt. Ltd.</p>}
              </div>
            ) : (
              <button type="submit" disabled={placingOrder} className="hidden lg:block w-full bg-[#D4AF37] text-black font-bold py-4 rounded text-sm tracking-widest uppercase hover:opacity-90 transition disabled:opacity-50">
                {placeLabel}
              </button>
            )}

            <div className={`text-xs leading-relaxed rounded border p-3 ${isDarkMode ? 'border-[#D4AF37]/40 bg-[#D4AF37]/10' : 'border-[#D4AF37]/50 bg-[#D4AF37]/10'}`}>
              <p>{deliveryNote(storeSettings, cart.reduce((n, i) => n + (parseInt(i.quantity, 10) || 0), 0)).bn}</p>
              {parcels.length > 1 && <p className="mt-1 font-semibold">আপনার পণ্যগুলো {toBanglaDigits(parcels.length)}টি আলাদা Warehouse থেকে {toBanglaDigits(parcels.length)}টি পার্সেলে আসবে{parcelNames.length > 1 && <span className="font-normal"> ({parcelNames.map((g, i) => `পার্সেল ${toBanglaDigits(i + 1)}: ${g.names.join(', ')}`).join(' · ')})</span>}, তাই প্রতিটি পার্সেলের ডেলিভারি চার্জ আলাদা যোগ হয়েছে।</p>}
              {(() => {
                const s = normalizeSettings(storeSettings);
                const net = subtotal - discount;
                const miss = freeDeliveryMissing(net, s);
                if (miss > 0) return <p className="mt-1 font-semibold">আর {toBanglaDigits(miss)} টাকার পণ্য যোগ করলে ডেলিভারি চার্জ ফ্রি পাবেন।</p>;
                if (s.freeDeliveryEnabled && !freeDeliveryApplies(net, checkoutForm.paymentMethod, s)) return <p className="mt-1 font-semibold">{toBanglaDigits(s.freeDeliveryMin)} টাকা বা এর বেশি পণ্য কিনলে ডেলিভারি চার্জ ফ্রি পাবেন। ডেলিভারি চার্জ ফ্রি পেতে {s.freeDeliveryFor === 'online' ? 'অনলাইন পেমেন্ট' : 'ক্যাশ অন ডেলিভারি'} নির্বাচন করুন।</p>;
                return null;
              })()}
              {reward && reward.missing > 0 && reward.missing <= 1500 && (
                <p className="mt-1 font-semibold">আর {toBanglaDigits(reward.missing)} টাকার পণ্য কিনলে {reward.rule.type === 'percent' ? `${toBanglaDigits(reward.rule.value)}% ছাড়` : `${toBanglaDigits(reward.rule.value)} টাকা ছাড়`} পাবেন।</p>
              )}
              {online ? (
                <>
                  {spCard ? (
                    <p className="mt-1 font-semibold">অনলাইন পেমেন্ট {Number(grandTotal).toFixed(2)} টাকা বিকাশে (নম্বর → OTP → PIN) পরিশোধ করুন। {showCard
                      ? <>কার্ডে দিতে চাইলে Pay with Card চাপুন: কার্ডে {toBanglaDigits(CARD_FEE_PCT)}% কার্ড চার্জ{areaChosen ? ` (${formatPrice(cardFee)})` : ''} যোগ হবে। কার্ডে পেমেন্ট ডলারে (USD) নেওয়া হবে।</>
                      : !CARD_PAY_ON ? null
                      : CARD_MIN_TOTAL > 0 ? <>{toBanglaDigits(CARD_MIN_TOTAL)} টাকা বা এর বেশি অর্ডারে কার্ডেও পেমেন্ট করা যায় ({toBanglaDigits(CARD_FEE_PCT)}% কার্ড চার্জসহ)।</>
                      : <>ডেলিভারি এলাকা বাছাই করলে কার্ডেও পেমেন্ট করা যাবে ({toBanglaDigits(CARD_FEE_PCT)}% কার্ড চার্জসহ)।</>}</p>
                  ) : PAY_PROVIDER === 'uddokta' ? (
                    <>
                      <p className="mt-1 font-semibold">অনলাইন পেমেন্ট {Number(grandTotal).toFixed(2)} টাকা {CARD_PAY_ON ? 'বিকাশ, নগদ বা কার্ডের' : 'বিকাশ বা নগদের'} মাধ্যমে পরিশোধ করতে পারবেন। {CARD_PAY_ON ? 'বিকাশ/নগদে দিতে Pay with bKash / Nagad এবং কার্ডে দিতে Pay with Card এ ক্লিক করুন।' : 'Pay with bKash / Nagad এ ক্লিক করে পেমেন্ট পেজে নম্বর দিন।'}</p>
                    </>
                  ) : (
                    <>
                      <p className="mt-1 font-semibold">অনলাইন পেমেন্ট {Number(grandTotal).toFixed(2)} টাকা বিকাশ, নগদ বা কার্ডের মাধ্যমে পরিশোধ করতে পারবেন। বিকাশে পেমেন্ট করতে Pay with bKash এ ক্লিক করে নম্বর দিন, আর কার্ড বা ব্যাংকে পেমেন্ট করতে Pay with Card / Bank এ ক্লিক করুন।</p>
                    </>
                  )}
                </>
              ) : !ONLINE_PAY_ON ? null : areaChosen && deliveryCharge > 0 ? (
                <p className="mt-1 font-semibold">{PAY_PROVIDER !== 'sslcommerz'
                  ? <>ক্যাশ অন ডেলিভারিতে আগে {formatPrice(deliveryCharge)} ডেলিভারি চার্জ {MFS_BN} এর মাধ্যমে দিতে হবে। বাকি {formatPrice(grandTotal - deliveryCharge)} পণ্য হাতে পেয়ে দিবেন।</>
                  : <>ক্যাশ অন ডেলিভারিতে আগে {formatPrice(deliveryCharge)} ডেলিভারি চার্জ bKash বা কার্ডের মাধ্যমে দিতে হবে। বাকি {formatPrice(grandTotal - deliveryCharge)} পণ্য হাতে পেয়ে দিবেন।</>}
                  {parcelNames.length > 1 && (() => {
                    // two parcels = two delivery men: each collects only his own parcel's amount (written on the parcel too)
                    const parts = splitByParcel(grandTotal - deliveryCharge, parcelNames);
                    return <> পার্সেল আলাদা আলাদা আসবে, তাই টাকাও আলাদা দিবেন: {parts.map((a, i) => `পার্সেল ${toBanglaDigits(i + 1)} এর ডেলিভারি ম্যানকে ${formatPrice(a)}`).join(', ')}। পুরো টাকা একজনকে দিবেন না।</>;
                  })()}</p>
              ) : !areaChosen ? (
                <p className="mt-1 font-semibold">ক্যাশ অন ডেলিভারিতে ডেলিভারি চার্জ আগে অনলাইনে {PAY_PROVIDER !== 'sslcommerz' ? MFS_BN : 'bKash বা কার্ড'} এর মাধ্যমে দিতে হবে</p>
              ) : null}
            </div>
          </div>
        </div>
      </form>

      {/* Phone only: the total and the Place Order button stay at the bottom of the screen */}
      <div className={`lg:hidden fixed bottom-0 inset-x-0 z-40 border-t px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-[0_-8px_24px_-12px_rgba(0,0,0,0.35)] backdrop-blur ${isDarkMode ? 'bg-[#121212]/95 border-gray-800' : 'bg-white/95 border-gray-200'}`}>
        {checkoutError && <p className="text-[11px] leading-snug text-red-500 mb-2 line-clamp-2">{checkoutError}</p>}
        <div className="flex items-center gap-3">
          {/* Cash on Delivery: only the delivery charge is paid now, the rest when the parcel arrives */}
          {!online && payNow > 0 ? (
            <div className="leading-tight min-w-[5.5rem]">
              <p className="text-[10px] text-gray-500">Pay now (delivery)</p>
              <p className="text-lg font-bold text-[#D4AF37]">{formatPrice(payNow)}</p>
              <p className="text-[10px] text-gray-500">{formatPrice(grandTotal - payNow)} on delivery</p>
            </div>
          ) : (
            <div className="leading-tight min-w-[5.5rem]">
              <p className="text-[10px] text-gray-500">{areaChosen ? 'Total' : 'Total (+ delivery)'}</p>
              <p className="text-lg font-bold text-[#D4AF37]">{formatPrice(grandTotal)}</p>
            </div>
          )}
          {showPayBtn ? (
            <div className="flex-1 flex flex-col gap-1.5">
              {showManual && <button type="button" onClick={openManual} disabled={placingOrder} className="h-9 rounded-lg border-2 border-[#E2136E] text-[#E2136E] font-bold text-xs tracking-wide active:scale-95 transition disabled:opacity-50">
                {manualBtnLabel}
              </button>}
              <button type="submit" name="payvia" value="bkash" form="dorzi-checkout-form" disabled={placingOrder} className="h-10 rounded-lg bg-[#E2136E] text-white font-bold text-xs tracking-wide shadow active:scale-95 transition disabled:opacity-50">
                {placingOrder ? 'Placing order...' : `Pay with ${MFS_LABEL} (Online)${payAmt}`}
              </button>
              {showCard && <button type="submit" name="payvia" value="card" form="dorzi-checkout-form" disabled={placingOrder} className="h-10 rounded-lg bg-gradient-to-b from-[#E9CB6B] via-[#D4AF37] to-[#B8921F] text-black font-bold text-xs tracking-wide shadow active:scale-95 transition disabled:opacity-50">
                {placingOrder ? 'Placing order...' : cardLabel}
              </button>}
            </div>
          ) : (
            <button
              type="submit"
              form="dorzi-checkout-form"
              disabled={placingOrder}
              className="flex-1 h-12 rounded-lg bg-gradient-to-b from-[#E9CB6B] via-[#D4AF37] to-[#B8921F] text-black font-bold text-xs tracking-wider uppercase shadow active:scale-95 transition disabled:opacity-50"
            >
              {placeLabel}
            </button>
          )}
        </div>
        {showPayBtn && PAY_PROVIDER === 'shadhinpay' && <p className="mt-1.5 text-center text-[10px] text-gray-500">Payments secured by ShadhinPay &middot; Empowered by Xeronce Pvt. Ltd.</p>}
      </div>
    </div>
  );
}
