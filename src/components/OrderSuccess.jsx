import React, { useState } from 'react';
import { startOnlinePayment } from '../payment';
import { DELIVERY_AREA_BN, WHATSAPP_NUMBER, ONLINE_PAY_ON, CARD_PAY_ON, PAY_PROVIDER, MFS_LABEL, MFS_BN } from '../data/shopConfig';
import { formatDateTime } from '../utils/dates';

export default function OrderSuccess({ payNotice = '', order, formatPrice, isDarkMode, setCurrentView }) {
  if (!order) {
    return (
      <div className="flex-1 max-w-3xl mx-auto px-4 py-20 text-center w-full">
        <p className="text-sm text-gray-500 mb-6">No recent order to show.</p>
        <button onClick={() => setCurrentView('shop')} className="bg-[#D4AF37] text-black text-xs font-bold px-6 py-3 tracking-widest uppercase rounded">Continue Shopping</button>
      </div>
    );
  }
  const online = order.paymentMethod === 'Online Payment' || order.paymentMethod === 'Manual bKash / Nagad';
  const [payBusy, setPayBusy] = useState(false);
  const [payErr, setPayErr] = useState('');
  const payNow = async () => { setPayBusy(true); setPayErr(''); try { await startOnlinePayment(order.orderNumber); } catch (e) { setPayErr(e.message); setPayBusy(false); } };
  // "bKash" (ShadhinPay) or "bKash / Nagad" (UddoktaPay), plus card only when card payment is on
  // this page's pay button opens bKash (ShadhinPay); card is only offered on the checkout page
  const cardHere = CARD_PAY_ON && PAY_PROVIDER !== 'shadhinpay';
  const payBn = cardHere ? `${MFS_BN} বা কার্ডে` : `${MFS_BN}-এ`;
  const payEn = cardHere ? `${MFS_LABEL} or card` : MFS_LABEL;
  const panel = `rounded-lg border p-5 sm:p-7 ${isDarkMode ? 'bg-[#161616] border-gray-800' : 'bg-gray-50 border-gray-200'}`;

  return (
    <div className="flex-1 max-w-3xl mx-auto px-4 sm:px-6 py-10 sm:py-16 w-full space-y-6">
      <div className="text-center space-y-2">
        <div className="w-14 h-14 rounded-full bg-green-500/15 text-green-600 text-3xl flex items-center justify-center mx-auto">✓</div>
        <h1 className="text-3xl font-serif font-bold">Thank you for your order!</h1>
        <p className="text-sm text-gray-500">আপনার অর্ডারটি সফলভাবে গ্রহণ করা হয়েছে। আমরা শীঘ্রই আপনার সাথে যোগাযোগ করব।</p>
        <p className="text-sm pt-1">Your order number is <strong className="text-[#D4AF37] text-lg">{order.orderNumber}</strong></p>
        <p className="text-xs text-gray-500">Placed on {formatDateTime(order.date)}</p>
        {!order.uid && (
          <p className="text-xs text-gray-500 pt-1">অর্ডার নম্বরটি সেভ করে রাখুন (স্ক্রিনশট নিতে পারেন)। অর্ডারের অবস্থা জানতে আমাদের WhatsApp-এ এই নম্বর পাঠান।</p>
        )}
      </div>

      {order.manualPay && (
        <div className={`${panel} text-center space-y-1`}>
          <p className="text-sm font-semibold">আপনার বিকাশ সেন্ড মানির তথ্য পেয়েছি। আমরা TrxID মিলিয়ে অর্ডার কনফার্ম করব।<br />We got your bKash Send Money details and will check the TrxID before confirming.</p>
          <p className="text-xs text-gray-500">TrxID: {order.manualPay.trxId} · {formatPrice(order.paymentMethod === 'Cash on Delivery' ? order.shipping : order.total)}{order.paymentMethod === 'Cash on Delivery' ? ` (delivery charge, the rest ${formatPrice(order.total - order.shipping)} on delivery)` : ''}</p>
        </div>
      )}

      {!order.manualPay && ONLINE_PAY_ON && (online || Number(order.shipping) > 0) && order.paymentStatus !== 'Paid' && (
        <div className={`${panel} text-center space-y-3`}>
          <p className="text-sm font-semibold">
            {online
              ? `পেমেন্ট এখনও বাকি আছে। ${payBn} এখনই পেমেন্ট করুন। / Payment is still pending. Pay now with ${payEn}.`
              : `ডেলিভারি চার্জ ${formatPrice(order.shipping)} এখনও বাকি আছে। ${payBn} এখনই দিন, বাকি টাকা পণ্য হাতে পেয়ে দিবেন। / The delivery charge is still pending. Pay it now by ${payEn}, the rest on delivery.`}
          </p>
          <button type="button" disabled={payBusy} onClick={payNow} className="bg-[#D4AF37] text-black text-xs font-bold px-8 py-3.5 tracking-widest uppercase rounded disabled:opacity-60">{payBusy ? 'Please wait...' : `Pay ${formatPrice(online ? order.total : order.shipping)} (${cardHere ? `${MFS_LABEL} / Card` : MFS_LABEL})`}</button>
          {(payErr || payNotice) && <p className="text-xs text-red-500">{payErr || payNotice}</p>}
        </div>
      )}

      <div className={`${panel} space-y-4`}>
        <h2 className="font-bold text-lg border-b pb-2">Order details</h2>
        <div className="text-sm space-y-1">
          <p><span className="text-gray-500">Name:</span> {order.customer.name}</p>
          <p><span className="text-gray-500">Phone:</span> {order.customer.phone}</p>
          <p className="whitespace-pre-line"><span className="text-gray-500">Address:</span>{'\n'}{order.customer.address}</p>
          <p><span className="text-gray-500">Delivery area:</span> {order.deliveryArea} ({DELIVERY_AREA_BN[order.deliveryArea]})</p>
          <p><span className="text-gray-500">Payment:</span> {order.paymentMethod === 'Manual bKash / Nagad' ? 'bKash Send Money (full)' : order.paymentMethod}{order.manualPay && order.paymentMethod === 'Cash on Delivery' ? ' · delivery charge by bKash Send Money' : ''}</p>
        </div>

        <div className="divide-y text-sm">
          {order.items.map((it, i) => (
            <div key={i} className="py-2 flex justify-between gap-3">
              <span>{it.name}{it.size && it.size !== 'Standard' ? ` (${it.size})` : ''} &times; {it.quantity}</span>
              <span className="font-semibold">{formatPrice(it.price * it.quantity)}</span>
            </div>
          ))}
        </div>

        <div className="text-sm space-y-1 border-t pt-3">
          <div className="flex justify-between"><span className="text-gray-500">Subtotal</span><span>{formatPrice(order.subtotal)}</span></div>
          {order.discount > 0 && <div className="flex justify-between text-green-600"><span>Discount{order.discountLabel ? ` (${order.discountLabel})` : ''}</span><span>- {formatPrice(order.discount)}</span></div>}
          <div className="flex justify-between"><span className="text-gray-500">Delivery charge</span><span>{order.shipping === 0 ? 'FREE' : formatPrice(order.shipping)}</span></div>
          <div className="flex justify-between text-lg font-bold pt-1"><span>Total</span><span className="text-[#D4AF37]">{formatPrice(order.total)}</span></div>
        </div>

        <p className="text-xs text-gray-500 border-t pt-3">
          {online
            ? 'Our team will call you to share the payment instructions and confirm your order. (আমাদের প্রতিনিধি আপনাকে ফোন করে পেমেন্টের নির্দেশনা জানাবেন।)'
            : 'Our team will call you to confirm your order. You pay in cash when it is delivered. (ডেলিভারির সময় ক্যাশে পেমেন্ট করবেন।)'}
        </p>
      </div>

      <div className={`${panel} space-y-3 text-center`}>
        <p className="text-base font-bold text-black dark:text-white leading-relaxed">
          {online
            ? 'অনলাইনে পেমেন্ট করতে না পারলে বা পেমেন্টে কোনো সমস্যা হলে সরাসরি আমাদের WhatsApp-এ মেসেজ করুন।'
            : 'অর্ডার বা পেমেন্ট নিয়ে কোনো সমস্যা হলে সরাসরি আমাদের WhatsApp-এ মেসেজ করুন।'}
        </p>
        <a
          href={`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(`Hello Dorzi, I need help with my order ${order.orderNumber}${online ? ' (online payment problem)' : ''}.`)}`}
          target="_blank" rel="noreferrer"
          className="inline-flex items-center justify-center gap-2 bg-green-500 hover:bg-green-600 text-white text-xs font-bold px-8 py-3.5 tracking-widest uppercase rounded transition"
        >
          Message us on WhatsApp
        </a>
        <p className="text-xs text-gray-500">Or email <a href="mailto:contactdorzifashion@gmail.com" className="underline">contactdorzifashion@gmail.com</a> with your order number {order.orderNumber}.</p>
      </div>

      <p className="text-xs text-gray-500 text-center">
        Changed your mind? You can cancel this order within 30 minutes from My Orders, as long as the team has not confirmed it. (অর্ডার করার ৩০ মিনিটের মধ্যে, কনফার্ম হওয়ার আগে My Orders থেকে ক্যানসেল করতে পারবেন।)
      </p>

      <div className="text-center">
        <button onClick={() => setCurrentView('shop')} className="bg-[#D4AF37] text-black text-xs font-bold px-8 py-3.5 tracking-widest uppercase rounded hover:opacity-90 transition">
          Continue Shopping
        </button>
      </div>
    </div>
  );
}
