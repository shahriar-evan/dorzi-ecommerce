import React from 'react';
import DorziMark from './DorziMark';

export default function Footer({ shopBrand = null, onStartSelling, sellLabel = 'Start your own business', navHas = () => true, isDarkMode, setCurrentView, setSelectedCategory, customerUser, onSignIn, goAccount, bottomOnly = false }) {
  // bottomOnly: just the © line (landing pages, Evan 18 Dec 2026)
  return (
    <>
      <footer className={`border-t ${bottomOnly ? 'pt-0 pb-8' : 'pt-12 sm:pt-16 pb-12'} mt-auto ${isDarkMode ? 'bg-[#121212] border-gray-800 text-gray-300' : 'bg-white border-gray-200 text-gray-700'}`}>
        {!bottomOnly && <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-[1.3fr_1fr_1fr_1fr] gap-8 sm:gap-10 text-xs">
          <div className="space-y-4">
            {/* logo + name: centered on a phone (one column), left from 640px (grid columns) */}
            <div className="flex items-center justify-center sm:justify-start gap-1.5">
              {shopBrand && shopBrand.logo ? (
                <>
                  {/* a shop with its own logo: its logo + name, no Dorzi mark */}
                  <img src={shopBrand.logo} alt="" className="h-14 w-14 rounded object-cover border border-gray-300/40 shrink-0" />
                  <span className="ml-2 text-2xl font-serif font-bold truncate" style={{ color: shopBrand.color }}>{shopBrand.name}</span>
                </>
              ) : (
                <>
                  <DorziMark dark={isDarkMode} title="Dorzi logo" className="h-16 w-auto shrink-0" />
                  {/* Bangla name next to the logo, in the normal font */}
                  <span className={`flex items-center gap-2 whitespace-nowrap leading-none ${isDarkMode ? 'text-[#D4AF37]' : 'text-black'}`}>
                    <span className="text-[44px] font-black leading-none" aria-hidden="true">&middot;</span>
                    <span className="text-[34px] font-normal" lang="bn">দর্জি</span>
                  </span>
                </>
              )}
            </div>
            <p className="leading-relaxed">
              Dorzi offers stylish, comfortable, and affordable clothing made for everyday wear. Discover premium fabrics, modern designs, and perfect fits.
            </p>
            <p className={`font-semibold ${isDarkMode ? 'text-[#D4AF37]' : 'text-black'}`}>Domain: www.dorzi.store</p>
          </div>

          <div>
            <h4 className={`font-bold uppercase tracking-wider mb-3 sm:mb-4 ${isDarkMode ? 'text-white' : 'text-black'}`}>Customer Care</h4>
            <ul className="space-y-2">
              <li><button onClick={() => setCurrentView('shop')} className="hover:text-[#D4AF37]">Shop Collection</button></li>
              <li><a href="mailto:contactdorzifashion@gmail.com" className="hover:text-[#D4AF37]">24/7 Support: contactdorzifashion@gmail.com</a></li>
              <li><a href="https://www.facebook.com/dorziclothing" target="_blank" rel="noopener noreferrer" className="hover:text-[#D4AF37]">Facebook: www.facebook.com/dorziclothing</a></li>
              <li><a href="https://www.instagram.com/dorzi_fashion" target="_blank" rel="noopener noreferrer" className="hover:text-[#D4AF37]">Instagram: @dorzi_fashion</a></li>
              <li><a href="https://www.tiktok.com/@dorzi.fashion" target="_blank" rel="noopener noreferrer" className="hover:text-[#D4AF37]">TikTok: tiktok.com/@dorzi.fashion</a></li>
              <li><button onClick={() => setCurrentView('tracking')} className="hover:text-[#D4AF37]">Order Tracking</button></li>
              {onStartSelling && <li><button onClick={onStartSelling} className="hover:text-[#D4AF37]">{sellLabel}</button></li>}
              <li><button onClick={() => setCurrentView('privacy')} className="hover:text-[#D4AF37]">Privacy Policy</button></li>
              <li><button onClick={() => setCurrentView('terms')} className="hover:text-[#D4AF37]">Terms &amp; Conditions</button></li>
              <li><button onClick={() => setCurrentView('refund')} className="hover:text-[#D4AF37]">Return &amp; Refund Policy</button></li>
              <li><button onClick={() => (customerUser ? (goAccount && goAccount('settings')) : (onSignIn && onSignIn()))} className="text-[#D4AF37] font-semibold hover:underline">{customerUser ? 'Manage offer emails' : 'Get offers by email (sign in with Google)'}</button></li>
            </ul>
          </div>

          <div>
            <h4 className={`font-bold uppercase tracking-wider mb-3 sm:mb-4 ${isDarkMode ? 'text-white' : 'text-black'}`}>Categories</h4>
            <ul className="space-y-2">
              {navHas('Men') && <li><button onClick={() => { setSelectedCategory("Men"); setCurrentView('shop'); }} className="hover:text-[#D4AF37]">Men's Collection</button></li>}
              {navHas('Women') && <li><button onClick={() => { setSelectedCategory("Women"); setCurrentView('shop'); }} className="hover:text-[#D4AF37]">Women's &amp; Girls' Fashion</button></li>}
              {navHas('Winter') && <li><button onClick={() => { setSelectedCategory("Winter"); setCurrentView('shop'); }} className="hover:text-[#D4AF37]">Winter Collection</button></li>}
              {navHas('Shoes') && <li><button onClick={() => { setSelectedCategory("Shoes"); setCurrentView('shop'); }} className="hover:text-[#D4AF37]">Shoes</button></li>}
              {navHas('Wallets') && <li><button onClick={() => { setSelectedCategory("Wallets"); setCurrentView('shop'); }} className="hover:text-[#D4AF37]">Wallets</button></li>}
              {navHas('Watches') && <li><button onClick={() => { setSelectedCategory("Watches"); setCurrentView('shop'); }} className="hover:text-[#D4AF37]">Watches</button></li>}
            </ul>
          </div>

          <div>
            <h4 className={`font-bold uppercase tracking-wider mb-3 sm:mb-4 ${isDarkMode ? 'text-white' : 'text-black'}`}>Secure Shopping</h4>
            <p className="leading-relaxed mb-4">
              All transactions and customer details are encrypted and securely handled.
            </p>
          </div>
        </div>}

        <div className={`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 text-center text-gray-500 text-[11px] ${bottomOnly ? '' : 'mt-10 sm:mt-12 border-t'}`}>
          &copy; 2026 Dorzi &middot; দর্জি &bull; www.dorzi.store. All rights reserved.
        <span className="block mt-1 text-[10px] text-gray-400">Online payments empowered by Xeronce Pvt. Ltd.</span>
          {/* the team's way in (also dorzi.store/Admin); kept small on purpose */}
          <button type="button" onClick={() => setCurrentView('admin')} className="block mx-auto mt-2 text-[10px] text-gray-400 hover:text-gray-500 hover:underline">Team login</button>
        </div>
      </footer>
    </>
  );
}
