import React, { useState } from 'react';
import { Search } from 'lucide-react';
import { trackOrder } from '../guestOrders';

// Order code + phone → the order (and, when it was placed without signing in, it joins My Orders).
// Used in My Account → My Orders (signed in and signed out).
export default function FindOrder({ onFound, phone: startPhone = '', isDarkMode }) {
  const [code, setCode] = useState('');
  const [phone, setPhone] = useState(startPhone);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = `w-full border rounded px-3 py-2.5 text-sm outline-none focus:border-[#D4AF37] ${isDarkMode ? 'bg-[#0f0f0f] border-gray-700' : 'bg-white border-gray-300'}`;

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const r = await trackOrder(code, phone);
      setCode(''); setPhone('');
      onFound(r);
    } catch (err) {
      const m = err && err.message;
      setError(m === 'bad-code' ? 'Order code looks like KYV-261030-1234 (অর্ডার কোড ঠিক নয়).'
        : m === 'bad-phone' ? 'Enter the phone number used on the order (অর্ডারের ফোন নম্বর দিন).'
        : m === 'too-fast' ? 'Too many tries. Please wait 10 minutes and try again. (১০ মিনিট পর আবার চেষ্টা করুন)'
        : m !== 'no-match' ? 'Could not check right now. Please try again. (আবার চেষ্টা করুন)'
        : 'Order code and phone number do not match. Please check and try again. (কোড বা ফোন নম্বর মিলছে না)');
    }
    setBusy(false);
  };

  return (
    <>
      <form onSubmit={submit} className="grid sm:grid-cols-[1.2fr_1fr_auto] gap-3">
        <input className={input} aria-label="Order code" placeholder="Order code e.g. KYV-261030-1234" value={code} onChange={(e) => setCode(e.target.value)} maxLength={20} required />
        <input className={input} aria-label="Phone" placeholder="Phone e.g. 01712345678" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" maxLength={16} required />
        <button disabled={busy} className="bg-[#D4AF37] text-black font-bold px-6 py-2.5 rounded text-xs uppercase tracking-widest flex items-center justify-center gap-2 disabled:opacity-60"><Search size={14} />{busy ? 'Checking…' : 'Track'}</button>
      </form>
      {error && <p className="mt-3 text-xs p-3 rounded border border-red-500/40 text-red-500 bg-red-500/10">{error}</p>}
    </>
  );
}
