import React, { useState } from 'react';
import { auth } from '../firebase';
import { askConfirm } from './AlertCenter';
import { TIER_LABEL, planPrice, planDays, basicPrice, basicCharging } from '../data/priceCheck';

// Owner / Manager: set a shop owner's plan by hand (Basic / Pro / Premium), e.g. after they paid on WhatsApp.
// The amount received goes into their Billing History (api/plan.js?action=set-plan).
export default function ChangePlanBox({ uid, name, currentTier = 'free', plans, formatPrice, isDarkMode, onDone }) {
  const priceOf = (t) => (t === 'free' ? (basicCharging(plans) ? basicPrice(plans) : 0) : planPrice(plans, t));
  const first = currentTier === 'premium' ? 'pro' : 'premium';
  const [tier, setTier] = useState(first);
  const [days, setDays] = useState(String(planDays(plans, first) || 30));
  const [amount, setAmount] = useState(String(priceOf(first)));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const pick = (t) => { setTier(t); setAmount(String(priceOf(t))); setDays(t === 'free' && !basicCharging(plans) ? '0' : String(planDays(plans, t === 'free' ? 'pro' : t) || 30)); setMsg(null); };
  const inputCls = `border px-3 py-2 text-sm rounded-lg ${isDarkMode ? 'bg-[#121212] border-gray-700 text-white' : 'bg-white border-gray-300 text-black'}`;
  const label = (t) => (t === 'free' ? 'Basic' : TIER_LABEL[t]);

  const save = async () => {
    const d = parseInt(days, 10) || 0; const a = Number(amount) || 0;
    const what = tier === 'free'
      ? `Move ${name} to Basic now?${currentTier !== 'free' ? ` Their ${label(currentTier)} plan ends now.` : ''}${d > 0 && basicCharging(plans) ? ` Basic paid for ${d} days.` : ''}`
      : `Set ${name} to ${label(tier)}${d > 0 ? ` for ${d} more days` : ' (end date stays the same)'}?`;
    const ok = await askConfirm(`${what}\nAmount received: ${formatPrice(a)}${note ? ` · ${note}` : ''}\n\nপ্ল্যান বদলাবে: ${label(currentTier)} → ${label(tier)}, টাকা: ${formatPrice(a)}`, { confirmText: 'Confirm' });
    if (!ok) return;
    setBusy(true); setMsg(null);
    try {
      const t = await auth.currentUser.getIdToken();
      const r = await fetch('/api/plan?action=set-plan', { method: 'POST', headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ uid, tier, days: d, amount: a, note }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Could not save the plan.');
      setMsg({ type: 'ok', text: `Done: ${label(tier)}${a > 0 ? `, ${formatPrice(a)} saved in their Billing History` : ''}.` });
      if (onDone) onDone();
    } catch (e) { setMsg({ type: 'err', text: e.message }); }
    setBusy(false);
  };

  return (
    <div className={`rounded-xl border-2 p-4 space-y-3 text-xs ${isDarkMode ? 'border-[#D4AF37]/40 bg-[#1a1608]' : 'border-[#D4AF37]/60 bg-[#fffaf0]'}`}>
      <div>
        <p className="text-sm font-bold">Change plan by hand · হাতে প্ল্যান বদলান</p>
        <p className="text-gray-500 mt-0.5">Paid on WhatsApp or by hand? Pick the plan, write the amount you received, then Confirm. Now: <strong>{label(currentTier)}</strong></p>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {['free', 'pro', 'premium'].map((t) => (
          <button key={t} type="button" onClick={() => pick(t)} aria-pressed={tier === t}
            className={`rounded-lg border-2 py-2.5 font-bold uppercase tracking-wider ${tier === t ? 'border-[#D4AF37] bg-[#D4AF37] text-black' : isDarkMode ? 'border-gray-700 text-gray-300' : 'border-gray-300 text-gray-700'}`}>
            {label(t)}{t === currentTier ? ' ✓' : ''}
          </button>
        ))}
      </div>
      <div className="grid sm:grid-cols-3 gap-2">
        <label className="block font-semibold text-gray-500">Days {tier === 'free' ? '(paid Basic)' : '(0 = keep end date)'}
          <input type="number" min="0" max="366" value={days} onChange={(e) => setDays(e.target.value)} className={`${inputCls} block mt-1 w-full`} />
        </label>
        <label className="block font-semibold text-gray-500">Amount received (৳)
          <input type="number" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${inputCls} block mt-1 w-full font-bold`} />
        </label>
        <label className="block font-semibold text-gray-500">Note (bKash TrxID…)
          <input value={note} maxLength={150} onChange={(e) => setNote(e.target.value)} placeholder="optional" className={`${inputCls} block mt-1 w-full`} />
        </label>
      </div>
      {msg && <p className={msg.type === 'ok' ? 'text-green-600 font-semibold' : 'text-red-500 font-semibold'}>{msg.text}</p>}
      <button type="button" disabled={busy} onClick={save} className="w-full py-3 rounded-lg bg-gradient-to-b from-[#E9CB6B] via-[#D4AF37] to-[#B8921F] text-black text-sm font-extrabold uppercase tracking-widest disabled:opacity-50">
        {busy ? 'Saving…' : `Confirm · ${label(tier)} · ${formatPrice(Number(amount) || 0)}`}
      </button>
    </div>
  );
}
