// ---------------------------------------------------------------------------
// Collections, sub-categories and stock helpers (shared by the shop and admin)
// ---------------------------------------------------------------------------

export const COLLECTION_LABELS = {
  Men: "Men's Collection",
  Women: "Women's & Girls' Fashion",
  Winter: 'Winter Collection',
  Shoes: 'Shoes',
  Wallets: 'Wallets',
  Watches: 'Watches',
};

// Sub-categories. A plain item has { name }, a group has { group, items: [...] }.
export const SUB_CATEGORIES = {
  Men: [
    { name: 'Shirt' },
    { name: 'Punjabi' },
    { name: 'Katua' },
    { name: 'T-Shirt' },
    { name: 'Jacket' },
    { name: 'Pant' },
    { name: 'Joggers & Sweats' },
  ],
  Women: [
    { name: 'Saree' },
    { name: 'Bags' },
    { name: 'Three Piece' },
    { name: 'Ladies Jacket' },
    { group: 'Western Wear', items: ['Tops', 'T-Shirt'] },
    { group: 'Muslim Wear', items: ['Borka', 'Hijab'] },
  ],
  Winter: [
    { name: 'Hoodie' },
    { name: 'Sweatshirt' },
    { name: 'Sweater' },
    { name: 'Varsity Jacket' },
    { name: 'Denim Jacket' },
    { name: 'Padding Jacket' },
    { name: 'Ladies Jacket' },
    { name: 'Overcoat' },
  ],
};

// Bangla helper shown next to a few category names (display only, the saved name stays English)
export const SUB_LABELS = { Saree: 'Saree (শাড়ি)', 'Three Piece': 'Three Piece (থ্রি পিস)' };
export const subLabel = (name) => SUB_LABELS[name] || name;

// Every place a product can be shown in: [{ key:'Men:T-Shirt', collection:'Men', name:'T-Shirt', label }]
export const allPlaces = () =>
  Object.keys(SUB_CATEGORIES).flatMap((col) =>
    flatSubCategories(col).map((n) => ({ key: `${col}:${n}`, collection: col, name: n, label: `${COLLECTION_LABELS[col]} › ${subLabel(n)}` }))
  );

// What a customer sees when they open the collection without choosing a sub-category
export const DEFAULT_SUBS = {
  Men: ['Shirt', 'Punjabi'],
  Women: ['Saree'],
};
export const DEFAULT_SUB_LABEL = { Men: 'All Men\'s products · best sellers first', Women: 'All Women\'s products · best sellers first', Winter: 'All winter products · best sellers first' };

export const hasSubCategories = (gender) => !!SUB_CATEGORIES[gender];

// Every selectable category name of a collection (groups are expanded)
export const flatSubCategories = (gender) =>
  (SUB_CATEGORIES[gender] || []).flatMap((s) => (s.group ? s.items : [s.name]));

export const defaultCategoryFor = (gender) =>
  hasSubCategories(gender) ? flatSubCategories(gender)[0] : gender;

// "Western Wear" -> ['Night Dress','Tops','T-Shirt'], "Polo" -> ['Polo']
export const subCategoryNames = (gender, sub) => {
  const group = (SUB_CATEGORIES[gender] || []).find((s) => s.group && s.group.toLowerCase() === String(sub).toLowerCase());
  return group ? group.items : [sub];
};

// Old spellings saved on existing products still count (Sharee = Saree, Borkha = Borka, old Beauty products = Three Piece)
// Polo was merged into T-Shirt and Formal Shirt into Shirt (Evan, 5 Dec 2026): products saved under the old names show there
const ALIAS = { 'ladies jacket': 'jacket', sharee: 'saree', borkha: 'borka', 'beauty products': 'three piece', polo: 't-shirt', 'formal shirt': 'shirt' };
const canon = (v) => { const k = String(v || '').trim().toLowerCase(); return ALIAS[k] || k; };
const same = (a, b) => canon(a) === canon(b);

// Does a product belong to the Men/Women page the customer is looking at?
export const matchesCollectionPage = (product, collection, sub) => {
  // products saved earlier under the old name "Jackets" belong to the Winter Collection
  const g = product.gender === 'Jackets' ? 'Winter' : product.gender;
  // a Winter product can also be shown in Men's and/or Women's (under "Jacket")
  // extra places picked in the admin panel, e.g. 'Men:T-Shirt' (old Winter products used plain 'Men' / 'Women')
  if (Array.isArray(product.alsoShowIn)) {
    for (const e of product.alsoShowIn) {
      if (String(e).includes(':')) {
        const [c, s] = String(e).split(':');
        if (c !== collection) continue;
        if (!sub || subCategoryNames(collection, sub).some((n) => same(n, s))) return true;
      } else if (g === 'Winter' && e === collection && collection !== 'Winter') {
        if (!sub || same(sub, 'Jacket')) return true;
      }
    }
  }
  if (!same(g, collection)) return false;
  // no sub-category chosen: the whole collection (the best sellers come first); a sub-category: only that one
  if (!sub) return true;
  return subCategoryNames(collection, sub).some((n) => same(n, product.category));
};

// ---- Sizes & stock ---------------------------------------------------------

export const SIZE_PRESETS = {
  clothing: ['S', 'M', 'L', 'XL', 'XXL', 'XXXL'],
  womenExtra: ['Free Size'],
  shoes: ['38', '39', '40', '41', '42', '43', '44', '45'],
};

export const sizePresetsFor = (gender) => {
  if (gender === 'Shoes') return SIZE_PRESETS.shoes;
  if (gender === 'Winter' || gender === 'Jackets') return SIZE_PRESETS.clothing;
  if (gender === 'Men') return SIZE_PRESETS.clothing;
  if (gender === 'Women') return [...SIZE_PRESETS.clothing, ...SIZE_PRESETS.womenExtra];
  return [];
};

// Product has per-size stock (e.g. { M: 20, XL: 10, L: 15 })
export const hasSizeStock = (p) => !!p && !!p.sizeStock && Object.keys(p.sizeStock).length > 0;

// Supplier stock sync (api/_plan/stock.js, server only): supplierOut = {colour: true}, '*' = the whole product.
// Those colours count as stock 0 everywhere in the shop until someone approves them back.
export const supplierOutFor = (p, color) =>
  !!p && !!p.supplierOut && (p.supplierOut['*'] === true || (!!color && p.supplierOut[color] === true));
const anySupplierOut = (p) => !!p && !!p.supplierOut && Object.values(p.supplierOut).some((v) => v === true);
// colorStock without the colours the supplier no longer has
const liveColorStock = (p) => Object.entries(p.colorStock).filter(([k]) => !supplierOutFor(p, k.split('|')[1]));

export const totalStock = (p) => {
  if (supplierOutFor(p, '')) return 0;
  if (anySupplierOut(p) && hasColorStock(p)) return liveColorStock(p).reduce((sum, [, n]) => sum + (parseInt(n, 10) || 0), 0);
  return hasSizeStock(p)
    ? Object.values(p.sizeStock).reduce((sum, n) => sum + (parseInt(n, 10) || 0), 0)
    : parseInt(p?.stock, 10) || 0;
};

// Admin low-stock warning: a live product with only a few pieces left in total (LOW_STOCK_ADMIN or fewer), or with 0
// (sold out on our side, not because the supplier ran out). Shown as chips in Admin > Products and on the Dashboard.
export const LOW_STOCK_ADMIN = 5;
const isLive = (p) => !!p && (p.status || 'approved') === 'approved';
export const isLowStock = (p) => { const n = totalStock(p); return isLive(p) && n > 0 && n <= LOW_STOCK_ADMIN; };
export const isNoStock = (p) => isLive(p) && totalStock(p) <= 0 && !supplierOutFor(p, '');

export const stockForSize = (p, size) => {
  if (supplierOutFor(p, '')) return 0;
  if (anySupplierOut(p) && hasColorStock(p)) return liveColorStock(p).reduce((sum, [k, n]) => (k.split('|')[0] === String(size || '') ? sum + (parseInt(n, 10) || 0) : sum), 0);
  return hasSizeStock(p) ? parseInt(p.sizeStock[size], 10) || 0 : parseInt(p?.stock, 10) || 0;
};

// ---- Stock per size AND color (e.g. M + White = 5, M + Red = 7) -------------
// colorStock = { 'M|White': 5, 'M|Red': 7, 'L|White': 3 }. Products without sizes use an empty size: '|Red'.
// sizeStock and stock are still kept as the totals, so the rest of the shop keeps working.
export const hasColorStock = (p) => !!p && !!p.colorStock && Object.keys(p.colorStock).length > 0;
export const variantKey = (size, color) => `${size || ''}|${color || ''}`;

// How many are available for this exact size + color (falls back to the per-size / total stock)
export const stockFor = (p, size, color) => {
  if (!p) return 0;
  if (supplierOutFor(p, color)) return 0;
  if (hasColorStock(p)) return parseInt(p.colorStock[variantKey(hasSizeStock(p) ? size : '', color)], 10) || 0;
  return stockForSize(p, size);
};

// Colours are picked one by one (greyed out when finished) when they have their own stock, or when the supplier
// stock check marked some colours out (supplierOut) even though the product only has per-size stock.
export const colorLimited = (p) => hasColorStock(p) || anySupplierOut(p);

// Total of one color across all sizes (used when no size is picked yet)
export const stockForColor = (p, color) => {
  if (supplierOutFor(p, color)) return 0;
  if (!hasColorStock(p)) return totalStock(p);
  return Object.entries(p.colorStock).reduce((sum, [k, n]) => (k.split('|')[1] === color ? sum + (parseInt(n, 10) || 0) : sum), 0);
};

// Best sellers first (pieces sold, counted when the team confirms an order), then the newest product.
// A product you upload today still comes before older products that have the same number of sales.
export const rankBySales = (list) => [...list].sort((a, b) => ((parseInt(b.sold, 10) || 0) - (parseInt(a.sold, 10) || 0)) || ((Number(b.id) || 0) - (Number(a.id) || 0)));

// photo of the chosen color (falls back to the main image)
export const imageFor = (p, color) => (color && p?.colorImages && p.colorImages[color]) || p?.image;

// which colour a photo belongs to (its colour photo or one of its extra colour photos), or '' when it is a general photo.
// Swiping / tapping a photo on the product page or quick view picks that colour.
export const colorOfPhoto = (p, url) => {
  if (!p || !url) return '';
  const cols = productColors(p);
  const direct = cols.find((c) => p.colorImages && p.colorImages[c] === url);
  if (direct) return direct;
  return cols.find((c) => p.colorGallery && Array.isArray(p.colorGallery[c]) && p.colorGallery[c].includes(url)) || '';
};

export const productColors = (p) => (Array.isArray(p?.colors) ? p.colors.filter(Boolean) : []);

// Does the customer have to choose something (size or color) before this can go in the cart?
export const needsChoice = (p) => hasSizeStock(p) || productColors(p).length > 1;

// Sizes in a sensible order (S, M, L ... then anything custom)
export const orderedSizes = (sizes, gender) => {
  const order = [...SIZE_PRESETS.clothing, ...SIZE_PRESETS.womenExtra, ...SIZE_PRESETS.shoes];
  return [...sizes].sort((a, b) => {
    const ia = order.indexOf(a), ib = order.indexOf(b);
    if (ia === -1 && ib === -1) return 0;
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });
};

// Three Piece, Saree and Bags (Evan 13 Dec 2026): the customer never picks a size (one size / unstitched / one bag).
// The size chips are hidden; the stock still lives per size, so the size with the most stock in the chosen colour is
// used quietly for the cart, the order and the stock count. Size text is not shown to the customer for these.
export const sizeFree = (p) => !!p && /three\s*piece|saree|sari|bags?\b/i.test(String(p.category || ''));
export const autoSize = (p, color) => {
  if (!hasSizeStock(p)) return undefined;
  const list = orderedSizes(Object.keys(p.sizeStock), p.gender);
  return list.map((s) => [s, stockFor(p, s, color)]).sort((a, b) => b[1] - a[1])[0]?.[0] || list[0];
};

// Shop the Look, one look = one supplier (Evan 13 Dec 2026): a shoe / watch / wallet from the other supplier may stay in the
// picture, but it is not sold with that look (no pin, not in the panel, not in the full-look discount), so an order never
// needs two parcels. Supplier here = the product photo's host (public anyway); unknown host = sold.
export const photoSupplier = (p) => {
  const t = JSON.stringify(p ? [p.image, p.images, p.colorImages] : '');
  return /selfshop/i.test(t) ? 'SelfShop' : /shop\s*base/i.test(t) ? 'ShopBase BD' : /mohasagor/i.test(t) ? 'dropshipping.com.bd' : '';
};
export const lookExtraPiece = (p) => !!p && /\b(shoes|watches|wallets)\b/i.test(`${p.gender || ''} ${p.category || ''}`);
// the ids of a look's items that are sold with it (byId: product id -> product)
// every product sold through an ON look (a Premium shop sells these at the Dorzi price even when it did not add them)
export const shopLookPieceIds = (looks, byId) => new Set((looks || []).filter((l) => l && l.active).flatMap((l) => lookSellIds(l.items || [], byId)));
export function lookSellIds(items, byId) {
  const list = (items || []).map((it) => String(it.id));
  const count = {};
  list.forEach((id) => { const p = byId[id]; const s = p && !lookExtraPiece(p) ? photoSupplier(p) : ''; if (s) count[s] = (count[s] || 0) + 1; });
  const main = Object.keys(count).sort((a, b) => count[b] - count[a] || a.localeCompare(b))[0];
  if (!main || LOOK_EXTRAS_SOLD) return list;
  return list.filter((id) => { const p = byId[id]; if (!p || !lookExtraPiece(p)) return true; const s = photoSupplier(p); return !s || s === main; });
}
// Evan 13 Dec 2026: a shoe / watch / wallet from the other supplier is sold in the look too (pin, panel, full-look
// discount); the order then goes in 2 parcels with 2 delivery charges (parcelUnits / deliveryFee in shopConfig.js)
export const LOOK_EXTRAS_SOLD = true;
export const lookOtherParcel = (items, byId) => {
  const count = {};
  (items || []).forEach((it) => { const p = byId[String(it.id)]; const s = p && !lookExtraPiece(p) ? photoSupplier(p) : ''; if (s) count[s] = (count[s] || 0) + 1; });
  const main = Object.keys(count).sort((a, b) => count[b] - count[a] || a.localeCompare(b))[0];
  if (!main) return [];
  return (items || []).map((it) => byId[String(it.id)]).filter((p) => p && lookExtraPiece(p) && photoSupplier(p) && photoSupplier(p) !== main);
};
