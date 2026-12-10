import React, { useState } from 'react';

// Owner, Sellers → Mark as paid: shows Earned / Paid / Due and where to send it, a one-click "Pay full due" (clears the
// balance), the amount and a note. onSave(amount, note) saves the payout.
export default function MarkPaidDialog({ row, formatPrice, isDarkMode, onSave, onClose }) {
  const due = Math.round((row.due || 0) * 100) / 100;
  const [amount, setAmount] = useState(due > 0 ? String(due) : '');
  const [note, setNote] = useState('');
  const accounts = row.payTo || [];
  const [acct, setAcct] = useState(accounts[0] || ''); // which of the seller's accounts the money was sent to
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const a = Number(amount) || 0;
  const after = Math.round((due - a) * 100) / 100;
  const inputCls = `w-full border-2 rounded-xl px-4 py-3 outline-none focus:border-[#D4AF37] ${isDarkMode ? 'bg-[#0f0f0f] border-gray-700 text-white' : 'bg-white border-gray-300 text-black'}`;
  const save = async (val) => {
    if (!(val > 0)) { setErr('Write an amount above 0. / ০-র বেশি টাকা লিখুন।'); return; }
    setBusy(true); setErr('');
    if (accounts.length && !acct) { setErr('Pick the account you sent the money to. / কোন অ্যাকাউন্টে পাঠালেন বেছে নিন।'); setBusy(false); return; }
    const full = [acct ? `To ${acct}` : '', note.trim()].filter(Boolean).join(' · ').slice(0, 200);
    try { await onSave(val, full); onClose(); } catch (e) { setErr(e.message || 'Could not save.'); setBusy(false); }
  };
  const stat = (label, value, cls) => (
    <div className={`rounded-xl border p-3 text-center ${isDarkMode ? 'border-gray-800 bg-[#121212]' : 'border-gray-200 bg-gray-50'}`}>
      <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">{label}</p>
      <p className={`text-lg font-extrabold mt-0.5 ${cls}`}>{value}</p>
    </div>
  );
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label="Mark as paid" onClick={() => !busy && onClose()}>
      <div className={`w-full max-w-lg rounded-2xl border-t-4 border-[#D4AF37] shadow-2xl p-5 sm:p-6 space-y-4 max-h-[92vh] overflow-y-auto ${isDarkMode ? 'bg-[#161616] text-white' : 'bg-white text-black'}`} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#B8921F]">Mark as paid</p>
            <h3 className="text-xl font-bold">{row.name || row.email}</h3>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="h-9 w-9 rounded-full border border-gray-400 text-lg font-bold">×</button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {stat('Earned', formatPrice(row.earned), 'text-[#D4AF37]')}
          {stat('Paid', formatPrice(row.paid), 'text-green-600')}
          {due >= 0 ? stat('Due', formatPrice(due), due > 0 ? 'text-red-500' : 'text-green-600') : stat('Overpaid', formatPrice(-due), 'text-orange-500')}
        </div>
        {/* the seller's payout accounts: pick the one you sent the money to (saved with the payment) */}
        {accounts.length > 0 ? (
          <div className="space-y-2">
            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Send the money to · কোন অ্যাকাউন্টে টাকা পাঠাবেন</p>
            {accounts.map((l) => (
              <label key={l} className={`flex items-start gap-3 rounded-xl border-2 p-3 cursor-pointer text-sm ${acct === l ? 'border-[#D4AF37] bg-[#D4AF37]/10' : isDarkMode ? 'border-gray-700' : 'border-gray-200'}`}>
                <input type="radio" name="payacct" checked={acct === l} onChange={() => { setAcct(l); setErr(''); }} className="mt-1 accent-[#D4AF37] w-4 h-4" />
                <span className="break-words font-semibold">{l}</span>
              </label>
            ))}
            <p className="text-[11px] text-gray-500">Send it yourself from your bKash / bank to this account, then save here. The website does not send money. / নিজের বিকাশ বা ব্যাংক থেকে এই অ্যাকাউন্টে পাঠিয়ে তারপর এখানে সেভ করুন।</p>
          </div>
        ) : <p className="text-xs text-orange-500">The seller has not given a payout account yet. Ask them on WhatsApp. / বিক্রেতা এখনও পেমেন্ট অ্যাকাউন্ট দেননি।</p>}
        {due > 0 ? (
          <div className="rounded-xl border-2 border-red-400/60 bg-red-500/5 p-4 space-y-3">
            <p className="text-sm font-semibold">{formatPrice(due)} is still to pay · {formatPrice(due)} টাকা দেওয়া বাকি</p>
            <button type="button" disabled={busy} onClick={() => save(due)} className="w-full py-3 rounded-xl bg-green-600 text-white text-sm font-extrabold uppercase tracking-wider hover:bg-green-700 disabled:opacity-50">
              ✓ Pay full due {formatPrice(due)}
            </button>
            <p className="text-[11px] text-gray-500 text-center">Send the money first, then press this. Due becomes ৳0. / টাকা পাঠিয়ে তারপর চাপুন।</p>
          </div>
        ) : (
          <p className={`text-sm rounded-xl p-3 ${isDarkMode ? 'bg-green-900/20 text-green-400' : 'bg-green-50 text-green-700'}`}>Nothing is due now. · এখন কোনো টাকা বাকি নেই।{due < 0 ? ' (Use Reset to clear Overpaid.)' : ''}</p>
        )}
        <div className="space-y-2">
          <label className="block text-xs font-semibold text-gray-500">Or pay part: amount (৳)
            <input type="number" min="0" inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value); setErr(''); }} placeholder="e.g. 500" className={`${inputCls} mt-1 text-xl font-bold`} />
          </label>
          {a > 0 && <p className={`text-xs font-semibold ${after > 0 ? 'text-red-500' : after < 0 ? 'text-orange-500' : 'text-green-600'}`}>After this: {after > 0 ? `${formatPrice(after)} still due` : after < 0 ? `${formatPrice(-after)} overpaid` : 'nothing due ✓'}</p>}
          <label className="block text-xs font-semibold text-gray-500">Note (optional, e.g. bKash TrxID)
            <input value={note} maxLength={150} onChange={(e) => setNote(e.target.value)} placeholder="e.g. TrxID 8N7…" className={`${inputCls} mt-1 text-sm`} />
          </label>
        </div>
        {err && <p className="text-sm text-red-500 font-semibold" role="alert">{err}</p>}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={`py-3 rounded-xl border text-xs font-bold uppercase tracking-widest ${isDarkMode ? 'border-gray-700' : 'border-gray-300'}`}>Cancel</button>
          <button type="button" disabled={busy || !(a > 0)} onClick={() => save(a)} className="py-3 rounded-xl bg-gradient-to-b from-[#E9CB6B] via-[#D4AF37] to-[#B8921F] text-black text-xs font-extrabold uppercase tracking-widest disabled:opacity-40">{busy ? 'Saving…' : `Save ${a > 0 ? formatPrice(a) : ''}`}</button>
        </div>
      </div>
    </div>
  );
}
