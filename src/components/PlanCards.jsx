import React, { useState } from 'react';
import { Zap, Rocket, Gem, Check, Clock, Hourglass } from 'lucide-react';
import { normalizePlans, planPrice, basicPrice, periodText } from '../data/priceCheck';
import { PLAN_TEXT, fill } from '../data/planText';

// The three seller plans side by side (Basic / Pro / Premium), in the Dorzi gold / dark style.
// Basic is the internal tier 'free'. Its card price (list price, discount, label, end date) comes from settings/plans.basic
// and is display only: Basic never opens a payment page.
//   mode 'apply'   : before applying (Get started / Get Pro / Get Premium; signed in: every button says Start your business)
//   mode 'upgrade' : an approved shop owner's plan (Current plan / Upgrade / Renew)
// Prices, discounts and the period come from settings/plans. "Coming soon" features are shown greyed out, never as available.
// basicPay: a label ('Pay Basic' / 'Renew Basic') when this seller must pay Basic; the Basic button then opens the payment
export default function PlanCards({ plans: rawPlans, formatPrice, isDarkMode, mode = 'apply', currentTier = 'free', busy = '', onChoose, lang = 'en', basicPay = '', signedIn = false }) {
  const T = PLAN_TEXT[lang] || PLAN_TEXT.en;
  const plans = normalizePlans(rawPlans);
  // first line of each card: how many shops one account may have on that plan (settings/plans.shopLimits)
  const shopsLine = (t) => { const n = plans.shopLimits[t]; return fill(n === 1 ? T.shopOne : T.shopMany, n, lang); };
  // Basic card: the Owner's label ('Launch offer' by default, shown in the page language) and end date (shown only;
  // the offer keeps running until the Owner changes the discount)
  // Pro / Premium have the same label + end date. A date that has already passed is not shown.
  const basic = plans.basic;
  const labelOf = (c) => (c.label === 'Launch offer' ? T.launchOffer : c.label);
  // the offer's last day (Dhaka time): { left: '15 days left' | 'Last day!', date: 'Offer ends 22 Nov 2026', urgent }
  const endsOf = (c) => {
    if (!c.endsAt) return null;
    const end = new Date(`${c.endsAt}T23:59:59+06:00`);
    const ms = end.getTime() - Date.now();
    if (ms < 0) return null;
    const days = Math.floor(ms / 86400000); // whole days after today
    const left = days === 0 ? T.lastDay : days === 1 ? T.oneDayLeft : fill(T.daysLeft, days, lang);
    const date = fill(T.offerEnds, end.toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Dhaka' }), 'en');
    return { left, date, urgent: days <= 3 };
  };
  const tiers = [
    { key: 'free', name: T.free, icon: Zap, blurb: T.blurbFree, features: [shopsLine('free'), ...T.featFree.map((f) => fill(f, plans.freeLimit, lang, plans.freeCategoryLimit))] },
    { key: 'pro', name: T.pro, icon: Rocket, blurb: T.blurbPro, badge: T.mostPopular, features: [T.incPro, shopsLine('pro'), ...T.featPro] },
    // "Coming soon" items are shown only in the Compare Plans table (keeps the cards short)
    { key: 'premium', name: T.premium, icon: Gem, blurb: T.blurbPremium, badge: T.bestValue, features: [T.incPremium, shopsLine('premium'), ...T.featPremium] },
  ];

  const button = (t) => {
    if (mode === 'apply' && signedIn) return { label: T.btnStart, disabled: false };
    if (mode === 'apply') return { label: t.key === 'pro' ? T.btnPro : t.key === 'premium' ? T.btnPremium : T.btnFree, disabled: false };
    if (t.key === 'free' && basicPay && currentTier === 'free') return { label: basicPay, disabled: false };
    if (t.key === 'free') return { label: currentTier === 'free' ? 'Current plan' : 'Included', disabled: true };
    if (t.key === 'pro') {
      if (currentTier === 'premium') return { label: 'Included in Premium', disabled: true };
      return { label: currentTier === 'pro' ? 'Renew Pro' : 'Upgrade to Pro', disabled: false };
    }
    return { label: currentTier === 'premium' ? 'Renew Premium' : 'Go Premium', disabled: false };
  };

  const surface = isDarkMode ? 'bg-[#161616] border-gray-800 text-white' : 'bg-white border-gray-200 text-gray-900';
  const muted = isDarkMode ? 'text-gray-400' : 'text-gray-500';
  const line = isDarkMode ? 'border-gray-800' : 'border-gray-200';
  // hover (or keyboard focus) on a card: it comes forward, the other two step back. All three are the same size otherwise.
  const [hot, setHot] = useState('');
  // Premium's long list: shown up to "Create Website Name", the rest behind a "+ N more features" button
  const PREMIUM_SHOWN = 2 + T.featPremium.findIndex((f) => /Create Website Name|ওয়েবসাইটের নাম তৈরি/.test(f)) + 1;
  const [allPremium, setAllPremium] = useState(false);

  return (
    <div className={`space-y-6 ${isDarkMode ? 'text-white' : 'text-gray-900'}`}>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 md:gap-6 items-stretch pt-5 md:pt-6" onMouseLeave={() => setHot('')}>
        {tiers.map((t) => {
          const pro = t.key === 'pro';
          const premium = t.key === 'premium';
          const free = t.key === 'free';
          const cfg = free ? basic : plans[t.key];
          const price = free ? basicPrice(plans) : planPrice(plans, t.key);
          const b = button(t);
          const current = mode === 'upgrade' && currentTier === t.key;
          const Icon = t.icon;
          const front = hot === t.key;
          const back = !!hot && !front;
          return (
            <div key={t.key} onMouseEnter={() => setHot(t.key)} onFocus={() => setHot(t.key)} onBlur={() => setHot('')}
              className={`relative flex flex-col rounded-3xl border p-6 sm:p-8 transition-all duration-300 ease-out motion-reduce:transition-none motion-reduce:transform-none ${surface}
                ${pro ? `border-2 !border-[#D4AF37] ${isDarkMode ? '!bg-gradient-to-b from-[#1a1608] to-[#0f0f0f]' : '!bg-gradient-to-b from-[#fff8e6] via-[#fffdf7] to-white'}` : ''}
                ${premium ? (isDarkMode ? '!border-[#D4AF37]/50 !bg-gradient-to-b from-[#141414] to-[#0b0b0b]' : '!border-[#D4AF37]/60 !bg-gradient-to-b from-[#faf7ef] to-white') : ''}
                ${front ? 'md:-translate-y-3 md:scale-[1.04] z-10 shadow-[0_30px_70px_-25px_rgba(212,175,55,0.75)]' : back ? 'md:scale-[0.96] md:opacity-75 shadow-sm' : pro ? 'shadow-[0_0_45px_-15px_rgba(212,175,55,0.6)]' : 'shadow-sm'}`}>
              {t.badge && (
                <span className={`absolute -top-4 left-1/2 -translate-x-1/2 whitespace-nowrap inline-flex items-center gap-1.5 px-5 py-1.5 rounded-full text-xs sm:text-sm font-bold uppercase tracking-wider shadow-lg ${pro ? 'bg-gradient-to-b from-[#E9CB6B] via-[#D4AF37] to-[#B8921F] text-black' : 'bg-black text-[#D4AF37] border border-[#D4AF37]/70'}`}>
                  {premium ? <Gem size={15} /> : <Rocket size={15} />}{t.badge}
                </span>
              )}
              <p className={`mt-1 flex items-center justify-center gap-2 text-xl sm:text-2xl font-bold uppercase tracking-[0.14em] ${pro || premium ? 'text-[#D4AF37]' : ''}`}><Icon size={22} />{t.name}{current && <span className="ml-1 normal-case tracking-normal text-[10px] px-2 py-0.5 rounded-full bg-green-600 text-white">{T.current}</span>}</p>
              <p className={`text-sm mt-1 text-center ${muted}`}>{t.blurb}</p>

              {/* price block: the same height on all three cards from md up, so the feature lists line up */}
              <div className="mt-4 md:min-h-[6.5rem] text-center">
                {cfg && cfg.discount > 0 && (
                  <p className="flex items-center justify-center gap-2">
                    <span className={`text-base line-through ${muted}`}>{formatPrice(cfg.price)}</span>
                    <span className="px-2 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-bold">{fill(T.off, cfg.discount, lang)}</span>
                  </p>
                )}
                <p className="mt-1 text-4xl sm:text-5xl font-extrabold tracking-tight">{formatPrice(price)}</p>
                {!free && <p className={`text-xs mt-1 ${muted}`}>{periodText(cfg.days, lang)}</p>}
                {cfg.discount > 0 && labelOf(cfg) && (
                  <p className="mt-2"><span className="inline-block px-3 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-[#D4AF37]/15 text-[#B8921F] border border-[#D4AF37]/40">{labelOf(cfg)}</span></p>
                )}
                {free && !(cfg.discount > 0) && price === 0 && <p className={`text-xs mt-1 ${muted}`}>{T.forever}</p>}
                {cfg.discount > 0 && endsOf(cfg) && (() => {
                  const e = endsOf(cfg);
                  return (
                    // one wide red line: "34 days left · Offer ends 15 Jan 2027" (Evan, 12 Dec 2026)
                    <div className={`mt-3 w-full rounded-xl border px-3 py-2 ${isDarkMode ? 'border-red-500/50 bg-red-500/10' : 'border-red-300 bg-red-50'}`}>
                      <p className={`flex flex-wrap items-center justify-center gap-x-1.5 text-[13px] sm:text-sm font-bold leading-snug ${isDarkMode ? 'text-red-400' : 'text-red-600'}`}>
                        <Hourglass size={15} className={`shrink-0 ${e.urgent ? 'motion-safe:animate-pulse' : ''}`} />
                        <span className="whitespace-nowrap">{e.left}</span>
                        <span aria-hidden="true">·</span>
                        <span className="whitespace-nowrap font-semibold">{e.date}</span>
                      </p>
                    </div>
                  );
                })()}
              </div>

              <ul className={`mt-4 pt-5 border-t space-y-3.5 text-sm sm:text-[15px] ${line}`}>
                {(premium && !allPremium && PREMIUM_SHOWN > 1 ? t.features.slice(0, PREMIUM_SHOWN) : t.features).map((f) => (
                  <li key={f} className="flex items-start gap-2.5">
                    <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-gradient-to-b from-[#E9CB6B] to-[#B8921F] text-black shadow-sm"><Check size={13} strokeWidth={3} /></span>
                    <span>{f}</span>
                  </li>
                ))}
                {(t.soon || []).map((f) => (
                  <li key={f} className={`flex items-start gap-2.5 ${muted} opacity-70`}>
                    <Clock size={16} className="shrink-0 mt-0.5" />
                    <span>{f} <span className="ml-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border border-current">{T.soon}</span></span>
                  </li>
                ))}
              </ul>
              {premium && PREMIUM_SHOWN > 1 && t.features.length > PREMIUM_SHOWN && (
                <button type="button" onClick={() => setAllPremium((v) => !v)} aria-expanded={allPremium}
                  className={`mt-4 self-start text-sm font-bold ${isDarkMode ? 'text-[#E9CB6B]' : 'text-[#9A7A16]'} hover:underline`}>
                  {allPremium ? T.lessFeat : fill(T.moreFeat, t.features.length - PREMIUM_SHOWN, lang)}
                </button>
              )}

              <div className="mt-auto pt-7">
              <button type="button" disabled={b.disabled || !!busy} onClick={() => onChoose && onChoose(t.key)}
                className={`w-full py-3.5 rounded-full text-sm font-bold uppercase tracking-widest transition active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed ${pro ? 'bg-gradient-to-b from-[#E9CB6B] via-[#D4AF37] to-[#B8921F] text-black shadow-[0_10px_25px_-10px_rgba(212,175,55,0.9)] hover:brightness-105' : premium ? 'bg-black text-[#D4AF37] border border-[#D4AF37] shadow-[0_10px_25px_-12px_rgba(0,0,0,0.8)] hover:bg-[#D4AF37] hover:text-black' : `border-2 ${isDarkMode ? 'border-gray-600 text-white hover:border-[#D4AF37]' : 'border-gray-300 text-gray-900 hover:border-[#D4AF37]'}`}`}>
                {busy === t.key ? 'Opening...' : b.label}
              </button>
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap justify-center gap-2 sm:gap-3">
        {T.pills.map((p) => (
          <span key={p} className={`px-4 py-2 rounded-full border text-xs ${isDarkMode ? 'border-gray-800 text-gray-300 bg-[#121212]' : 'border-gray-200 text-gray-600 bg-white'}`}>{p}</span>
        ))}
      </div>
    </div>
  );
}
