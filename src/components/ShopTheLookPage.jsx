import React, { useState } from 'react';
import ShopTheLookAdmin from './ShopTheLookAdmin';
import ShopHangerAdmin from './ShopHangerAdmin';

// Admin → Shop the Look: two tabs, Character Look (models wearing the products) and Hanger Look (the hanging rails)
export default function ShopTheLookPage(props) {
  const [tab, setTab] = useState('character');
  const btn = (key, label) => (
    <button type="button" onClick={() => setTab(key)}
      className={`px-5 py-2.5 rounded-full text-xs font-bold uppercase tracking-wide border ${tab === key ? 'bg-[#D4AF37] text-black border-[#D4AF37]'
        : props.isDarkMode ? 'border-gray-700 text-gray-300' : 'border-gray-300 text-gray-700 bg-white'}`}>{label}</button>
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">{btn('character', 'Character Look')}{btn('hanger', 'Hanger Look')}</div>
      {tab === 'character' ? <ShopTheLookAdmin {...props} /> : <ShopHangerAdmin {...props} />}
    </div>
  );
}
