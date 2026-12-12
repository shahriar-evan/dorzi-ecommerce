import { getApp } from "firebase/app";
import { getFirestore, doc, collection, query, where, onSnapshot, setDoc, updateDoc, deleteDoc, deleteField, writeBatch } from "firebase/firestore";
import "./firebase"; // makes sure the default Firebase app exists
import { imageFileToDataURL } from "./utils/imageUpload";
import { MAX_COMMISSION } from "./adminAuth";

const db = getFirestore(getApp());

// Products live in Firestore (collection "products"), so every customer on every device sees the same shop.
// onData(list, isEmpty) is called live whenever anything changes.
// Team members see every product (including "pending" ones). Customers only get approved products:
// the query itself is filtered, because Firestore rules do not filter results for you.
export function watchProducts(onData, onError, { all = false } = {}) {
  const source = all ? collection(db, "products") : query(collection(db, "products"), where("status", "==", "approved"));
  return onSnapshot(
    source,
    (snap) => {
      const list = snap.docs.map((d) => fixCategory(d.data())).sort((a, b) => Number(b.id) - Number(a.id));
      if (!snap.empty) saveProductCache(list);
      onData(list, snap.empty);
    },
    (err) => onError && onError(err)
  );
}

// Merged on 5 Dec 2026: Polo -> T-Shirt, Formal Shirt -> Shirt. Old products read (and save again) under the new name, on every load path
const MERGED = { polo: "T-Shirt", "formal shirt": "Shirt" };
const fixCategory = (p) => { const to = p && MERGED[String(p.category || "").trim().toLowerCase()]; return to ? { ...p, category: to } : p; };

// Customers: the approved products from the server's cached list (one request instead of ~260 Firestore reads per visit).
// Resolves to the list, or rejects (then the caller watches Firestore as before).
// Shop the Look: sold-out pieces whose product the stock check hid (shown as "Out of stock" in the look, never sold)
let lookOutCache = null;
let lookOutAsk = null;
export function lookOutProducts() {
  if (lookOutCache) return Promise.resolve(lookOutCache);
  if (!lookOutAsk) lookOutAsk = fetch("/api/plan?action=catalog").then((r) => (r.ok ? r.json() : {}))
    .then((j) => { lookOutCache = Array.isArray(j.lookOut) ? j.lookOut.map(fixCategory) : []; return lookOutCache; })
    .catch(() => { lookOutAsk = null; return []; });
  return lookOutAsk;
}
export async function loadCatalog() {
  const r = await fetch("/api/plan?action=catalog");
  if (!r.ok) throw new Error(`catalog ${r.status}`);
  const j = await r.json();
  const list = Array.isArray(j.products) ? j.products.map(fixCategory) : [];
  if (Array.isArray(j.lookOut)) lookOutCache = j.lookOut.map(fixCategory);
  if (list.length) saveProductCache(list);
  return list;
}

// The last approved product list is kept in this browser, so the next visit shows the real shop at once
// (not the starter list) while Firestore sends the fresh one. Big uploaded photos (data URLs) are left out of
// the copy to stay small; they come back a moment later with the live list.
const CACHE_KEY = "dorzi_products_cache";
const slim = (v) => {
  if (typeof v === "string") return v.startsWith("data:") && v.length > 3000 ? "" : v;
  if (Array.isArray(v)) return v.map(slim);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, slim(x)]));
  return v;
};
function saveProductCache(list) {
  try {
    const approved = list.filter((p) => (p.status || "approved") === "approved").map(slim);
    localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), list: approved }));
  } catch (e) { /* storage full or blocked: no copy */ }
}
export function cachedProducts() {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
    return c && Array.isArray(c.list) && c.list.length ? c.list.map(fixCategory) : null;
  } catch (e) { return null; }
}

// Firestore does not accept "undefined" values, so strip them
const clean = (p) => JSON.parse(JSON.stringify(p));

export const saveProduct = (product) => setDoc(doc(db, "products", String(product.id)), clean(product));
// Owner or Manager approves a product that an Admin added, so customers can see it
export const approveProduct = (product, staff) =>
  saveProduct({ ...product, status: "approved", approvedBy: staff.email || "", approvedByName: staff.name || staff.email || "", approvedAt: new Date().toISOString() });

// A Manager / Admin asks the Owner to delete a live product. The product stays on the shop until the Owner agrees.
export const requestProductDelete = (id, staff) =>
  updateDoc(doc(db, "products", String(id)), {
    deleteRequested: true,
    deleteRequestedBy: staff.email || "",
    deleteRequestedByName: staff.name || staff.email || "",
    deleteRequestedAt: new Date().toISOString(),
  });
// Owner says no: the product simply stays
export const rejectProductDelete = (id) =>
  updateDoc(doc(db, "products", String(id)), {
    deleteRequested: false,
    deleteRequestedBy: deleteField(),
    deleteRequestedByName: deleteField(),
    deleteRequestedAt: deleteField(),
  });

export const removeProduct = async (id) => {
  await deleteDoc(doc(db, "products", String(id)));
  // the private supplier details of this product go too (best effort)
  try { await deleteDoc(doc(db, "productCosts", String(id))); } catch (err) { /* nothing to remove, or not allowed */ }
  // and its home page photo (best effort)
  try { await deleteDoc(doc(db, "showcase", String(id))); } catch (err) { /* nothing to remove, or not allowed */ }
  try { await deleteDoc(doc(db, "productCommission", String(id))); } catch (err) { /* nothing to remove, or not allowed */ }
};

// ---- Team commission per product (percent of the profit): PRIVATE, only the Owner can set it ----
// Stored in "productCommission" (document id = product id). Team members can read it (to see what they earn), customers never can.
export function watchProductCommissions(onData, onError) {
  return onSnapshot(
    collection(db, "productCommission"),
    (snap) => {
      const map = {};
      snap.docs.forEach((d) => { map[d.id] = d.data(); });
      onData(map);
    },
    (err) => onError && onError(err)
  );
}
// profit = what is left per piece after the supplier price (so Admins can see what they earn without ever seeing the supplier price)
export const setProductCommission = (id, pct, info = {}) => {
  const n = Math.min(MAX_COMMISSION, Number(pct) || 0);
  if (!n || n <= 0) return deleteDoc(doc(db, "productCommission", String(id)));
  return setDoc(doc(db, "productCommission", String(id)), clean({
    pct: n,
    ...(typeof info.profit === "number" && isFinite(info.profit) ? { profit: info.profit } : {}),
    ...(info.colorProfit && Object.keys(info.colorProfit).length ? { colorProfit: info.colorProfit } : {}),
    updatedAt: new Date().toISOString(),
  }));
};

// ---- Supplier details (dropshipping): PRIVATE ----
// Stored in their own collection "productCosts" (document id = product id), NOT inside the product, because products are
// public. Firestore rules let only team members (Owner / Manager / Admin) read or write it, so customers can never see it.
// Fields: supplierName (e.g. "SelfShop"), supplierCost (what the supplier charges you per piece), supplierLink (optional)
export function watchProductCosts(onData, onError) {
  return onSnapshot(
    collection(db, "productCosts"),
    (snap) => {
      const map = {};
      snap.docs.forEach((d) => { map[d.id] = d.data(); });
      onData(map);
    },
    (err) => onError && onError(err)
  );
}
export const saveProductCost = (id, cost, staff) =>
  setDoc(doc(db, "productCosts", String(id)), clean({
    supplierName: String(cost.supplierName || "").trim().slice(0, 80),
    supplierCost: Number(cost.supplierCost) || 0,
    supplierLink: String(cost.supplierLink || "").trim().slice(0, 500),
    // optional: a different supplier link for each color, e.g. { White: "https://...", Red: "https://..." }
    colorLinks: Object.fromEntries(Object.entries(cost.colorLinks || {}).filter(([, u]) => u).map(([c, u]) => [String(c).slice(0, 40), String(u).trim().slice(0, 500)])),
    // optional: what the supplier charges for each color when the prices differ, e.g. { White: 1849, Red: 2750 }
    colorCosts: Object.fromEntries(Object.entries(cost.colorCosts || {}).filter(([, n]) => Number.isFinite(Number(n)) && Number(n) >= 0).map(([c, n]) => [String(c).slice(0, 40), Number(n)])),
    // optional: more than one link for the SAME color, e.g. { Red: [{ link: "https://...", cost: 500 }] }
    // (only saved when there is one, so older Firestore rules keep working until they are updated)
    ...(Object.values(cost.colorAltLinks || {}).some((a) => Array.isArray(a) && a.length)
      ? { colorAltLinks: Object.fromEntries(Object.entries(cost.colorAltLinks).filter(([, a]) => Array.isArray(a) && a.length)
          .map(([c, a]) => [String(c).slice(0, 40), a.slice(0, 3).map((x) => ({ link: String((x && x.link) || "").trim().slice(0, 500), cost: Math.max(0, Number(x && x.cost) || 0) }))])) }
      : {}),
    // optional: other shops that sell the same product (name, price, link), e.g. [{ name: "ShopBaseBD", cost: 560, link: "https://..." }]
    // (only saved when there is one, so products without extra suppliers also save with the older Firestore rules)
    ...((Array.isArray(cost.extraSuppliers) ? cost.extraSuppliers : []).filter((x) => x && String(x.name || "").trim()).length
      ? { extraSuppliers: cost.extraSuppliers.slice(0, 5)
          .map((x) => ({ name: String((x && x.name) || "").trim().slice(0, 80), cost: Math.max(0, Number(x && x.cost) || 0), link: String((x && x.link) || "").trim().slice(0, 500) }))
          .filter((x) => x.name) }
      : {}),
    updatedAt: new Date().toISOString(),
    updatedBy: (staff && staff.email) || "",
  }));
export const removeProductCost = (id) => deleteDoc(doc(db, "productCosts", String(id)));

// Makes sure an image can be stored inside the product document (a small data URL or a normal web link)
async function storableImage(src, fallback) {
  if (typeof src === "string" && (src.startsWith("data:") || /^https?:\/\/(?!localhost)/.test(src))) return src;
  for (const candidate of [src, fallback]) {
    if (!candidate) continue;
    try {
      const res = await fetch(candidate);
      const blob = await res.blob();
      return await imageFileToDataURL(new File([blob], "p", { type: blob.type }), { maxSize: 900, quality: 0.8 });
    } catch (err) { /* try the next one */ }
  }
  return "";
}

// One-time move of the products from this browser to Firestore (Owner only).
// fallbackById: the original built-in products, used when an old saved photo path no longer works.
export async function migrateProducts(list, fallbackById = {}) {
  let missingPhotos = 0;
  for (const p of list) {
    const image = await storableImage(p.image, fallbackById[p.id] && fallbackById[p.id].image);
    if (!image) missingPhotos++;
    await saveProduct({ ...p, status: "approved", image, images: [image] });
  }
  return { count: list.length, missingPhotos };
}

// ---- Admin product edits that wait for the Owner / a Manager ----
// An Admin's change to a live (approved) product is not saved on the product. It is saved here
// (productEdits/{productId} = { pid, changes: {field: new value, null = removed}, by, byName, at }) and the Owner or
// a Manager sees what changed (before -> after) and presses Accept (applied to the product) or Reject.
const EDIT_SKIP = new Set(["id", "status", "addedBy", "addedByName", "addedByRole", "sold", "approvedBy", "approvedByName", "approvedAt",
  "deleteRequested", "deleteRequestedBy", "deleteRequestedByName", "deleteRequestedAt", "updatedAt"]);
// Same value? Object key order does not matter, and {} / [] / '' count as empty like a missing field.
const sameValue = (a, b) => JSON.stringify(normValue(a)) === JSON.stringify(normValue(b));
function normValue(v) {
  if (v === undefined || v === null || v === "") return null;
  if (Array.isArray(v)) return v.length ? v.map(normValue) : null;
  if (typeof v === "object") {
    const keys = Object.keys(v).sort();
    return keys.length ? Object.fromEntries(keys.map((k) => [k, normValue(v[k])])) : null;
  }
  return v;
}
// Fields the form can remove by leaving them out; any other field the form does not send is kept as it is.
const FORM_OPTIONAL = new Set(["sizeStock", "colorStock", "colorImages", "colorGallery", "alsoShowIn"]);
export function productChanges(before, after) {
  const out = {};
  const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  for (const k of keys) {
    if (EDIT_SKIP.has(k)) continue;
    const a = before ? before[k] : undefined;
    const b = after ? after[k] : undefined;
    if (b === undefined && !FORM_OPTIONAL.has(k)) continue;
    if (!sameValue(a, b)) out[k] = b === undefined ? null : b;
  }
  return out;
}
export const requestProductEdit = (pid, changes, staff) => setDoc(doc(db, "productEdits", String(pid)), {
  pid: String(pid), changes, by: String(staff.email || "").toLowerCase(), byName: String(staff.name || staff.email || "").slice(0, 100), at: new Date().toISOString(),
});
export function watchProductEdits(isBoss, email, onData, onError) {
  const q = isBoss ? collection(db, "productEdits") : query(collection(db, "productEdits"), where("by", "==", String(email || "").toLowerCase()));
  return onSnapshot(q, (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), (err) => onError && onError(err));
}
export async function acceptProductEdit(edit) {
  const patch = {};
  Object.entries(edit.changes || {}).forEach(([k, v]) => { if (!EDIT_SKIP.has(k)) patch[k] = v === null ? deleteField() : v; });
  patch.updatedAt = new Date().toISOString();
  await updateDoc(doc(db, "products", String(edit.pid)), patch);
  await deleteDoc(doc(db, "productEdits", String(edit.pid)));
}
export const rejectProductEdit = (pid) => deleteDoc(doc(db, "productEdits", String(pid)));

// Owner: one commission % for every product (keeps or works out the profit per piece so Admins still see what they earn)
export async function setCommissionForAll(products, pct, costs = {}, commissions = {}) {
  const n = Math.min(MAX_COMMISSION, Math.max(1, Math.round(Number(pct) || 0)));
  let done = 0;
  for (let i = 0; i < products.length; i += 400) {
    const batch = writeBatch(db);
    products.slice(i, i + 400).forEach((p) => {
      const id = String(p.id);
      const old = commissions[id] || {};
      const c = costs[id];
      const profit = c && typeof c.supplierCost === "number" ? Number(p.price) - c.supplierCost : old.profit;
      const colorProfit = c && c.colorCosts && Object.keys(c.colorCosts).length
        ? Object.fromEntries(Object.entries(c.colorCosts).map(([k, v]) => [k, Number(p.price) - Number(v)])) : old.colorProfit;
      batch.set(doc(db, "productCommission", id), clean({
        pct: n,
        ...(typeof profit === "number" && isFinite(profit) ? { profit } : {}),
        ...(colorProfit && Object.keys(colorProfit).length ? { colorProfit } : {}),
        updatedAt: new Date().toISOString(),
      }));
      done += 1;
    });
    await batch.commit();
  }
  return done;
}
