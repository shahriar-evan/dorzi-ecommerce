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
export const bagSideOn = (uploaded) => !!(uploaded && uploaded[BAG_SIDE_DOC] && uploaded[BAG_SIDE_DOC].hanger);
export async function setBagSide(on, by = "") {
  await setDoc(doc(db, "showcase", BAG_SIDE_DOC), { hanger: !!on, updatedAt: new Date().toISOString(), updatedBy: String(by).slice(0, 200) });
}

export const removeShowcase = (id) => deleteDoc(doc(db, "showcase", String(id)));
