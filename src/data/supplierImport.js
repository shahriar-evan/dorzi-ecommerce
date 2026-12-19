// Admin > Supplier Import: turns one dropshipping.com.bd product into a Dorzi product (always "pending").
import { flatSubCategories, hasSubCategories } from './catalog.js';

export const SUPPLIER_NAME = 'dropshipping.com.bd';
export const IMPORT_COMMISSION = 15; // same as the earlier supplier imports
const STOCK_EACH = 50; // the supplier gives no piece count ("on their site = can be ordered"); the nightly check takes sold-out ones off

const GENDERS = ['Men', 'Women', 'Winter', 'Shoes', 'Watches', 'Wallets'];
export const importSections = GENDERS;
export const importCategories = (gender) => (hasSubCategories(gender) ? flatSubCategories(gender) : [gender]);

const RULES = [
  [/earring|jhumka|bracelet|necklace|pendant|jewel|chain|gift set/i, '', ''],
  [/hoodie/i, 'Winter', 'Hoodie'], [/sweat\s*shirt/i, 'Winter', 'Sweatshirt'], [/sweater|cardigan/i, 'Winter', 'Sweater'],
  [/varsity/i, 'Winter', 'Varsity Jacket'], [/denim jacket/i, 'Winter', 'Denim Jacket'], [/padd(ing|ed)|puffer/i, 'Winter', 'Padding Jacket'],
  [/overcoat|blazer/i, 'Winter', 'Overcoat'],
  [/saree|sari\b|sharee/i, 'Women', 'Saree'], [/three[\s-]*piece|3[\s-]*(pcs|piece)|salwar|kameez/i, 'Women', 'Three Piece'],
  [/bork?ha|borka|burqa|abaya|khimar/i, 'Women', 'Borka'], [/hijab|orna\b|scarf/i, 'Women', 'Hijab'],
  [/hand\s*bag|shoulder bag|ladies bag|tote/i, 'Women', 'Bags'],
  [/\bwatch(es)?\b/i, 'Watches', 'Watches'], [/wallet|money\s*bag/i, 'Wallets', 'Wallets'], [/shoe|sneaker|loafer|sandal/i, 'Shoes', 'Shoes'],
  [/pun?jabi|panjabi/i, 'Men', 'Punjabi'], [/katua|fatua/i, 'Men', 'Katua'], [/jogger|trouser|track\s*(suit|pant)/i, 'Men', 'Joggers & Sweats'],
  [/pant|jeans|gabardine/i, 'Men', 'Pant'], [/jacket/i, 'Men', 'Jacket'], [/\bt[\s-]*shirt|\bpolo\b/i, 'Men', 'T-Shirt'], [/\bshirt/i, 'Men', 'Shirt'],
];
// copies of these names are common at the supplier (checked together with BRAND_WORDS in src/sellers.js)
export const MORE_BRANDS = ['rado', 'mercedes', 'bmw', 'casio', 'omega', 'tissot', 'fossil', 'lacoste', 'tommy', 'calvin klein', 'ralph lauren', 'jordan', 'new balance', 'converse', 'vans', 'louis', 'patek', 'hublot', 'cartier', 'seiko', 'ferrari'];
const FASHION = /fashion|winter/i;
export const isFashion = (p) => FASHION.test(p.category);

// best guess from the name; the Owner can change both before adding. No match (jewellery, gift sets...) = empty: must be chosen
export function guessPlace(p) {
  const hit = RULES.find(([re]) => re.test(p.name));
  let [gender, category] = hit ? [hit[1], hit[2]] : ['', ''];
  const ladies = /women|ladies|girl/i.test(`${p.category} ${p.name}`);
  if (ladies && gender === 'Men') { gender = 'Women'; category = category === 'Jacket' ? 'Ladies Jacket' : category === 'T-Shirt' ? 'T-Shirt' : 'Tops'; }
  return { gender, category };
}

// their suggested price, but never under buying price × 1.3 (Dorzi's markup rule)
export const minPrice = (cost) => Math.ceil(Math.round(Number(cost) * 130) / 100);
export const startPrice = (p) => Math.max(Number(p.suggested) || 0, minPrice(p.cost));

const isColour = (v) => /colou?r/i.test(v.attribute);
const uniq = (list) => [...new Set(list.map((x) => String(x || '').trim()).filter(Boolean))];

// why a product cannot be added by itself ('' = fine)
export function importProblem(p) {
  if (!(Number(p.cost) > 0)) return 'No buying price';
  if (!p.images.length) return 'No photo';
  if (!p.link) return 'No supplier link';
  if (p.inStock === false) return 'Out of stock at the supplier';
  // one order line takes one variant id, so size + colour together cannot be ordered through their API
  if (p.variants.some(isColour) && p.variants.some((v) => !isColour(v))) return 'Has sizes and colours together: add it by hand';
  return '';
}

export function buildImport(p, { id, name, gender, category, price }, staff) {
  const colors = uniq(p.variants.filter(isColour).map((v) => v.value)).slice(0, 30);
  const sizes = uniq(p.variants.filter((v) => !isColour(v)).map((v) => v.value)).slice(0, 30);
  const images = uniq(p.images).slice(0, 6);
  const product = {
    id, name: String(name).trim().slice(0, 150), category, gender, alsoShowIn: [],
    price: Math.round(Number(price)), originalPrice: 0, stockText: 'In Stock',
    image: images[0], images, description: p.details || '',
    colors, sizes: sizes.length ? sizes : ['Standard'],
    ...(sizes.length ? { sizeStock: Object.fromEntries(sizes.map((s) => [s, STOCK_EACH])) } : {}),
    ...(colors.length ? { colorStock: Object.fromEntries(colors.map((c) => [`|${c}`, STOCK_EACH])) } : {}),
    stock: STOCK_EACH * Math.max(1, sizes.length, colors.length),
    isNew: true, isFeatured: false, isBestSeller: false,
    addedBy: String(staff.email || '').toLowerCase(), addedByName: staff.name || staff.email || '', addedByRole: 'owner',
    status: 'pending', createdAt: new Date().toISOString(),
  };
  const cost = { supplierName: SUPPLIER_NAME, supplierCost: Number(p.cost), supplierLink: p.link };
  return { product, cost, profit: product.price - Number(p.cost) };
}
