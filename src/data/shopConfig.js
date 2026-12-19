import { photoSupplier } from './catalog.js';
import { shopPriceClamp as clampShopPrice } from './priceCheck.js';
// ---------------------------------------------------------------------------
// Delivery + payment settings (amounts are in BDT)
// NOTE: the same delivery charges are checked in firestore.rules. If you change a charge
// here, change it in the rules too, otherwise new orders will be rejected.
// ---------------------------------------------------------------------------

// WhatsApp number for "Order on WhatsApp" (country code + number, no + or spaces). Change it here once.
export const WHATSAPP_NUMBER = '601137968437';

export const DELIVERY_AREAS = ['Inside Dhaka', 'Outside Dhaka'];
export const DELIVERY_AREA_BN = { 'Inside Dhaka': 'ঢাকার ভিতরে', 'Outside Dhaka': 'ঢাকার বাইরে' };

// Delivery area is worked out from the customer's district + thana/upazila:
// "Inside Dhaka" = every Dhaka city thana (Mirpur, Dhanmondi, Gulshan...) plus the places listed below.
// Everywhere else = "Outside Dhaka". Edit the list to change it.
export const INSIDE_DHAKA_EXTRA = ['Savar', 'Keraniganj'];
export const deliveryAreaFor = (district, zone, isCityThana) =>
  // Evan 13 Dec 2026: every zone of Dhaka district = Inside Dhaka (100), the rest of the country = Outside (150)
  !district ? '' : (district === 'Dhaka' ? 'Inside Dhaka' : 'Outside Dhaka');

// Delivery charge: 100 inside Dhaka, 150 outside Dhaka (default). The Owner can change them, and set a "free delivery"
// minimum, in Admin > Store Settings. These defaults are used until the Owner saves something.
// NOTE: firestore.rules checks the same rules (charge by area, free delivery) against settings/store.
export const DEFAULT_DELIVERY = { deliveryInside: 100, deliveryOutside: 150, deliveryExtraPerItem: 15, deliveryIncludedItems: 2, freeDeliveryEnabled: true, freeDeliveryMin: 2000, freeDeliveryFor: 'online' };
export const FREE_DELIVERY_FOR = ['online', 'cod', 'both'];

// SSLCommerz online payment (and the COD delivery-charge advance) is OFF until a live merchant account exists.
// Switch it on by setting VITE_ONLINE_PAY=on in Vercel (Environment Variables) and redeploying.
export const ONLINE_PAY_ON = import.meta.env.VITE_ONLINE_PAY === 'on';
// Which gateway takes the online payment: 'sslcommerz' (default), 'uddokta' (VITE_PAY_PROVIDER=uddokta)
// or 'shadhinpay' (VITE_PAY_PROVIDER=shadhinpay: bKash number → OTP → PIN, card via Stripe)
const PROVIDERS = ['uddokta', 'shadhinpay'];
export const PAY_PROVIDER = PROVIDERS.includes(import.meta.env.VITE_PAY_PROVIDER) ? import.meta.env.VITE_PAY_PROVIDER : 'sslcommerz';
// With UddoktaPay / ShadhinPay: shows the separate "Pay with Card" button (set VITE_CARD_PAY=on only after the card gateway is LIVE).
// ShadhinPay shows it only on bigger full online payments, with the card fee on top (src/data/cardFee.js).
export const CARD_PAY_ON = PAY_PROVIDER === 'sslcommerz' || import.meta.env.VITE_CARD_PAY === 'on';
// The mobile-money button's name for the chosen gateway (ShadhinPay has bKash only for now)
export const MFS_LABEL = PAY_PROVIDER === 'uddokta' ? 'bKash / Nagad' : 'bKash';
export const MFS_BN = PAY_PROVIDER === 'uddokta' ? 'বিকাশ বা নগদ' : 'বিকাশ';
export const PAYMENT_METHODS = ['Cash on Delivery', 'Online Payment'];
export const PAYMENT_METHOD_BN = { 'Cash on Delivery': 'ক্যাশ অন ডেলিভারি', 'Online Payment': 'অনলাইন পেমেন্ট' };
// Manual bKash (Evan 13 Dec 2026): the customer sends money to the Owner's personal bKash ("Send Money") and types their
// number + the TrxID at checkout. Full payment = this method on the order; Cash on Delivery keeps its method and only the
// delivery charge goes this way (order.manualPay). The Owner checks the TrxID and presses Mark payment received.
export const MANUAL_METHOD = 'Manual bKash / Nagad';
export const manualBkash = (settings) => {
  const s = normalizeSettings(settings);
  return s.manualPayEnabled && s.manualbKash ? s.manualbKash : '';
};

export const ORDER_STATUSES = ['Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled'];

// Free delivery applies when the product total (after discount) reaches the minimum AND the payment method matches
export const freeDeliveryApplies = (netTotal, method, settings) => {
  const s = normalizeSettings(settings);
  if (!s.freeDeliveryEnabled) return false;
  if (!(netTotal >= s.freeDeliveryMin)) return false;
  if (s.freeDeliveryFor === 'both') return true;
  return s.freeDeliveryFor === 'online' ? (method === 'Online Payment' || method === MANUAL_METHOD) : method === 'Cash on Delivery';
};

// Delivery charge for the order. 0 until the customer has chosen the delivery area (checkout shows "Select city & zone").
// units = number of items in the cart (all quantities added). The area charge covers the first "deliveryIncludedItems"
// items (default 2); every item after that adds "deliveryExtraPerItem" (default 15), because the supplier charges extra per item.
// units may also be a list = items per parcel (parcelUnits): every parcel pays the area charge + its own extras (Evan
// 13 Dec 2026: SelfShop and ShopBase BD each charge us their own delivery, so two suppliers = two delivery charges;
// 20 Dec 2026: dropshipping.com.bd is the third one, three suppliers = three charges).
export const deliveryFee = (area, method, netTotal, settings, units = 1) => {
  if (!area) return 0;
  const s = normalizeSettings(settings);
  if (freeDeliveryApplies(netTotal, method, s)) return 0;
  const base = area === 'Inside Dhaka' ? s.deliveryInside : s.deliveryOutside;
  const list = (Array.isArray(units) ? units : [units]).map((u) => parseInt(u, 10) || 0).filter((u) => u > 0);
  return (list.length ? list : [1]).reduce((sum, u) => sum + base + s.deliveryExtraPerItem * Math.max(0, u - s.deliveryIncludedItems), 0);
};
// Items per parcel: cart lines grouped by supplier (the product photo's host, photoSupplier); a product whose supplier is
// not known goes into the biggest parcel. byId (optional): id -> product, so the main photo decides, not a colour photo.
export const parcelUnits = (cart, byId = {}) => {
  const per = {}; let unknown = 0;
  (cart || []).forEach((it) => {
    const q = parseInt(it.quantity, 10) || 0;
    const sup = photoSupplier(byId[String(it.id)] || it);
    if (sup) per[sup] = (per[sup] || 0) + q; else unknown += q;
  });
  const list = Object.values(per).sort((a, b) => b - a);
  if (!list.length) return [unknown || 1];
  list[0] += unknown;
  return list;
};
// Product names + product value (price × qty) per parcel, in the same order as parcelUnits (biggest parcel first;
// unknown supplier joins it). Shown in the checkout note so the customer knows which products come together and how
// much to give each delivery man on Cash on Delivery (never the supplier's name).
export const parcelGroups = (cart, byId = {}) => {
  const per = {}; const units = {}; const val = {}; const unknown = []; let unknownVal = 0;
  (cart || []).forEach((it) => {
    const q = parseInt(it.quantity, 10) || 0;
    const v = (Number(it.price) || 0) * q;
    const sup = photoSupplier(byId[String(it.id)] || it);
    const name = `${it.name || 'Product'}${q > 1 ? ` ×${q}` : ''}`;
    if (sup) { (per[sup] = per[sup] || []).push(name); units[sup] = (units[sup] || 0) + q; val[sup] = (val[sup] || 0) + v; } else { unknown.push(name); unknownVal += v; }
  });
  const keys = Object.keys(per).sort((a, b) => units[b] - units[a]);
  if (!keys.length) return [{ names: unknown, value: unknownVal }];
  return keys.map((k, i) => (i === 0 ? { names: [...per[k], ...unknown], value: val[k] + unknownVal } : { names: per[k], value: val[k] }));
};
// Splits an amount over the parcels by their product value (discounts shared the same way); whole taka, adds up exactly.
export const splitByParcel = (amount, groups) => {
  const total = groups.reduce((s, g) => s + g.value, 0);
  if (!(total > 0) || groups.length < 2) return groups.map(() => amount);
  let left = Math.round(amount);
  return groups.map((g, i) => { if (i === groups.length - 1) return left; const a = Math.round((amount * g.value) / total); left -= a; return a; });
};

// Short sentence about delivery for the cart / checkout (English + Bangla).
// units = items in the cart: the "+15 per extra item" sentence only shows when the cart has more items than the charge covers
// (leave units out to always show it, e.g. in the admin preview).
export const deliveryNote = (settings, units) => {
  const s = normalizeSettings(settings);
  const showExtra = s.deliveryExtraPerItem > 0 && (units === undefined || units > s.deliveryIncludedItems);
  const who = { online: ['with Online Payment', 'অনলাইন পেমেন্ট করলে'], cod: ['with Cash on Delivery', 'ক্যাশ অন ডেলিভারিতে'], both: ['on any payment method', 'যেকোনো পেমেন্টে'] }[s.freeDeliveryFor];
  return {
    en: `Delivery charge: ${s.deliveryInside} BDT inside Dhaka, ${s.deliveryOutside} BDT outside Dhaka${showExtra ? `, +${s.deliveryExtraPerItem} BDT for each item after the first ${s.deliveryIncludedItems}` : ''}.${s.freeDeliveryEnabled ? ` Free delivery ${who[0]} when your order is ${s.freeDeliveryMin} BDT or more.` : ''}`,
    bn: `ডেলিভারি চার্জ: ঢাকার ভিতরে ${toBanglaDigits(s.deliveryInside)} টাকা, ঢাকার বাইরে ${toBanglaDigits(s.deliveryOutside)} টাকা${showExtra ? `, প্রথম ${toBanglaDigits(s.deliveryIncludedItems)}টি পণ্যের পর প্রতিটি পণ্যে +${toBanglaDigits(s.deliveryExtraPerItem)} টাকা` : ''}।${s.freeDeliveryEnabled ? ` ${who[1]} ${toBanglaDigits(s.freeDeliveryMin)} টাকা বা তার বেশির অর্ডারে ডেলিভারি চার্জ ফ্রি।` : ''}`,
  };
};

// How much more the customer must add to get free delivery (0 if not applicable / already free / wrong payment method)
export const freeDeliveryMissing = (netTotal, settings) => {
  const s = normalizeSettings(settings);
  return s.freeDeliveryEnabled && netTotal < s.freeDeliveryMin ? Math.ceil(s.freeDeliveryMin - netTotal) : 0;
};

export const paymentStatusFor = (method) =>
  method === 'Online Payment' ? 'Awaiting payment' : method === MANUAL_METHOD ? 'Awaiting verification' : 'Cash on Delivery';

export const toBanglaDigits = (n) => String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);

// ---------------------------------------------------------------------------
// Store settings: banner text + automatic discount rules (editable by the Owner in the admin panel,
// stored in Firestore settings/store). These defaults are used until the Owner saves something.
// ---------------------------------------------------------------------------
export const DEFAULT_STORE_SETTINGS = {
  announcementText: 'Discover Your Signature Style | Shop 3500 BDT or more and get 20% OFF automatically',
  bannerSpeed: 100, // top banner scroll speed in percent (25 = slow, 100 = normal, 300 = fast)
  discountEnabled: true,
  discountRules: [{ min: 3500, type: 'percent', value: 20 }],
  ...DEFAULT_DELIVERY,
  maintenanceMode: false, // true = visitors see the "under maintenance" page; team members still see the real website
  maintenanceMessage: '',
  manualPayEnabled: false, // manual bKash "Send Money" option at checkout
  manualbKash: '',
};

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

// Cleans anything coming from Firestore / the admin form into a safe shape
export function normalizeSettings(raw) {
  const base = DEFAULT_STORE_SETTINGS;
  if (!raw || typeof raw !== 'object') {
    return { ...base, discountRules: base.discountRules.map((r) => ({ ...r })) };
  }
  const rules = (Array.isArray(raw.discountRules) ? raw.discountRules : [])
    .map((r) => ({
      min: Math.max(0, Math.round(num(r && r.min))),
      type: r && r.type === 'fixed' ? 'fixed' : 'percent',
      value: Math.max(0, num(r && r.value)),
    }))
    .map((r) => (r.type === 'percent' ? { ...r, value: Math.min(100, r.value) } : { ...r, value: Math.round(r.value) }))
    .filter((r) => r.min > 0 && r.value > 0)
    .sort((a, b) => a.min - b.min)
    .slice(0, 10);
  return {
    announcementText: typeof raw.announcementText === 'string' ? raw.announcementText : base.announcementText,
    bannerSpeed: raw.bannerSpeed === undefined ? base.bannerSpeed : Math.min(300, Math.max(25, Math.round(num(raw.bannerSpeed)) || 100)),
    discountEnabled: raw.discountEnabled !== false,
    discountRules: rules,
    deliveryInside: raw.deliveryInside === undefined ? DEFAULT_DELIVERY.deliveryInside : Math.min(100000, Math.max(0, Math.round(num(raw.deliveryInside)))),
    deliveryExtraPerItem: raw.deliveryExtraPerItem === undefined ? DEFAULT_DELIVERY.deliveryExtraPerItem : Math.min(10000, Math.max(0, Math.round(num(raw.deliveryExtraPerItem)))),
    deliveryIncludedItems: raw.deliveryIncludedItems === undefined ? DEFAULT_DELIVERY.deliveryIncludedItems : Math.min(100, Math.max(1, Math.round(num(raw.deliveryIncludedItems)))),
    deliveryOutside: raw.deliveryOutside === undefined ? DEFAULT_DELIVERY.deliveryOutside : Math.min(100000, Math.max(0, Math.round(num(raw.deliveryOutside)))),
    freeDeliveryEnabled: raw.freeDeliveryEnabled === undefined ? DEFAULT_DELIVERY.freeDeliveryEnabled : raw.freeDeliveryEnabled === true,
    freeDeliveryMin: raw.freeDeliveryMin === undefined ? DEFAULT_DELIVERY.freeDeliveryMin : Math.min(10000000, Math.max(0, Math.round(num(raw.freeDeliveryMin)))),
    freeDeliveryFor: FREE_DELIVERY_FOR.includes(raw.freeDeliveryFor) ? raw.freeDeliveryFor : DEFAULT_DELIVERY.freeDeliveryFor,
    maintenanceMode: raw.maintenanceMode === true,
    maintenanceMessage: typeof raw.maintenanceMessage === 'string' ? raw.maintenanceMessage.slice(0, 300) : '',
    manualPayEnabled: raw.manualPayEnabled === true,
    manualbKash: typeof raw.manualbKash === 'string' && /^01[3-9][0-9]{8}$/.test(raw.manualbKash.replace(/[^0-9]/g, '')) ? raw.manualbKash.replace(/[^0-9]/g, '') : '',
  };
}

export const ruleAmount = (rule, subtotal) =>
  rule.type === 'percent' ? Math.floor((subtotal * rule.value) / 100) : Math.min(Math.round(rule.value), Math.floor(subtotal));

export const describeRule = (rule) =>
  `${rule.type === 'percent' ? `${rule.value}% OFF` : `৳${rule.value} OFF`} on ${rule.min} BDT or more`;

// Tiers: the highest minimum the cart has reached decides the discount (a higher tier REPLACES a lower one).
// Returns { amount, rule } (amount 0 when nothing applies)
export function bestDiscount(subtotal, settings) {
  const s = normalizeSettings(settings);
  if (!s.discountEnabled) return { amount: 0, rule: null };
  let rule = null;
  for (const r of s.discountRules) if (subtotal >= r.min) rule = r; // rules are sorted by min
  return rule ? { amount: ruleAmount(rule, subtotal), rule } : { amount: 0, rule: null };
}

// The next reward the customer can unlock, e.g. { rule, missing: 650 } (null if there is none)
export function nextReward(subtotal, settings) {
  const s = normalizeSettings(settings);
  if (!s.discountEnabled) return null;
  const current = bestDiscount(subtotal, s).amount;
  const next = s.discountRules.find((r) => r.min > subtotal && ruleAmount(r, r.min) > current);
  return next ? { rule: next, missing: Math.ceil(next.min - subtotal) } : null;
}

// Banner sentence built from the rules (English + Bangla), e.g.
// "Discover Your Signature Style | Spend 4000 BDT & get 20% OFF | Spend 5500 BDT or more & get 30% OFF | ..."
export function bannerFromRules(settings) {
  const s = normalizeSettings(settings);
  if (!s.discountEnabled || s.discountRules.length === 0) return 'Discover Your Signature Style';
  const rules = s.discountRules;
  const last = rules.length - 1;
  const en = rules.map((r, i) => {
    const off = r.type === 'percent' ? `${r.value}% OFF` : `৳${r.value} OFF`;
    return `Spend ${r.min} BDT${i === last ? ' or more' : ''} & get ${off}`;
  });
  const bn = rules.map((r, i) => {
    const off = r.type === 'percent' ? `${toBanglaDigits(r.value)}% ছাড়` : `${toBanglaDigits(r.value)} টাকা ছাড়`;
    return `${toBanglaDigits(r.min)} টাকা${i === last ? ' বা তার বেশি' : ''} কেনাকাটায় ${off}`;
  });
  return `Discover Your Signature Style | ${en.join(' | ')} | ${bn.join(' | ')}`;
}

// Highest values, stored next to the rules so Firestore rules can check an order's discount
export function discountLimits(settings) {
  const s = normalizeSettings(settings);
  if (!s.discountEnabled) return { maxPercent: 0, maxFixed: 0 };
  return {
    maxPercent: Math.max(0, ...s.discountRules.filter((r) => r.type === 'percent').map((r) => r.value)),
    maxFixed: Math.max(0, ...s.discountRules.filter((r) => r.type === 'fixed').map((r) => r.value)),
  };
}

// ---------------------------------------------------------------------------
// Blocking spam customers. A phone number is turned into a "key" so that +8801712345678, 8801712345678
// and 01712345678 are the same number. The SAME steps are done in firestore.rules (function phoneKey).
// ---------------------------------------------------------------------------
export const cleanPhone = (p) => String(p || '').replace(/[\s()-]/g, '');
export const phoneKey = (p) => cleanPhone(p).replace(/^[+]/, '').replace(/^880/, '0').replace(/^1/, '01');
export const emailKey = (e) => String(e || '').trim().toLowerCase();

// Admin shops: the markup limits live in ./priceCheck.js (the server uses them too)
export { maxMarkupFor, shopPriceClamp, shopOldPrice, shopAutoOldPrice } from './priceCheck.js';

// Which collection a product belongs to (same rule as the home page cards and the menu)
export const SHOP_COLLECTIONS = [
  { name: 'Men', label: "Men's" },
  { name: 'Women', label: "Women's & Girls'" },
  { name: 'Winter', label: 'Winter' },
  { name: 'Shoes', label: 'Shoes' },
  { name: 'Wallets', label: 'Wallets' },
  { name: 'Watches', label: 'Watches' },
];
export const productInCollection = (p, name) =>
  (name === 'Men' || name === 'Women' || name === 'Winter')
    ? String(p.gender === 'Jackets' ? 'Winter' : p.gender || '').toLowerCase() === name.toLowerCase()
    : (p.category === name || p.gender === name);

// Suggested selling price shown to sellers (Evan 14 Dec 2026): store price + ৳200 for clothing and the rest,
// + ৳300 for Saree / Bags, + ৳500 for Shoes. Display only; above it My Shop shows a warning (no highest price).
export const suggestedAddFor = (p) =>
  productInCollection(p, 'Shoes') ? 500 : /saree|sari|bags?\b/i.test(String(p.category || '')) ? 300 : 200;
export const suggestedPriceFor = (p) => clampShopPrice(p.price, (Number(p.price) || 0) + suggestedAddFor(p), p);

// bKash TrxID: exactly 10 capital letters / digits, with at least one letter and one digit (e.g. 9H7K2LM3QA).
// A personal-number Send Money cannot be checked by a machine: the Owner still matches it in the bKash app.
export const isBkashTrxId = (t) => /^[A-Z0-9]{10}$/.test(String(t || '')) && /[A-Z]/.test(t) && /[0-9]/.test(t);
