import { getApp } from "firebase/app";
import { getFirestore, doc, setDoc, deleteDoc, getDoc, getDocs, collection, onSnapshot, query, where, serverTimestamp } from "firebase/firestore";
import "./firebase"; // makes sure the default Firebase app exists

const db = getFirestore(getApp());

// Landing pages (Evan 17 Dec 2026): one product on its own page for ads.
// landingPages/{slug} = { slug, shop ('' = the main store, else the shop id), productId, headline, sub, points[≤6],
//   accent, offerPrice (0 = the normal price), endsAt (ms, 0 = no end), active, by, createdAt, updatedAt }.
// Public read. Main store: the Owner / a Manager write (Admin → Landing Pages). A shop: its owner, on Pro / Premium
// (feature "landing"). The slug is the link and is unique for the whole site:
//   main store  dorzi.store/offer/<slug>
//   a shop      dorzi.store/<shop link>/offer/<slug>
// An order from the page carries items[].landing = slug; the price is checked by checkOrderPrices (offer price while
// the page is on and not past endsAt + LANDING_GRACE_MS, else the normal price).
export const LANDING_SLUG_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
export const LANDING_GRACE_MS = 30 * 60 * 1000; // a customer still in checkout when the offer ends keeps the offer price
export const LANDING_ACCENTS = {
  gold: { name: 'Gold', bg: '#D4AF37', text: '#000', soft: '#FBF3D9' },
  red: { name: 'Red', bg: '#DC2626', text: '#fff', soft: '#FDE8E8' },
  green: { name: 'Green', bg: '#15803D', text: '#fff', soft: '#E3F4E8' },
  black: { name: 'Black', bg: '#111111', text: '#fff', soft: '#EFEFEF' },
};

export const slugify = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, '');

// is the offer price on right now? (at = time of the order / now)
export const landingOfferOn = (l, at = Date.now()) => !!l && l.active !== false && Number(l.offerPrice) > 0
  && (!Number(l.endsAt) || at <= Number(l.endsAt));

// the link of a landing page (shopLink = the shop's public link name, '' for the main store)
export const landingUrl = (slug, shopLink = '') => `${typeof window !== 'undefined' ? window.location.origin : 'https://www.dorzi.store'}${shopLink ? `/${shopLink}` : ''}/offer/${slug}`;

// the shop's (or main store's) ON pages, read once (the header's "Today's Offer" button; no live watch for visitors)
export async function loadOnLandings(shop) {
  const snap = await getDocs(query(collection(db, "landingPages"), where("shop", "==", shop || ""), where("active", "==", true)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export function watchLandings(shop, onData) {
  return onSnapshot(
    query(collection(db, "landingPages"), where("shop", "==", shop || "")),
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (Number(b.updatedAt?.toMillis?.() || 0)) - (Number(a.updatedAt?.toMillis?.() || 0)))),
    () => onData([])
  );
}

export function watchAllLandings(onData) {
  return onSnapshot(collection(db, "landingPages"), (snap) => onData(Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]))), () => onData({}));
}

export async function getLanding(slug) {
  if (!LANDING_SLUG_RE.test(String(slug || ''))) return null;
  const s = await getDoc(doc(db, "landingPages", slug));
  return s.exists() ? { id: s.id, ...s.data() } : null;
}

export async function landingSlugFree(slug) {
  const s = await getDoc(doc(db, "landingPages", slug));
  return !s.exists();
}

export async function saveLanding(l, isNew, byName = '') {
  const slug = String(l.slug || '');
  if (!LANDING_SLUG_RE.test(slug)) throw new Error('Link: 3-40 letters, numbers or - (a-z).');
  const data = {
    slug,
    shop: String(l.shop || ''),
    productId: String(l.productId),
    headline: String(l.headline || '').trim().slice(0, 80),
    sub: String(l.sub || '').trim().slice(0, 240),
    points: (Array.isArray(l.points) ? l.points : String(l.points || '').split('\n')).map((x) => String(x).trim().slice(0, 80)).filter(Boolean).slice(0, 6),
    accent: LANDING_ACCENTS[l.accent] ? l.accent : 'gold',
    offerPrice: Math.max(0, Math.round(Number(l.offerPrice) || 0)),
    endsAt: Math.max(0, Math.round(Number(l.endsAt) || 0)),
    active: l.active !== false,
    by: String(byName || '').slice(0, 80),
    updatedAt: serverTimestamp(),
    ...(isNew ? { createdAt: serverTimestamp() } : {}),
  };
  await setDoc(doc(db, "landingPages", slug), data, { merge: !isNew });
  return slug;
}

export const setLandingActive = (slug, active) => setDoc(doc(db, "landingPages", slug), { active: !!active, updatedAt: serverTimestamp() }, { merge: true });
export const deleteLanding = (slug) => deleteDoc(doc(db, "landingPages", slug));
