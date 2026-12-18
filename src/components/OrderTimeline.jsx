import React from 'react';
import { Check } from 'lucide-react';

const STEPS = ['Pending', 'Processing', 'Shipped', 'Delivered'];
const STEP_BN = { Pending: 'অর্ডার গ্রহণ', Processing: 'প্রসেসিং', Shipped: 'শিপড', Delivered: 'ডেলিভার্ড' };

// Pending → Processing → Shipped → Delivered (My Orders)
export default function OrderTimeline({ status, isDarkMode }) {
  if (status === 'Cancelled') {
    return <p className="text-sm font-bold text-red-500 bg-red-500/10 border border-red-500/30 rounded px-3 py-2">Order cancelled (অর্ডার বাতিল হয়েছে)</p>;
  }
  const at = Math.max(0, STEPS.indexOf(status));
  return (
    <div className="flex items-start">
      {STEPS.map((st, i) => (
        <div key={st} className="flex-1 flex flex-col items-center relative">
          {i > 0 && <div className={`absolute top-3.5 right-1/2 w-full h-0.5 ${i <= at ? 'bg-green-500' : (isDarkMode ? 'bg-gray-700' : 'bg-gray-300')}`} />}
          <div className={`relative z-10 w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${i <= at ? 'bg-green-500 text-white' : (isDarkMode ? 'bg-gray-700 text-gray-400' : 'bg-gray-300 text-gray-600')}`}>
            {i <= at ? <Check size={14} /> : i + 1}
          </div>
          <p className={`mt-1.5 text-[11px] font-semibold text-center ${i <= at ? '' : 'text-gray-500'}`}>{st}</p>
          <p className="text-[10px] text-gray-500 text-center">{STEP_BN[st]}</p>
        </div>
      ))}
    </div>
  );
}
