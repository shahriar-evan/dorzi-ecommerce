import React, { useEffect, useState } from 'react';
import PlanCards from './PlanCards';
import { PlanCompare, PlanFaq } from './PlanCompareFaq';
import { PLAN_TEXT, BN_FONT } from '../data/planText';
import { watchPlans } from '../storeSettings';
import { normalizePlans } from '../data/priceCheck';
import { BookOpen } from 'lucide-react';

// The step-by-step seller guide (EN + বাংলা, with screenshots), served from public/seller-guide.pdf
export const SELLER_GUIDE_URL = '/seller-guide.pdf';

// The seller plan page (Free / Pro / Premium cards, Compare Plans, FAQ) with the EN / Bangla toggle.
// Public: "Start selling" opens it without a login; choosing a plan asks for Google sign-in (App) and then opens the
// application form. SellerDashboard shows the same page to a signed-in customer who has not applied yet.
export default function SellPricing({ formatPrice, isDarkMode, onChoose, busy = '', signedIn = false }) {
  // language: English first; the EN / বাংলা switch is remembered on this device
  const [lang, setLangState] = useState(() => {
    try { const v = localStorage.getItem('dorzi_plan_lang'); if (v === 'en' || v === 'bn') return v; } catch (e) { /* no storage */ }
    return 'en';
  });
  const setLang = (v) => { setLangState(v); try { localStorage.setItem('dorzi_plan_lang', v); } catch (e) { /* no storage */ } };
  const [plans, setPlans] = useState(() => normalizePlans(null));
  useEffect(() => watchPlans(setPlans), []);
  const T = PLAN_TEXT[lang];

  return (
    <div className="space-y-12" lang={lang} style={lang === 'bn' ? { fontFamily: BN_FONT, lineHeight: 1.7 } : undefined}>
      <div className="flex justify-end">
        <div className={`inline-flex rounded-full border p-0.5 text-xs font-semibold ${isDarkMode ? 'border-gray-700' : 'border-gray-300'}`} role="group" aria-label="Language">
          {[['en', 'EN'], ['bn', 'বাংলা']].map(([k, l]) => (
            <button key={k} type="button" aria-pressed={lang === k} onClick={() => setLang(k)} className={`px-3 py-1 rounded-full transition ${lang === k ? 'bg-[#D4AF37] text-black' : 'text-gray-500'}`}>{l}</button>
          ))}
        </div>
      </div>
      <div className="text-center -mt-8">
        <h3 className="text-2xl sm:text-3xl font-bold">{T.heading} <span className="text-[#D4AF37]">{T.headingBrand}</span>{T.headingEnd}</h3>
        <p className="text-sm text-gray-500 mt-2">{T.subtitle}</p>
        <a href={SELLER_GUIDE_URL} target="_blank" rel="noopener noreferrer"
          className={`mt-4 inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold transition hover:border-[#D4AF37] hover:text-[#B8921F] ${isDarkMode ? 'border-gray-700 text-gray-200' : 'border-gray-300 text-gray-700'}`}>
          <BookOpen size={15} className="text-[#D4AF37]" />{lang === 'bn' ? 'কীভাবে শুরু করবেন? সেলার গাইড (PDF)' : 'How to start? Seller guide (PDF)'}
        </a>
      </div>
      <PlanCards plans={plans} formatPrice={formatPrice} isDarkMode={isDarkMode} mode="apply" onChoose={onChoose} busy={busy} lang={lang} signedIn={signedIn} />
      <PlanCompare lang={lang} isDarkMode={isDarkMode} freeLimit={plans.freeLimit} freeCategoryLimit={plans.freeCategoryLimit} shopLimits={plans.shopLimits} />
      <PlanFaq lang={lang} isDarkMode={isDarkMode} />
    </div>
  );
}
