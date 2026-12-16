import { getApp } from "firebase/app";
import { getFirestore, doc, collection, getDocs, getDoc, setDoc, deleteDoc, deleteField } from "firebase/firestore";
import "./firebase";
import { CUTOUTS, SHOES_REMADE_AT } from "./data/cutouts";

// Home page showcase photos (background-free) uploaded from the Admin product form.
// Collection "showcase", document id = product id: { image (front, png/webp data URL), side, hanger, off, extra[], pin, updatedAt, updatedBy }.
// "off" hides a built-in picture (src/data/cutouts.js) without uploading a new one. Rules: firestore.rules (showcase).
const db = getFirestore(getApp());

// One read shared by every rail on the page (home, collection page, shoe wall); loadShowcase(true) reads again.
let cached = null; // promise
let loaded = null; // the data once it is in
// an Admin shoe photo older than the remade built-in shoe picture: show the built-in one (keep pin / off).
// The Admin photo box uses the same rule, so it shows (and Flip / Save start from) what the site shows.
const REMADE = new Set([...(CUTOUTS.shoes || []), ...(CUTOUTS.shoeWall || [])].map((c) => String(c.id)));
const stale = (id, v) => {
  if (!(REMADE.has(id) && v.image && String(v.updatedAt || '') < SHOES_REMADE_AT)) return v;
  const { image, side, extra, ...rest } = v; // eslint-disable-line no-unused-vars
  return rest;
};
export function loadShowcase(fresh = false) {
  if (!cached || fresh) {
    cached = getDocs(collection(db, "showcase")).then((snap) => {
      const out = {};
      snap.forEach((d) => { out[d.id] = stale(d.id, d.data()); });
      loaded = out;
      return out;
    }).catch((e) => { cached = null; throw e; });
  }
  return cached;
}
// the showcase data if it has already been read, else null (lets a page render at once on the second visit)
export const showcaseNow = () => loaded;

export async function getShowcase(id) {
  const s = await getDoc(doc(db, "showcase", String(id)));
  return s.exists() ? stale(String(id), s.data()) : null;
}

// change = { image, side, hanger, extra, pin } to set a photo, { pinOnly: true, pin } to (un)pin only (0 = unpin) (+ up to 3 more angles), { off: true } to hide the built-in one, { remove: true } to clear it all
export async function applyShowcaseChange(id, change, by = "") {
  if (!change) return;
  const ref = doc(db, "showcase", String(id));
  if (change.remove) { await deleteDoc(ref); return; }
  const data = { updatedAt: new Date().toISOString(), updatedBy: String(by).slice(0, 200) };
  // only the pin changed: keep the photos as they are
  if (change.pinOnly) {
    data.pin = change.pin > 0 ? Math.min(999, Math.round(change.pin)) : deleteField();
    await setDoc(ref, data, { merge: true });
    return;
  }
  if (change.pin > 0) data.pin = Math.min(999, Math.round(change.pin));
  if (change.off) data.off = true;
  else {
    data.image = change.image; data.hanger = !!change.hanger; data.extra = (change.extra || []).slice(0, 3);
    if (change.side) data.side = change.side;
  }
  await setDoc(ref, data);
}

// A colour of a product can hang as its own piece: showcase doc "<productId>~c~<colour>" (photo / pin / off).
// One product hangs in at most MAX_HANG_COLOURS colours on the Men / Women / Bags rails (Evan 15 Dec 2026; 3 since 16 Dec):
// the main piece counts as one when it has a photo (uploaded or built-in).
export const colorKey = (pid, color) => `${pid}~c~${encodeURIComponent(color)}`;
export const MAX_HANG_COLOURS = 3; // 2 → 3 (Evan 16 Dec 2026)
const COLOUR_FULL = `One product hangs in at most ${MAX_HANG_COLOURS} colours. Take a colour off the rail first (Shop the Look → Hanger Look, ×).`;
// colours of a product that hang as their own piece (photo saved, not taken off)
export const hangingColours = (pid, uploaded) => {
  const pre = `${pid}~c~`;
  return Object.keys(uploaded || {}).filter((k) => k.startsWith(pre) && uploaded[k].image && !uploaded[k].off).map((k) => decodeURIComponent(k.slice(pre.length)));
};
// may this colour get its own piece? (already one = yes; else main + other colours must leave room)
export const colourRoom = (pid, color, uploaded, mainHangs) => {
  const others = hangingColours(pid, uploaded).filter((c) => c !== color);
  if (others.length < hangingColours(pid, uploaded).length) return true;
  return (mainHangs ? 1 : 0) + others.length < MAX_HANG_COLOURS;
};
// save an AI / moved photo as a colour's own piece (front, or side once it has a front); the old photo goes to its More photos
export async function saveColourPiece(pid, color, view, image, uploaded, by = "", { mainHangs = true, pin = 0 } = {}) {
  const docId = colorKey(pid, color);
  const cur = (uploaded || {})[docId] || {};
  if (view === 'side' && !cur.image) throw new Error(`The ${color} piece has no front photo on the rail yet. Pick a ${color} photo → Make front photo → Confirm front first, then press Confirm side again (this side photo stays here).`);
  if (!cur.image && !colourRoom(pid, color, uploaded, mainHangs)) throw new Error(COLOUR_FULL);
  const old = view === 'side' ? cur.side : cur.image;
  const extra = [...(cur.extra || [])];
  if (old && old !== image && !extra.includes(old) && extra.length < 3) extra.push(old);
  const next = view === 'side'
    ? { image: cur.image, side: image, hanger: cur.hanger !== false, extra, pin: Number(cur.pin) || 0 }
    : { image, side: cur.side || null, hanger: true, extra, pin: Number(cur.pin) || pin };
  await applyShowcaseChange(docId, next, by);
}
export const colourFullMsg = COLOUR_FULL;

// Admin → Shop Hanger Look: place on the rail (pin 1.., 0 = none) and removed-from-rail (off), merged so the photos stay
export async function setRailPins(pins, by = "") {
  const at = new Date().toISOString();
  await Promise.all(Object.entries(pins).map(([id, pin]) => setDoc(doc(db, "showcase", String(id)),
    { pin: pin > 0 ? Math.min(999, Math.round(pin)) : deleteField(), updatedAt: at, updatedBy: String(by).slice(0, 200) }, { merge: true })));
}
export async function setRailOff(id, off, by = "") {
  await setDoc(doc(db, "showcase", String(id)),
    { off: off ? true : deleteField(), pin: deleteField(), updatedAt: new Date().toISOString(), updatedBy: String(by).slice(0, 200) }, { merge: true });
}

// Bags rail: show every bag side-on (turns to the front on hover / tap) or front only. Kept in showcase/~bags (hanger = side ON),
// so the existing showcase rules cover it (no product has that id).
export const BAG_SIDE_DOC = "~bags";
// Limits (Evan 17 Dec 2026): the Men / Women / Bags rails, the Shoes wheel and the Character looks (men / women /
// couple) show everything unless a limit is picked in Admin → Shop the Look (LimitPicker). Kept in a showcase doc's
// "pin" (fits the showcase rules, no rules change): 0 / missing = no limit.
export const RAIL_LIMIT_DOC = { Men: "~rail-men", Women: "~rail-women", Bags: "~rail-bags", Shoes: "~rail-shoes" };
export const LOOK_LIMIT_DOC = { men: "~look-men", women: "~look-women", couple: "~look-couple" };
export const RAIL_LIMIT_OPTIONS = { Men: [50, 100], Women: [50, 100], Bags: [50, 100], Shoes: [25, 50] };
export const LOOK_LIMIT_OPTIONS = [25];
const limitIn = (uploaded, id) => { const n = Number(id && uploaded && uploaded[id] && uploaded[id].pin) || 0; return n > 0 ? n : Infinity; };
export const railLimit = (uploaded, col) => limitIn(uploaded, RAIL_LIMIT_DOC[col]);
export const lookLimit = (uploaded, who) => limitIn(uploaded, LOOK_LIMIT_DOC[who]);
export async function saveLimitDoc(id, n, by = "") {
  const v = Math.max(0, Math.min(999, Math.round(Number(n) || 0)));
  await setDoc(doc(db, "showcase", id), { pin: v, updatedAt: new Date().toISOString(), updatedBy: String(by).slice(0, 200) });
}
export const saveRailLimit = (col, n, by) => saveLimitDoc(RAIL_LIMIT_DOC[col], n, by);
export const saveLookLimit = (who, n, by) => saveLimitDoc(LOOK_LIMIT_DOC[who], n, by);
export const bagSideOn = (uploaded) => !!(uploaded && uploaded[BAG_SIDE_DOC] && uploaded[BAG_SIDE_DOC].hanger);
export async function setBagSide(on, by = "") {
  await setDoc(doc(db, "showcase", BAG_SIDE_DOC), { hanger: !!on, updatedAt: new Date().toISOString(), updatedBy: String(by).slice(0, 200) });
}

export const removeShowcase = (id) => deleteDoc(doc(db, "showcase", String(id)));
