import React, { useState } from 'react';

// The bKash number ShadhinPay needs before it opens the bKash page (plan payments). Big, clear box with the Pay button;
// the number is remembered on this device. onPay(number) starts the payment.
export const BKASH_RE = /^01[3-9]\d{8}$/;
export const savedBkash = () => { try { return localStorage.getItem('dorzi_bkash') || ''; } catch (e) { return ''; } };

export default function BkashNumberBox({ isDarkMode, price, busy = false, error = '', onPay, autoFocus = false, doneText = 'পেমেন্ট হয়ে গেলে দোকানের ফর্ম খুলবে।' }) {
  const [bkash, setBkash] = useState(savedBkash);
  const [formMsg, setFormMsg] = useState('');
  const applying = busy;
  const bkashOk = BKASH_RE.test(bkash);
  const payFirst = () => {
    if (!bkashOk) { setFormMsg('Please enter your 11-digit bKash number (01XXXXXXXXX). / সঠিক ১১ সংখ্যার বিকাশ নম্বর দিন।'); return; }
    setFormMsg('');
    try { localStorage.setItem('dorzi_bkash', bkash); } catch (e) { /* ignore */ }
    onPay(bkash);
  };
  const shownMsg = formMsg || error;
  return (
    <div className={`rounded-2xl border-2 p-5 sm:p-6 space-y-4 shadow-[0_8px_30px_rgba(212,175,55,0.15)] ${isDarkMode ? 'border-[#D4AF37]/60 bg-gradient-to-br from-[#1c1708] to-[#121212]' : 'border-[#D4AF37] bg-gradient-to-br from-[#fffaf0] to-white'}`}>
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#E2136E] text-white text-lg font-extrabold" aria-hidden="true">৳</span>
        <div>
          <p className="text-lg sm:text-xl font-bold">এখানে আপনার বিকাশ নম্বরটি দিন, এরপর পেমেন্ট করুন</p>
          <p className="text-sm text-gray-500 mt-0.5">Enter your bKash number here, then press Pay.</p>
        </div>
      </div>
      <label className="block">
        <span className="sr-only">bKash number</span>
        <div className={`flex items-stretch rounded-xl border-2 overflow-hidden transition focus-within:border-[#D4AF37] focus-within:ring-4 focus-within:ring-[#D4AF37]/20 ${bkash && !bkashOk ? 'border-red-400' : isDarkMode ? 'border-gray-700' : 'border-gray-300'}`}>
          <span className={`flex items-center px-4 text-base font-bold ${isDarkMode ? 'bg-[#1a1a1a] text-gray-300' : 'bg-gray-100 text-gray-600'}`}>🇧🇩 +88</span>
          <input type="tel" inputMode="numeric" autoComplete="tel" maxLength={11} placeholder="01XXXXXXXXX" value={bkash} autoFocus={autoFocus}
            onChange={(e) => { setBkash(e.target.value.replace(/\D/g, '').slice(0, 11)); setFormMsg(''); }}
            onKeyDown={(e) => { if (e.key === 'Enter') payFirst(); }}
            className={`flex-1 min-w-0 px-4 py-4 text-2xl font-bold tracking-[0.15em] outline-none ${isDarkMode ? 'bg-[#0f0f0f] text-white placeholder-gray-600' : 'bg-white text-black placeholder-gray-300'}`} />
        </div>
      </label>
      <ul className="text-xs text-gray-500 space-y-1">
        <li>১. যে বিকাশ নম্বর থেকে টাকা দেবেন সেটি লিখুন (১১ সংখ্যা)।</li>
        <li>২. Pay চাপলে বিকাশের পেজ খুলবে: সেখানে OTP আর PIN দিন।</li>
        <li>৩. {doneText}</li>
      </ul>
      {shownMsg && <p className="text-sm text-red-500 font-semibold" role="alert">{shownMsg}</p>}
      <button type="button" disabled={applying || !bkashOk} onClick={payFirst}
        className="w-full py-4 rounded-xl bg-gradient-to-b from-[#E9CB6B] via-[#D4AF37] to-[#B8921F] text-black text-base font-extrabold uppercase tracking-widest shadow-lg hover:opacity-90 transition disabled:opacity-40 disabled:cursor-not-allowed">
        {applying ? 'Opening bKash… / বিকাশ খুলছে…' : `Pay ${price} with bKash`}
      </button>
      <p className="text-[11px] text-center text-gray-500">🔒 Secure payment by ShadhinPay · bKash</p>
    </div>

  );
}
