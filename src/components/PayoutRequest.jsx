import React, { useEffect, useState } from 'react';
import { Info, ChevronDown, Send } from 'lucide-react';
import { watchMyPayoutRequests, watchPayoutAccounts, requestPayout, cancelPayoutRequest, payoutCycle, nextCycleDate, GENERIC_ACCOUNTS } from '../payoutRequests';
import { formatDateTime } from '../utils/dates';
import { GOLD_BTN } from './ui';

const bnNum = (x) => String(x).replace(/[0-9]/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);
const STATUS = {
  pending: ['Waiting', 'অপেক্ষায়', 'bg-amber-500/15 text-amber-600'],
  paid: ['Sent', 'পাঠানো হয়েছে', 'bg-green-600/15 text-green-600'],
  rejected: ['Not sent', 'পাঠানো হয়নি', 'bg-red-600/15 text-red-500'],
};

// Seller dashboard -> Earnings & Payout: the payout rules (tap to open) and the payout request (amount + account +
// Confirm, once a cycle). weekly = the plan's Weekly payout feature (Premium); cfg = settings/plans.payout.
export default function PayoutRequest({ uid, email, name, due, weekly, cfg, formatPrice, isDarkMode, readOnly = false }) {
  const [open, setOpen] = useState(false);
  const [reqs, setReqs] = useState([]);
  const [accounts, setAccounts] = useState(null);
  const [amount, setAmount] = useState('');
  const [account, setAccount] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  useEffect(() => watchMyPayoutRequests(uid, setReqs, () => setReqs([])), [uid]);
  useEffect(() => watchPayoutAccounts(uid, setAccounts), [uid]);

  const min = cfg.min;
  const days = weekly ? cfg.weeklyDays : cfg.monthlyDays;
  const cycle = payoutCycle(weekly);
  const mine = reqs.find((r) => r.cycle === cycle);
  const pendingAny = reqs.find((r) => r.status === 'pending');
  const list = accounts && accounts.length ? accounts : GENERIC_ACCOUNTS;
  const dueNow = Math.max(0, Math.floor(due || 0));
  const canAsk = !readOnly && !mine && !pendingAny && dueNow >= min;
  const box = `rounded-xl border p-4 space-y-3 ${isDarkMode ? 'border-gray-800 bg-[#121212]' : 'border-gray-200 bg-gray-50'}`;
  const input = `block mt-1 w-full border p-2 text-sm rounded ${isDarkMode ? 'bg-[#121212] border-gray-700 text-white' : 'bg-white border-gray-300 text-black'}`;

  const send = async () => {
    setMsg(null);
    const a = Math.floor(Number(amount));
    if (!a || a < min) { setMsg({ type: 'err', text: `Write at least ${formatPrice(min)}. / কমপক্ষে ৳${bnNum(min)} লিখুন।` }); return; }
    if (a > dueNow) { setMsg({ type: 'err', text: `You can ask for up to ${formatPrice(dueNow)} (what is due). / সর্বোচ্চ ৳${bnNum(dueNow)} (আপনার বাকি টাকা)।` }); return; }
    const acc = list.find((x) => x.key === account);
    if (!acc) { setMsg({ type: 'err', text: 'Pick the account to send it to. / কোন অ্যাকাউন্টে নেবেন বেছে নিন।' }); return; }
    setBusy(true);
    try {
      await requestPayout({ uid, email, name, amount: a, account: acc.key, accountLabel: acc.label, weekly });
      setAmount(''); setAccount('');
      setMsg({ type: 'ok', text: `Request sent. ${formatPrice(a)} reaches ${acc.label} within ${days} working days. / অনুরোধ পাঠানো হয়েছে। ${bnNum(days)} কার্যদিবসের মধ্যে টাকা চলে যাবে।` });
    } catch (e) {
      setMsg({ type: 'err', text: e.code === 'permission-denied' ? 'Could not send. You may already have a request this cycle. / পাঠানো যায়নি। এই সাইকেলে হয়তো আগেই অনুরোধ করেছেন।' : e.message });
    }
    setBusy(false);
  };

  return (
    <div className="space-y-3">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="w-full flex items-center justify-between gap-2 rounded-lg border border-[#D4AF37]/40 bg-[#D4AF37]/5 px-3 py-2 text-left text-sm font-semibold">
        <span className="inline-flex items-center gap-2"><Info size={16} className="text-[#D4AF37]" />Payout details <span className="font-normal text-gray-400">· পেআউটের নিয়ম</span></span>
        <ChevronDown size={16} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className={`${box} text-xs leading-relaxed`}>
          <p className="font-bold text-sm">Your payout: {weekly ? 'Weekly' : 'Monthly'} <span className="font-normal text-gray-400">· আপনার পেআউট: {weekly ? 'সাপ্তাহিক' : 'মাসিক'}</span></p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>Minimum {formatPrice(min)}.</strong> Less than that is added to the next cycle.<br /><span className="text-gray-500">সর্বনিম্ন ৳{bnNum(min)}। এর কম হলে টাকা পরের সাইকেলে যোগ হবে।</span></li>
            <li className={weekly ? '' : 'text-gray-500'}><strong>Weekly (Premium):</strong> counted every Monday. Write the amount, pick your payout account and confirm; the money is sent within {cfg.weeklyDays} working days.<br /><span className="text-gray-500">সাপ্তাহিক (Premium): প্রতি সোমবার হিসাব হবে। কত টাকা নিতে চান লিখে, পেআউট অ্যাকাউন্ট বেছে Confirm করলে {bnNum(cfg.weeklyDays)} কার্যদিবসের মধ্যে টাকা চলে যাবে।</span></li>
            <li className={weekly ? 'text-gray-500' : ''}><strong>Monthly (Basic / Pro):</strong> counted on the 1st of each month. Write the amount, pick your payout account and confirm; the money is sent within {cfg.monthlyDays} working days.<br /><span className="text-gray-500">মাসিক (Basic / Pro): মাসের ১ তারিখে হিসাব হবে। কত টাকা নিতে চান লিখে, পেআউট অ্যাকাউন্ট বেছে Confirm করলে {bnNum(cfg.monthlyDays)} কার্যদিবসের মধ্যে টাকা চলে যাবে।</span></li>
            <li>One request each {weekly ? 'week' : 'month'}, up to what is due. Only delivered orders count; returned or cancelled orders earn nothing.<br /><span className="text-gray-500">প্রতি {weekly ? 'সপ্তাহে' : 'মাসে'} একবার অনুরোধ, বাকি টাকা পর্যন্ত। শুধু ডেলিভারি হওয়া অর্ডার গোনা হয়; রিটার্ন বা ক্যানসেল হলে আয় নেই।</span></li>
            <li>The money goes to the bKash number or bank account you saved below.<br /><span className="text-gray-500">টাকা যাবে নিচে সেভ করা বিকাশ নম্বর বা ব্যাংক অ্যাকাউন্টে।</span></li>
          </ul>
        </div>
      )}

      <div className={box}>
        <p className="font-bold text-sm inline-flex items-center gap-2"><Send size={15} className="text-[#D4AF37]" />Request payout <span className="font-normal text-gray-400">· টাকা তুলুন</span></p>
        <p className="text-xs text-gray-500">Due now: <strong className="text-[#D4AF37]">{formatPrice(dueNow)}</strong> · Minimum {formatPrice(min)} · sent within {days} working days</p>
        {readOnly ? <p className="text-xs text-gray-500">Read-only view.</p>
          : pendingAny ? <p className="text-xs">Your request of <strong>{formatPrice(pendingAny.amount)}</strong> to {pendingAny.accountLabel} is waiting. It is sent within {days} working days. <span className="text-gray-500">/ আপনার অনুরোধ অপেক্ষায় আছে।</span>{' '}
              <button type="button" onClick={() => cancelPayoutRequest(pendingAny.id).catch(() => {})} className="underline text-red-500 font-semibold">Cancel</button></p>
          : mine ? <p className="text-xs text-gray-500">You already asked this {weekly ? 'week' : 'month'}. Next request from {nextCycleDate(weekly)}. / এই {weekly ? 'সপ্তাহে' : 'মাসে'} আগেই অনুরোধ করেছেন।</p>
          : dueNow < min ? <p className="text-xs text-gray-500">At least {formatPrice(min)} must be due to ask. What you have now is added to the next cycle. / কমপক্ষে ৳{bnNum(min)} হলে টাকা তুলতে পারবেন; এখনকার টাকা পরের সাইকেলে যোগ হবে।</p>
          : (
            <div className="grid sm:grid-cols-[1fr_1.4fr_auto] gap-3 items-end">
              <label className="text-xs font-semibold text-gray-500">Amount (৳) <span className="font-normal text-gray-400">· টাকার পরিমাণ</span>
                <input className={input} inputMode="numeric" value={amount} placeholder={`${min} – ${dueNow}`} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} />
              </label>
              <label className="text-xs font-semibold text-gray-500">Send to <span className="font-normal text-gray-400">· কোন অ্যাকাউন্টে</span>
                <select className={input} value={account} onChange={(e) => setAccount(e.target.value)}>
                  <option value="">Pick an account…</option>
                  {list.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
                </select>
              </label>
              <button type="button" disabled={busy || !canAsk} onClick={send} className={`${GOLD_BTN} disabled:opacity-50`}>{busy ? 'Sending…' : 'Confirm'}</button>
            </div>
          )}
        {!readOnly && !accounts && !pendingAny && <p className="text-[11px] text-gray-500">Tip: save your payout accounts below again so they show here with their last digits.</p>}
        {msg && <p className={`text-xs ${msg.type === 'ok' ? 'text-green-600' : 'text-red-500'}`}>{msg.text}</p>}
        {reqs.length > 0 && (
          <div className="divide-y divide-gray-500/15 text-xs pt-1">
            {[...reqs].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 12).map((r) => {
              const [en, bn, cls] = STATUS[r.status] || STATUS.pending;
              return (
                <div key={r.id} className="py-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span>{formatDateTime(r.at)} · {r.accountLabel}{r.note ? ` · ${r.note}` : ''}</span>
                  <span className="inline-flex items-center gap-2"><strong>{formatPrice(r.amount)}</strong><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${cls}`} title={bn}>{en}</span></span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
