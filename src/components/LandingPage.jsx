// Landing page (Evan 17 Dec 2026): one product on its own page for ads, dorzi.store/offer/<slug> or
// dorzi.store/<shop link>/offer/<slug> (src/landingPages.js). Page text in English, the order box in Bangla, numbers in
// English digits. "Order" puts the product in the cart at the page's price and opens the normal checkout with the name,
// phone and address filled in (payment and delivery as always). The payment server checks the price again.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Truck, ShieldCheck, Wallet, Phone, Check, ChevronDown, Minus, Plus, Clock } from 'lucide-react';
import Img from './Img';
import AnnouncementBar from './AnnouncementBar';
import DorziMark from './DorziMark';
import SearchSelect from './SearchSelect';
import { DISTRICT_BN, DISTRICT_OLD } from '../data/bdDistrictBn';
import { totalStock, productColors, imageFor, stockFor, stockForColor, hasSizeStock, sizeFree } from '../data/catalog';
import { deliveryFee, deliveryAreaFor, WHATSAPP_NUMBER, ONLINE_PAY_ON, PAY_PROVIDER, CARD_PAY_ON, MFS_LABEL, manualBkash } from '../data/shopConfig';
import { cardAllowed, cardFeeFor, CARD_FEE_PCT } from '../data/cardFee';
import { LANDING_ACCENTS, landingOfferOn } from '../landingPages';

const taka = (n) => `৳${Math.round(n).toLocaleString('en-IN')}`;
const parseList = (v) => { if (Array.isArray(v)) return v; try { const j = JSON.parse(v || '[]'); return Array.isArray(j) ? j : []; } catch { return []; } };
const parseMap = (v) => { if (v && typeof v === 'object') return v; try { return JSON.parse(v || '{}') || {}; } catch { return {}; } };

// "Why buy" lines from the product description (✓ / • / - lines) when the page has none of its own
export const pointsFromDescription = (d) => String(d || '').split('\n').map((x) => x.trim())
  .filter((x) => /^[✓✔•\-*]/.test(x)).map((x) => x.replace(/^[✓✔•\-*]\s*/, '').slice(0, 80)).filter(Boolean).slice(0, 6);

// the price on the page: the offer while it runs (a shop: never under the Dorzi price), else the normal price
export function landingPrice(landing, product, now = Date.now()) {
  const shop = !!(landing && landing.shop);
  const normal = Number(product.price) || 0;
  const base = shop ? Number(product.basePrice) || normal : normal;
  if (!landingOfferOn(landing, now)) return { price: normal, basePrice: base, offer: false };
  const offer = Number(landing.offerPrice);
  return shop ? { price: Math.max(base, offer), basePrice: base, offer: true } : { price: offer, basePrice: offer, offer: true };
}

function useCountdown(endsAt) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!endsAt) return undefined; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [endsAt]);
  const left = Math.max(0, endsAt - now);
  const d = Math.floor(left / 86400000); const h = Math.floor((left % 86400000) / 3600000); const m = Math.floor((left % 3600000) / 60000); const s = Math.floor((left % 60000) / 1000);
  return { left, parts: [...(d ? [`${d}d`] : []), ...[h, m, s].map((x) => String(x).padStart(2, '0'))] };
}

function Logo({ shopBrand }) {
  if (shopBrand && shopBrand.logo) return <span className="flex items-center gap-2"><img src={shopBrand.logo} alt="" className="h-9 w-9 rounded-full object-cover" /><span className="font-bold">{shopBrand.name}</span></span>;
  if (shopBrand) return <span className="font-extrabold text-lg">{shopBrand.name}</span>;
  return <DorziMark className="h-8" />;
}

export default function LandingPage({ siteChrome = false, loading, landing, product, shopBrand, storeSettings = {}, onOrder, onHome, more = [], onOpenProduct }) {
  const p = product;
  const A = LANDING_ACCENTS[landing && landing.accent] || LANDING_ACCENTS.gold;
  const [now] = useState(Date.now());
  const pr = p && landing ? landingPrice(landing, p, now) : null;
  const endsAt = pr && pr.offer && Number(landing.endsAt) ? Number(landing.endsAt) : 0;
  const { left, parts } = useCountdown(endsAt);
  const [color, setColor] = useState('');
  const [size, setSize] = useState('');
  const [qty, setQty] = useState(1);
  const [photo, setPhoto] = useState('');
  const [form, setForm] = useState({ name: '', phone: '', address: '', district: '', upazila: '', area: '' });
  // Bangladesh districts -> thanas / upazilas -> areas, same list and rules as the checkout (Evan 17 Dec 2026)
  const [places, setPlaces] = useState([]);
  useEffect(() => {
    let alive = true;
    import('../data/bdLocations.json').then((m) => { if (alive) setPlaces(m.default || m); });
    return () => { alive = false; };
  }, []);
  const cityOptions = useMemo(() => places.map((d) => ({
    value: d.n, label: d.n, sub: DISTRICT_BN[d.n] || '', keys: [DISTRICT_BN[d.n] || '', ...(DISTRICT_OLD[d.n] || [])],
  })), [places]);
  const [err, setErr] = useState('');
  // pay right here (Evan 18 Dec 2026): Cash on Delivery (delivery charge now) or Online Payment (everything now)
  const [payMethod, setPayMethod] = useState('Cash on Delivery');
  const [agree, setAgree] = useState(false);
  const formRef = useRef(null);
  const photos = useMemo(() => {
    if (!p) return [];
    const cImgs = parseMap(p.colorImages); const cGal = parseMap(p.colorGallery);
    const col = color || productColors(p).find((c) => stockForColor(p, c) > 0) || '';
    return [...new Set([imageFor({ ...p, colorImages: cImgs }, col), ...(cGal[col] || []), ...parseList(p.images), p.image].filter((u) => typeof u === 'string' && u))];
  }, [p, color]);
  useEffect(() => { if (landing) document.title = `${landing.headline || (p && p.name) || 'Offer'} · ${shopBrand ? shopBrand.name : 'Dorzi'}`; }, [landing, p, shopBrand]);

  if (loading) return <div className="min-h-screen grid place-items-center text-gray-500">Loading…</div>;
  const soldOut = p && totalStock(p) <= 0;
  if (!landing || landing.active === false || !p || soldOut) {
    return (
      <div className="min-h-screen grid place-items-center p-6 text-center bg-white text-gray-900">
        <div className="max-w-sm">
          <div className="flex justify-center mb-6"><Logo shopBrand={shopBrand} /></div>
          <h1 className="text-2xl font-extrabold">{soldOut ? 'Sold out' : 'This offer is not available'}</h1>
          <p className="text-gray-500 mt-2">{soldOut ? 'This product is sold out right now.' : 'The page was switched off or the link is wrong.'} See our other products.</p>
          <button type="button" onClick={onHome} className="mt-6 bg-[#D4AF37] text-black font-bold rounded-xl px-6 py-3">Go to the shop</button>
        </div>
      </div>
    );
  }

  const cImgs = parseMap(p.colorImages);
  const colors = productColors(p).filter((c) => stockForColor(p, c) > 0);
  const col = color || colors[0] || '';
  const big = photo && photos.includes(photo) ? photo : photos[0];
  const sizes = (p.sizes || []).filter(Boolean);
  const noSize = sizeFree(p) || !sizes.length || !hasSizeStock(p);
  const sizeLeft = (s) => (hasSizeStock(p) ? stockFor(p, s, col) : 99);
  const pickedSize = noSize ? '' : size;
  const leftNow = noSize ? (col ? stockForColor(p, col) : totalStock(p)) : pickedSize ? sizeLeft(pickedSize) : (col ? stockForColor(p, col) : totalStock(p));
  const crossed = Math.max(pr.offer ? Number(p.price) : 0, Number(p.originalPrice) || 0);
  const old = crossed > pr.price ? crossed : 0;
  const off = old ? Math.round(((old - pr.price) / old) * 100) : 0;
  const subtotal = pr.price * qty;
  const districtObj = places.find((d) => d.n === form.district);
  const upazilaObj = districtObj && districtObj.u.find((u) => u.n === form.upazila);
  const deliveryArea = deliveryAreaFor(form.district, form.upazila, !!(upazilaObj && upazilaObj.m));
  const ship = deliveryFee(deliveryArea, payMethod, subtotal, storeSettings);
  const total = subtotal + ship;
  const online = ONLINE_PAY_ON && payMethod === 'Online Payment';
  // what is paid now: Online Payment = everything, Cash on Delivery = the delivery charge (same as the checkout)
  const payNow = !ONLINE_PAY_ON ? 0 : online ? total : (deliveryArea ? ship : 0);
  const spCard = PAY_PROVIDER === 'shadhinpay';
  const showCard = ONLINE_PAY_ON && CARD_PAY_ON && (!spCard || (online && (!deliveryArea || cardAllowed(payNow))));
  const cardFee = spCard && showCard && deliveryArea ? cardFeeFor(payNow) : 0;
  const manualOn = ONLINE_PAY_ON && !!manualBkash(storeSettings);
  const points = (landing.points && landing.points.length ? landing.points : pointsFromDescription(p.description));
  const headline = landing.headline || p.name;

  const box = 'w-full border-2 border-gray-200 rounded-xl px-4 py-3 text-base outline-none focus:border-gray-500 bg-white';
  const goForm = () => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  // +8801XXXXXXXXX / 8801XXXXXXXXX / 01XXXXXXXXX all work (Evan 18 Dec 2026)
  const phoneDigits = form.phone.replace(/\D/g, '').replace(/^88(?=01)/, '');
  const submit = (e, how) => {
    if (e && e.preventDefault) e.preventDefault();
    // which button: 'bkash' | 'card' | 'any' (Place Order) | 'checkout' (Send Money: finish on the checkout page)
    const payVia = how || (e && e.nativeEvent && e.nativeEvent.submitter && e.nativeEvent.submitter.value) || 'any';
    if (!noSize && !pickedSize) { setErr('সাইজ বেছে নিন (উপরে)'); return; }
    if (form.name.trim().length < 2) { setErr('আপনার নাম লিখুন'); return; }
    if (!/^01[3-9]\d{8}$/.test(phoneDigits)) { setErr('সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX)'); return; }
    if (!form.district) { setErr('জেলা বাছাই করুন'); return; }
    if (!form.upazila) { setErr('থানা / উপজেলা বাছাই করুন'); return; }
    if (!form.area.trim()) { setErr('এলাকা / ইউনিয়ন বাছাই করুন'); return; }
    if (form.address.trim().length < 5) { setErr('বাসা / রোড / গ্রামের নাম লিখুন'); return; }
    if (payVia !== 'checkout' && !agree) { setErr('Terms & Conditions-এ টিক দিন'); return; }
    setErr('');
    onOrder({ color: col, size: pickedSize, qty, price: pr.price, basePrice: pr.basePrice, payVia, paymentMethod: ONLINE_PAY_ON ? payMethod : 'Cash on Delivery', agree: payVia !== 'checkout' && agree, form: { name: form.name.trim(), phone: phoneDigits, address: form.address.trim(), district: form.district, upazila: form.upazila, area: form.area.trim(), deliveryArea } });
  };

  const Btn = ({ children, onClick, className = '', type = 'button', value }) => (
    <button type={type} value={value} onClick={onClick} style={{ background: A.bg, color: A.text }} className={`font-bold rounded-xl shadow-lg active:scale-[.98] transition ${className}`}>{children}</button>
  );

  return (
    <div className={`${siteChrome ? 'flex-1' : 'min-h-screen'} bg-white text-gray-900 pb-24 lg:pb-0`} style={{ fontFamily: '"Hind Siliguri", "Noto Sans Bengali", system-ui, sans-serif' }}>
      {/* offer line: scrolls like Dorzi's own top line (Evan 18 Dec 2026); the countdown sits under the price */}
      <AnnouncementBar announcementText={`🔥 ${off ? `${off}% OFF` : 'Special offer'} · ${p.name} · Cash on Delivery · Home delivery all over Bangladesh`}
        support={!shopBrand} speed={storeSettings.bannerSpeed} isDarkMode={false} />

      {/* top: the shop's logo (when the page is shown without the site's own header) */}
      {!siteChrome && <header className="flex items-center justify-between px-4 sm:px-8 py-3 border-b">
        <button type="button" onClick={onHome} aria-label="Shop home"><Logo shopBrand={shopBrand} /></button>
        <a href={`https://wa.me/${WHATSAPP_NUMBER}`} target="_blank" rel="noreferrer" className="text-sm font-semibold text-green-700 flex items-center gap-1"><Phone size={15} /> WhatsApp</a>
      </header>}

      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 lg:pt-10 grid lg:grid-cols-2 gap-8 lg:gap-12">
        <div>
          <div className="relative rounded-2xl overflow-hidden bg-gray-50 aspect-[4/5] lg:aspect-auto lg:h-[clamp(560px,calc(100vh-190px),760px)]">
            {/* whole photo, never cut (tall photos too): the same photo blurred fills the sides (Evan 18 Dec 2026) */}
            <Img src={big} w={640} alt="" aria-hidden="true" className="absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-60" />
            <Img src={big} w={640} alt={p.name} className="relative w-full h-full object-contain" />
            {off > 0 && <span style={{ background: A.bg, color: A.text }} className="absolute top-3 left-3 text-sm font-bold rounded-full px-3 py-1">-{off}%</span>}
          </div>
          {photos.length > 1 && (
            <div className="flex gap-2 mt-3 overflow-x-auto pb-1">
              {photos.slice(0, 8).map((u) => (
                <button key={u} type="button" onClick={() => setPhoto(u)} className={`shrink-0 w-16 h-20 rounded-lg overflow-hidden border-2 ${u === big ? '' : 'border-transparent opacity-70'}`} style={u === big ? { borderColor: A.bg } : {}}>
                  <Img src={u} w={80} alt="" className="w-full h-full object-cover" onError={(e) => { e.currentTarget.parentElement.style.display = 'none'; }} />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col">
          <span style={{ background: A.soft }} className="self-start text-xs font-bold rounded-full px-3 py-1 mb-3">🔥 {pr.offer ? "Today's offer" : 'Best seller'}</span>
          <h1 className="text-3xl sm:text-4xl font-extrabold leading-tight">{headline}</h1>
          {landing.sub && <p className="text-gray-600 mt-3 text-base leading-relaxed">{landing.sub}</p>}
          {headline !== p.name && <p className="mt-4 font-semibold text-gray-800">{p.name}</p>}

          <div className="flex items-end gap-3 mt-4 flex-wrap">
            <span className="text-4xl font-extrabold">{taka(pr.price)}</span>
            {old > 0 && <span className="text-xl text-gray-400 line-through mb-1">{taka(old)}</span>}
            {old > 0 && <span className="mb-1.5 text-sm font-bold text-green-700">Save {taka(old - pr.price)}</span>}
          </div>
          {endsAt > 0 && left > 0 && (
            <p className="mt-3 flex items-center gap-2 flex-wrap text-sm font-semibold text-red-600">
              <Clock size={16} /> Offer ends in
              <span className="inline-flex gap-1 font-mono">{parts.map((x, i) => <span key={i} className="bg-black/85 text-white rounded px-1.5 py-0.5 text-xs">{x}</span>)}</span>
            </p>
          )}
          {leftNow > 0 && leftNow <= 10 && <p className="text-red-600 text-sm font-semibold mt-2">⚡ Only {leftNow} left!</p>}

          {colors.length > 1 && (
            <div className="mt-5">
              <p className="text-sm font-semibold mb-2">Colour: <span className="font-normal">{col}</span></p>
              <div className="flex gap-2 flex-wrap">
                {colors.map((c) => (
                  <button key={c} type="button" onClick={() => { setColor(c); setPhoto(''); setSize(''); }} className={`w-14 h-16 rounded-lg overflow-hidden border-2 ${c === col ? '' : 'border-gray-200'}`} style={c === col ? { borderColor: A.bg } : {}} title={c}>
                    <Img src={imageFor({ ...p, colorImages: cImgs }, c)} w={64} alt={c} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {!noSize && (
            <div className="mt-5">
              <p className="text-sm font-semibold mb-2">Size</p>
              <div className="flex gap-2 flex-wrap">
                {sizes.map((s) => {
                  const n = sizeLeft(s);
                  return (
                    <button key={s} type="button" disabled={n <= 0} onClick={() => { setSize(s); setQty((q) => Math.min(q, Math.max(1, n))); }}
                      className={`min-w-12 px-3 py-2 rounded-lg border-2 text-sm font-semibold disabled:opacity-30 disabled:line-through ${s === pickedSize ? '' : 'border-gray-200'}`}
                      style={s === pickedSize ? { borderColor: A.bg, background: A.soft } : {}}>{s}</button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="mt-5 flex items-center gap-3">
            <div className="flex items-center border-2 border-gray-200 rounded-lg">
              <button type="button" className="p-2.5" aria-label="Less" onClick={() => setQty((q) => Math.max(1, q - 1))}><Minus size={16} /></button>
              <span className="w-8 text-center font-bold">{qty}</span>
              <button type="button" className="p-2.5" aria-label="More" onClick={() => setQty((q) => Math.max(1, Math.min(5, leftNow, q + 1)))}><Plus size={16} /></button>
            </div>
            <Btn onClick={goForm} className="flex-1 py-3.5 text-lg">Order now</Btn>
          </div>

          <div className="grid grid-cols-3 gap-2 mt-6 text-center text-xs">
            {[[Truck, 'Home delivery all over Bangladesh'], [Wallet, 'Cash on Delivery'], [ShieldCheck, 'Exactly like the photos']].map(([I, t]) => (
              <div key={t} style={{ background: A.soft }} className="rounded-xl py-3 px-1 flex flex-col items-center gap-1.5"><I size={20} /><span className="font-semibold leading-tight">{t}</span></div>
            ))}
          </div>

          {/* two more products, small, in the space under the boxes (laptop only; Evan 18 Dec 2026) */}
          {more.length > 0 && onOpenProduct && (
            <div className="hidden lg:block mt-6">
              <p className="text-sm font-bold mb-2">You may also like</p>
              <div className="grid grid-cols-2 gap-3">
                {more.slice(0, 2).map((m) => {
                  const was = Number(m.originalPrice) > Number(m.price) ? Number(m.originalPrice) : 0;
                  return (
                    <button key={m.id} type="button" onClick={() => onOpenProduct(m)} className="text-left rounded-xl border border-gray-200 p-2 hover:border-gray-400 hover:shadow-md transition">
                      <span className="block aspect-[4/3] rounded-lg overflow-hidden bg-gray-50"><Img src={m.image} w={320} alt={m.name} className="w-full h-full object-cover object-top" /></span>
                      <span className="block px-1 pt-2 pb-1">
                        <span className="block text-sm font-semibold leading-snug truncate">{m.name}</span>
                        <span className="block mt-1 font-extrabold">{taka(Number(m.price))}{was > 0 && <span className="ml-1.5 text-xs font-normal text-gray-400 line-through">{taka(was)}</span>}</span>
                        <span style={{ color: A.text, background: A.bg }} className="inline-block mt-1.5 text-[11px] font-bold rounded-full px-2.5 py-0.5">View</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>

      {points.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-12">
          <h2 className="text-2xl font-extrabold mb-4">Why buy?</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            {points.map((t) => (
              <div key={t} className="flex items-start gap-3 rounded-xl border p-4"><span style={{ background: A.bg, color: A.text }} className="rounded-full p-1 shrink-0"><Check size={14} /></span><span className="font-medium">{t}</span></div>
            ))}
          </div>
        </section>
      )}

      {photos.length > 1 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-12">
          <h2 className="text-2xl font-extrabold mb-4">More photos</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {photos.slice(0, 8).map((u) => <div key={u} className="rounded-xl overflow-hidden bg-gray-50 aspect-[4/5]"><Img src={u} w={320} alt="" loading="lazy" className="w-full h-full object-cover" onError={(e) => { e.currentTarget.parentElement.style.display = 'none'; }} /></div>)}
          </div>
        </section>
      )}

      {/* the order box (Bangla) */}
      <section ref={formRef} className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-12 scroll-mt-4">
        <div style={{ borderColor: A.bg }} className="rounded-2xl border-2 p-5 sm:p-8 grid lg:grid-cols-[1.2fr_1fr] gap-8">
          <form onSubmit={submit} noValidate className="space-y-3">
            <h2 className="text-2xl font-extrabold">অর্ডার করতে নিচের তথ্য দিন</h2>
            <p className="text-sm text-gray-500"><span className="text-red-500">*</span> চিহ্ন দেওয়া ঘরগুলো অবশ্যই পূরণ করতে হবে।</p>
            {[['name', 'আপনার নাম', 'আপনার নাম লিখুন', 'text', 'name'], ['phone', 'মোবাইল নম্বর', '01XXXXXXXXX', 'tel', 'tel']].map(([k, l, ph, t, ac]) => (
              <label key={k} className="block">
                <span className="block text-sm font-semibold mb-1">{l} <span className="text-red-500">*</span></span>
                <input required type={t} autoComplete={ac} value={form[k]} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))} placeholder={ph} className={box} />
              </label>
            ))}
            <div className="grid gap-3">
              <div>
                <span className="block text-sm font-semibold mb-1">জেলা <span className="text-red-500">*</span></span>
                <SearchSelect required className={box} value={form.district}
                  onChange={(v) => setForm((f) => ({ ...f, district: v, upazila: '', area: '' }))}
                  options={cityOptions} disabled={!places.length} placeholder={places.length ? 'জেলা বাছাই করুন' : 'Loading...'}
                  searchPlaceholder="জেলার নাম লিখুন (Dhaka / ঢাকা)" emptyText="কোনো জেলা পাওয়া যায়নি" />
              </div>
              <label className="block">
                <span className="block text-sm font-semibold mb-1">থানা / উপজেলা <span className="text-red-500">*</span></span>
                <select required disabled={!districtObj} value={form.upazila} onChange={(e) => setForm((f) => ({ ...f, upazila: e.target.value, area: '' }))} className={`${box} disabled:opacity-60`}>
                  <option value="">{districtObj ? 'থানা বাছাই করুন' : 'আগে জেলা বাছাই করুন'}</option>
                  {districtObj && districtObj.u.map((u) => <option key={u.n} value={u.n}>{u.n}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="block text-sm font-semibold mb-1">এলাকা / ইউনিয়ন <span className="text-red-500">*</span></span>
                {upazilaObj && upazilaObj.a.length === 0 ? (
                  <input required type="text" maxLength={60} value={form.area} onChange={(e) => setForm((f) => ({ ...f, area: e.target.value }))} placeholder="এলাকার নাম লিখুন" className={box} />
                ) : (
                  <select required disabled={!upazilaObj} value={form.area} onChange={(e) => setForm((f) => ({ ...f, area: e.target.value }))} className={`${box} disabled:opacity-60`}>
                    <option value="">{upazilaObj ? 'এলাকা বাছাই করুন' : 'আগে থানা বাছাই করুন'}</option>
                    {upazilaObj && upazilaObj.a.map((x, i) => <option key={x[0] + i} value={x[0]}>{x[0]}{x[1] ? ` (PO: ${x[1]})` : ''}</option>)}
                  </select>
                )}
              </label>
            </div>
            <label className="block">
              <span className="block text-sm font-semibold mb-1">বাসা / রোড / গ্রাম <span className="text-red-500">*</span></span>
              <textarea required rows={2} maxLength={250} autoComplete="street-address" value={form.address} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} placeholder="বাসা নম্বর, রোড নম্বর, গ্রাম, কাছের পরিচিত জায়গা" className={box} />
            </label>
            {err && <p className="text-red-600 text-sm font-semibold">{err}</p>}
            {ONLINE_PAY_ON && (
              <div className="pt-1">
                <span className="block text-sm font-semibold mb-1">পেমেন্ট পদ্ধতি <span className="text-red-500">*</span></span>
                <div className="grid sm:grid-cols-2 gap-2">
                  {[['Cash on Delivery', 'ক্যাশ অন ডেলিভারি', 'ডেলিভারি চার্জ এখন, বাকি টাকা পণ্য হাতে পেয়ে'], ['Online Payment', 'অনলাইন পেমেন্ট', 'পুরো টাকা এখনই']].map(([m, t, d]) => (
                    <label key={m} className={`flex items-start gap-2 rounded-xl border-2 p-3 cursor-pointer ${payMethod === m ? '' : 'border-gray-200'}`} style={payMethod === m ? { borderColor: A.bg, background: A.soft } : {}}>
                      <input type="radio" name="lpPay" checked={payMethod === m} onChange={() => setPayMethod(m)} className="mt-1 accent-[#D4AF37]" />
                      <span className="text-sm leading-tight"><span className="block font-bold">{t}</span><span className="text-xs text-gray-600">{d}</span></span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            <label className="flex items-start gap-2 text-xs cursor-pointer">
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 accent-[#D4AF37]" />
              <span>আমি <a href="/?view=terms" target="_blank" rel="noreferrer" className="font-bold underline">Terms &amp; Conditions</a>, <a href="/?view=privacy" target="_blank" rel="noreferrer" className="font-bold underline">Privacy Policy</a> ও <a href="/?view=refund" target="_blank" rel="noreferrer" className="font-bold underline">Return &amp; Refund Policy</a> মেনে নিচ্ছি</span>
            </label>
            {err && <p className="text-red-600 text-sm font-semibold">{err}</p>}
            {ONLINE_PAY_ON ? (
              <div className="grid gap-2">
                <button type="submit" value="bkash" className="w-full py-4 rounded-xl bg-[#E2136E] text-white font-bold text-base sm:text-lg tracking-wide shadow-lg hover:opacity-90 active:scale-[.98] transition">
                  Pay with {MFS_LABEL} (Online){payNow > 0 ? ` ${taka(payNow)}` : ''}
                </button>
                {manualOn && <button type="button" onClick={() => submit(null, 'checkout')} className="w-full py-3.5 rounded-xl border-2 border-[#E2136E] text-[#E2136E] font-bold text-sm sm:text-base tracking-wide hover:bg-[#E2136E]/10 active:scale-[.98] transition">
                  Send Money to {MFS_LABEL}{payNow > 0 ? ` ${taka(payNow)}` : ''} <span className="font-normal text-xs">(সেন্ড মানি)</span>
                </button>}
                {showCard && <Btn type="submit" value="card" className="w-full py-3.5 text-base">Pay with Card{deliveryArea ? ` ${taka(payNow + cardFee)}` : ''}</Btn>}
              </div>
            ) : (
              <Btn type="submit" className="w-full py-4 text-lg">অর্ডার কনফার্ম করুন{deliveryArea ? ` · ${taka(total)}` : ''}</Btn>
            )}
            <p className="text-xs text-gray-500">{!ONLINE_PAY_ON ? 'পণ্য হাতে পেয়ে টাকা দিবেন।'
              : online ? `পুরো ${deliveryArea ? taka(total) : 'টাকা'} এখনই ${MFS_LABEL}-এ (নম্বর → OTP → PIN) দিবেন।${showCard ? ` কার্ডে দিলে ${CARD_FEE_PCT}% কার্ড চার্জ যোগ হবে।` : ''}`
              : `ক্যাশ অন ডেলিভারিতে ডেলিভারি চার্জ${deliveryArea && ship ? ` ${taka(ship)}` : ''} এখন ${MFS_LABEL}-এ দিবেন, বাকি ${deliveryArea ? taka(total - ship) : 'টাকা'} পণ্য হাতে পেয়ে।`}</p>
          </form>

          <div style={{ background: A.soft }} className="rounded-xl p-5 h-fit">
            <h3 className="font-bold mb-3">অর্ডার সারাংশ</h3>
            <div className="flex gap-3">
              <Img src={big} w={80} alt="" className="w-16 h-20 rounded-lg object-cover" />
              <div className="text-sm">
                <p className="font-semibold">{p.name}</p>
                <p className="text-gray-600">{[col, pickedSize].filter(Boolean).join(' · ') || '—'} · {qty}টি</p>
              </div>
            </div>
            <div className="border-t border-black/10 mt-4 pt-3 space-y-1.5 text-sm">
              <div className="flex justify-between"><span>পণ্যের দাম</span><span>{taka(subtotal)}</span></div>
              <div className="flex justify-between"><span>ডেলিভারি চার্জ</span><span>{!deliveryArea ? 'জেলা বাছাই করুন' : ship ? taka(ship) : 'ফ্রি'}</span></div>
              <div className="flex justify-between font-extrabold text-base pt-1"><span>মোট</span><span>{taka(subtotal + ship)}{deliveryArea ? '' : ' + ডেলিভারি'}</span></div>
            </div>
          </div>
        </div>
      </section>

      <section className="max-w-3xl mx-auto px-4 sm:px-8 mt-12 mb-12">
        <h2 className="text-2xl font-extrabold mb-4 text-center">Questions</h2>
        {[
          ['How soon will I get it?', 'Usually 2-3 days inside Dhaka, 3-5 days outside Dhaka.'],
          ['How do I pay?', 'Pay online in full, or Cash on Delivery: the delivery charge first by bKash, the rest when you get the product.'],
          ["What if the size doesn't fit?", 'Message us on WhatsApp and we will help.'],
        ].map(([q, a]) => (
          <details key={q} className="border-b py-3 group">
            <summary className="font-semibold cursor-pointer list-none flex justify-between items-center">{q}<ChevronDown size={18} className="group-open:rotate-180 transition" /></summary>
            <p className="text-gray-600 mt-2 text-sm">{a}</p>
          </details>
        ))}
      </section>

      {!siteChrome && <footer className="text-center text-xs text-gray-400 pb-8">{shopBrand ? `${shopBrand.name} · Powered by Dorzi` : 'Dorzi · dorzi.store'}</footer>}

      {/* phone: price + order button stay at the bottom */}
      <div className="lg:hidden fixed bottom-0 inset-x-0 bg-white border-t shadow-[0_-4px_16px_rgba(0,0,0,.08)] px-4 py-3 flex items-center gap-3 z-30">
        <div className="leading-tight">
          <div className="text-xl font-extrabold">{taka(pr.price)}</div>
          {old > 0 && <div className="text-xs text-gray-400 line-through">{taka(old)}</div>}
        </div>
        <Btn onClick={goForm} className="flex-1 py-3 text-base">Order now</Btn>
      </div>
    </div>
  );
}
