import React from 'react';

// Admin limit choice (Evan 17 Dec 2026): "No limit" + fixed numbers, e.g. Hanger rails No limit / 50 / 100,
// Shoes wheel No limit / 25 / 50, Character looks No limit / 25. value = Infinity (no limit) or a number.
export default function LimitPicker({ options, value, onPick, busy = false, isDarkMode = false }) {
  const cur = Number.isFinite(value) ? value : 0;
  return (
    <span className="ml-auto inline-flex items-center gap-1.5 text-xs">
      <span className="font-semibold text-gray-500 mr-1">Limit</span>
      {[0, ...options].map((n) => (
        <button key={n} type="button" disabled={busy || n === cur} onClick={() => onPick(n)}
          className={`rounded-lg border px-3 py-1.5 font-bold transition-all duration-150 active:scale-95 ${n === cur
            ? 'bg-[#D4AF37] text-black border-[#D4AF37] cursor-default'
            : isDarkMode ? 'border-gray-700 text-gray-300 hover:border-[#D4AF37] hover:text-[#D4AF37]' : 'border-gray-300 text-gray-700 hover:border-[#D4AF37] hover:text-[#8a6d12]'} disabled:opacity-100`}>
          {n === 0 ? 'No limit' : n}
        </button>
      ))}
    </span>
  );
}
