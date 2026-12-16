import React, { useEffect, useMemo, useState } from 'react';
import { matchesCollectionPage, rankBySales, totalStock, flatSubCategories, subLabel, productColors, stockForColor } from '../data/catalog';
import { isFoldedPhoto } from '../data/photoShape';
import HangerRail from './HangerRail';
import ShoeOrbit from './ShoeOrbit';
import RailQuickView from './RailQuickView';
import ShopTheLook from './ShopTheLook';
import { CUTOUTS, cutoutSrc, cutoutSideSrc } from '../data/cutouts';
import { loadShowcase, showcaseNow, bagSideOn, colorKey, MAX_HANG_COLOURS } from '../showcaseStore';

// start reading the uploaded photos as soon as the app loads (the rails wait for them)
loadShowcase().catch(() => {});

// The uploaded background-free photos decide which pieces hang and in what order (pins, hidden built-ins), so the
// rails wait for them instead of showing the built-in set first and then jumping (null = still loading; 5 s at most).
const EMPTY = {};
export function useShowcase() {
  const [data, setData] = useState(() => showcaseNow());
  useEffect(() => {
    if (data) return undefined;
    let live = true;
    const t = setTimeout(() => { if (live) setData((x) => x || {}); }, 5000);
    loadShowcase().then((d) => { if (live) setData(d); }).catch(() => { if (live) setData((x) => x || {}); });
    return () => { live = false; clearTimeout(t); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return data;
}

// Home page showcase (Classic theme), above "Shop by category":
// Men rail, Shop the Look, the Shoes wheel, Women rail, then Bags / Watches / Wallets.
// Each rail shows a mix of the best sellers of its categories (not every product).
const LIMIT = 14;
const MIN = 3; // a rail with fewer products is not shown

const isKind = (name) => (p) => p.gender === name || p.category === name;
const inPage = (col, sub) => (p) => matchesCollectionPage(p, col, sub);

// best sellers of each group, taken in turn (shirt, t-shirt, jacket, shirt, ...)
// Admin → Shop Hanger Look: off = removed from the rail (comes back with "Add back"), pin = its place on the rail.
const isOff = (p, uploaded) => !!(uploaded && uploaded[String(p.id)] && uploaded[String(p.id)].off === true);
const mix = (products, groups, limit = LIMIT, uploaded = null) => {
  const lists = groups.map((g) => rankBySales(products.filter((p) => totalStock(p) > 0 && g(p) && !isOff(p, uploaded))));
  const out = [];
  const seen = new Set();
  // pieces placed in Admin (Shop the Look → Hanger Look) are always on the rail, in their place
  if (uploaded) lists.flat().filter((p) => pinOf(p, uploaded) > 0).sort((x, y) => pinOf(x, uploaded) - pinOf(y, uploaded))
    .forEach((p) => { if (!seen.has(p.id) && out.length < limit) { seen.add(p.id); out.push(p); } });
  for (let r = 0; out.length < limit && lists.some((l) => l.length > r); r += 1) {
    for (const l of lists) {
      const p = l[r];
      if (p && !seen.has(p.id) && out.length < limit) { seen.add(p.id); out.push(p); }
    }
  }
  return uploaded ? byPin(out, uploaded) : out;
};

// Background-free pictures: the built-in ones (src/data/cutouts.js, in that order) and the ones uploaded in the
// Admin product form (Firestore "showcase"; an upload replaces the built-in picture, "off" hides it).
const MIN_CUT = 4; // a rail switches to background-free pictures from this many
const CUT_LIMIT = 50; // Admin can hang up to 50 pieces on a rail (Shop the Look → Hanger Look); 25 → 50 (Evan 17 Dec 2026)
const railOf = (p) => {
  if (p.gender === 'Shoes' || p.category === 'Shoes') return 'shoes';
  if (p.gender === 'Women' && p.category !== 'Bags') return 'women';
  if (p.category === 'Ladies Jacket') return 'women';
  if (p.gender === 'Men' || p.gender === 'Winter' || p.gender === 'Jackets') return 'men';
  return null;
};
// 📌 pinned products (Admin "Pin first", showcase/{id}.pin) come first by their position; the rest keep their order
const pinOf = (p, uploaded) => Number((uploaded[String(p.pieceKey || p.id)] || {}).pin) || 0;
// A colour of a product can hang as its own piece (Hanger Look → Photo → pick the colour): showcase doc id
// "<productId>~c~<colour>" holds that colour's photo / pin / off. The piece keeps the real product id (cart, links)
// and opens on that colour; pieceKey tells the pieces apart.
// At most MAX_HANG_COLOURS hangers per product: the main piece (when it has a photo) + colour pieces, in colour order.
export { colorKey };
const BUILT_IN = new Set([...(CUTOUTS.men || []), ...(CUTOUTS.women || [])].map((c) => String(c.id)));
const mainHangs = (p, uploaded) => { const up = uploaded && uploaded[String(p.id)]; return !(up && up.off) && !!((up && up.image) || BUILT_IN.has(String(p.id))); };
const colorPieces = (p, uploaded, bag = false) => productColors(p).flatMap((c) => {
  const k = colorKey(p.id, c);
  const up = uploaded && uploaded[k];
  if (!up || !up.image || up.off || stockForColor(p, c) <= 0) return [];
  return [{ ...p, pieceKey: k, cutout: up.image, cutoutHanger: bag ? true : !!up.hanger, cutoutColor: c, cutoutExtra: up.extra || [], cutoutSide: up.side || null }];
}).slice(0, Math.max(0, MAX_HANG_COLOURS - (mainHangs(p, uploaded) ? 1 : 0)));
const byPin = (list, uploaded) => list.map((p, i) => [p, i]).sort(([a, i], [b, j]) => {
  const pa = pinOf(a, uploaded) || 1000;
  const pb = pinOf(b, uploaded) || 1000;
  return (pa - pb) || (i - j);
}).map(([p]) => p);
const cutoutsFor = (products, rail, uploaded) => {
  const inStock = (id) => products.find((x) => String(x.id) === String(id) && totalStock(x) > 0);
  const out = [];
  const seen = new Set();
  for (const c of CUTOUTS[rail] || []) {
    const p = inStock(c.id); const up = uploaded[c.id];
    if (!p || (up && up.off)) continue;
    seen.add(c.id);
    out.push(up && up.image
      ? { ...p, cutout: up.image, cutoutHanger: !!up.hanger, cutoutColor: null, cutoutExtra: up.extra || [], cutoutSide: up.side || null }
      : { ...p, cutout: cutoutSrc(c.id), cutoutHanger: !!c.hanger, cutoutColor: c.color || null, cutoutSide: c.side ? cutoutSideSrc(c.id) : null });
  }
  const extra = rankBySales(products.filter((p) => !seen.has(String(p.id)) && totalStock(p) > 0 && railOf(p) === rail
    && uploaded[String(p.id)] && uploaded[String(p.id)].image && !uploaded[String(p.id)].off));
  for (const p of extra) { const up = uploaded[String(p.id)]; out.push({ ...p, cutout: up.image, cutoutHanger: !!up.hanger, cutoutColor: null, cutoutExtra: up.extra || [], cutoutSide: up.side || null }); }
  if (rail !== 'shoes') rankBySales(products.filter((p) => totalStock(p) > 0 && railOf(p) === rail)).forEach((p) => out.push(...colorPieces(p, uploaded)));
  return byPin(out, uploaded).slice(0, CUT_LIMIT);
};

// a bag with a background-free photo (Hanger Look → Photo) hangs by its strap straight from the rail's hook (no hanger)
const withBagPhoto = (p, uploaded) => {
  const up = uploaded && uploaded[String(p.id)];
  return up && up.image && !up.off ? { ...p, cutout: up.image, cutoutHanger: true, cutoutColor: null, cutoutExtra: up.extra || [], cutoutSide: up.side || null } : p;
};
// Bags: 14 best sellers, or more (up to 50) when Admin placed more pieces
const bagLimit = (products, uploaded) => Math.min(CUT_LIMIT, Math.max(LIMIT,
  products.filter((p) => totalStock(p) > 0 && ACCESSORIES[0].pick(p) && !isOff(p, uploaded) && pinOf(p, uploaded) > 0).length));
// the Bags rail: best sellers (+ placed ones) with their hang photo, plus each colour that has its own photo
const bagsRail = (products, uploaded) => {
  const bags = rankBySales(products.filter((p) => totalStock(p) > 0 && ACCESSORIES[0].pick(p)));
  const colours = bags.flatMap((p) => colorPieces(p, uploaded, true));
  const limit = Math.min(CUT_LIMIT, Math.max(bagLimit(products, uploaded), colours.filter((x) => pinOf(x, uploaded) > 0).length + LIMIT));
  const main = mix(products, [ACCESSORIES[0].pick], bagLimit(products, uploaded), uploaded).map((p) => withBagPhoto(p, uploaded));
  return byPin([...main, ...colours], uploaded).slice(0, limit);
};
export const ACCESSORIES = [
  { key: 'Bags', label: 'Bags', pick: inPage('Women', 'Bags'), open: ['Women', 'Bags'] },
  { key: 'Watches', label: 'Watches', pick: isKind('Watches'), open: ['Watches'] },
  { key: 'Wallets', label: 'Wallets', pick: isKind('Wallets'), open: ['Wallets'] },
];

// one section of a collection (e.g. Men > T-Shirt): every in-stock product of it, best sellers first;
// the ones with a background-free picture hang first, folded shirt photos last
const withCutout = (p, uploaded) => {
  const id = String(p.id);
  const up = uploaded[id];
  if (up && up.image) return { ...p, cutout: up.image, cutoutHanger: !!up.hanger, cutoutColor: null, cutoutExtra: up.extra || [], cutoutSide: up.side || null };
  const c = [...CUTOUTS.men, ...CUTOUTS.shoes].find((x) => x.id === id);
  if (c && !(up && up.off)) return { ...p, cutout: cutoutSrc(id), cutoutHanger: !!c.hanger, cutoutColor: c.color || null, cutoutSide: c.side ? cutoutSideSrc(id) : null };
  return p;
};
const sectionItems = (products, col, sub, uploaded) => rankBySales(products.filter((p) => totalStock(p) > 0 && matchesCollectionPage(p, col, sub)))
  .map((p) => withCutout(p, uploaded))
  .sort((a, b) => ((pinOf(a, uploaded) || 1000) - (pinOf(b, uploaded) || 1000))
    || (Number(!a.cutout) - Number(!b.cutout)) || (Number(isFoldedPhoto(a)) - Number(isFoldedPhoto(b))))
  .slice(0, CUT_LIMIT);
// the sections of a collection that have products, for the picker next to the title
const sectionsOf = (products, col, skip = []) => flatSubCategories(col).filter((n) => !skip.includes(n)).map((n) => ({
  key: n, label: subLabel(n), count: products.filter((p) => totalStock(p) > 0 && matchesCollectionPage(p, col, n)).length,
})).filter((x) => x.count > 0);

const MEN_GROUPS = [inPage('Men', 'Shirt'), inPage('Men', 'T-Shirt'), inPage('Men', 'Jacket')];
const WOMEN_GROUPS = [inPage('Women', 'Saree'), inPage('Women', 'Three Piece'), inPage('Women', 'Ladies Jacket'), inPage('Women', 'Tops')];

// The pieces a Men / Women rail shows (home page and the top of that collection's page): a section = its products
// (background-free first, pinned first); no section = the background-free pieces (pinned first), else a best-seller mix.
export const collectionRailItems = (products, col, sub, uploaded) => {
  if (sub) return sectionItems(products, col, sub, uploaded);
  // fewer than MIN_CUT hanger photos: the best-seller mix, but a piece that has its hanger photo already hangs with it
  if (col === 'Men') { const cut = cutoutsFor(products, 'men', uploaded); return cut.length >= MIN_CUT ? cut : mix(products, MEN_GROUPS, LIMIT, uploaded).map((p) => withCutout(p, uploaded)); }
  if (col === 'Women') { const cut = cutoutsFor(products, 'women', uploaded); return cut.length >= MIN_CUT ? cut : mix(products, WOMEN_GROUPS, LIMIT, uploaded).map((p) => withCutout(p, uploaded)); }
  if (col === 'Bags') return bagsRail(products, uploaded);
  // the home Shoes wheel (Admin → Shop the Look → Hanger Look → Shoes)
  if (col === 'Shoes') { const cut = cutoutsFor(products, 'shoes', uploaded); return cut.length >= MIN_CUT ? cut : mix(products, [isKind('Shoes')], 12, uploaded); }
  return [];
};
// Admin: products of a rail that are not on it yet (in stock; removed ones too), to add one
export const railCandidates = (products, col, uploaded) => {
  return rankBySales(products.filter((p) => totalStock(p) > 0
    && (col === 'Bags' ? ACCESSORIES[0].pick(p) : railOf(p) === ({ Men: 'men', Women: 'women', Shoes: 'shoes' }[col]))));
};
export const RAIL_MAX = { Men: CUT_LIMIT, Women: CUT_LIMIT, Bags: CUT_LIMIT, Shoes: CUT_LIMIT };
export const railUsesCutouts = (products, col, uploaded) => col !== 'Bags' && cutoutsFor(products, { Men: 'men', Women: 'women', Shoes: 'shoes' }[col], uploaded).length >= MIN_CUT;

// The same hanging rail at the top of the Men / Women collection page (ShopView); the page lists the rest below.
// onItems(ids) tells the page which products hang here, so its grid lists them last.
export function CollectionRail({ products, collection, sub, formatPrice, addToCart, openProduct, onItems, onSeeAll }) {
  const showcase = useShowcase();
  const uploaded = showcase || EMPTY;
  const items = useMemo(() => collectionRailItems(products, collection, sub, uploaded), [products, collection, sub, uploaded]);
  const show = items.length >= MIN;
  const key = show ? items.map((p) => p.id).join(',') : '';
  useEffect(() => { if (onItems) onItems(key ? key.split(',') : []); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const [view, setView] = useState(null);
  if (!showcase) return <section aria-hidden="true" className="w-full h-[560px] sm:h-[640px]" style={{ background: collection === 'Women' ? '#ffffff' : '#f1f1f0' }} />;
  if (!show) return null;
  const women = collection === 'Women';
  return (
    <>
      <HangerRail title={women ? "Women's Collection" : "Men's Collection"} products={items} formatPrice={formatPrice}
        onOpen={(index) => setView({ index })} onShopAll={onSeeAll} full={false}
        tagline={women ? ['Saree, three piece and more.', 'Made to stand out.'] : ['Shirts, tees and jackets.', 'Picked for everyday style.']}
        variant="curve" tone={women ? 'white' : 'grey'} />
      {view && (
        <RailQuickView items={items} index={view.index} hanging setIndex={(i) => setView({ index: i })}
          onClose={() => setView(null)} formatPrice={formatPrice} addToCart={addToCart} openProduct={openProduct} />
      )}
    </>
  );
}

// lookProducts: what Shop the Look may sell (default = products; a Premium shop adds Dorzi's look pieces; null = no looks)
export default function HomeShowcase({ products, formatPrice, addToCart, openProduct, openCollection, lookBundle = true, onEditLook = null, lookProducts }) {
  const lookList = lookProducts === undefined ? products : lookProducts;
  const showcase = useShowcase();
  const uploaded = showcase || EMPTY;
  const menCut = useMemo(() => cutoutsFor(products, 'men', uploaded), [products, uploaded]);
  const womenCut = useMemo(() => cutoutsFor(products, 'women', uploaded), [products, uploaded]);
  const shoesCut = useMemo(() => cutoutsFor(products, 'shoes', uploaded), [products, uploaded]);
  const menMix = useMemo(() => mix(products, MEN_GROUPS, LIMIT, uploaded).map((p) => withCutout(p, uploaded)), [products, uploaded]);
  const men = menCut.length >= MIN_CUT ? menCut : menMix;
  const womenMix = useMemo(() => mix(products, WOMEN_GROUPS, LIMIT, uploaded).map((p) => withCutout(p, uploaded)), [products, uploaded]);
  const women = womenCut.length >= MIN_CUT ? womenCut : womenMix;
  // section picker (Men > T-Shirt, Women > Saree ...)
  const [menSub, setMenSub] = useState(null);
  const [womenSub, setWomenSub] = useState(null);
  const menSections = useMemo(() => sectionsOf(products, 'Men'), [products]);
  const womenSections = useMemo(() => sectionsOf(products, 'Women', ['Bags']), [products]);
  const menShown = useMemo(() => (menSub ? sectionItems(products, 'Men', menSub, uploaded) : men), [menSub, products, uploaded, men]);
  const womenShown = useMemo(() => (womenSub ? sectionItems(products, 'Women', womenSub, uploaded) : women), [womenSub, products, uploaded, women]);
  // only bags hang on the rail (watches and wallets are not hanger things); ACCESSORIES keeps them for other pages
  const accTabs = useMemo(() => ACCESSORIES.filter((t) => t.key === 'Bags').map((t) => ({ ...t, items: t.key === 'Bags' ? bagsRail(products, uploaded) : mix(products, [t.pick]) })).filter((t) => t.items.length >= MIN), [products, uploaded]);
  const shoesMix = useMemo(() => mix(products, [isKind('Shoes')], 12), [products]);
  const shoes = shoesCut.length >= MIN_CUT ? shoesCut : shoesMix;

  const [accKey, setAccKey] = useState(null);
  const acc = accTabs.find((t) => t.key === accKey) || accTabs[0];
  const [view, setView] = useState(null); // { items, index, hanging }

  const open = (items, hanging = true) => (index) => setView({ items, index, hanging });

  // first visit: keep the rail's place (same grey) until the uploaded photos are in, so nothing swaps in front of the visitor
  if (!showcase) return <section aria-hidden="true" className="w-full h-[640px] sm:h-[720px] lg:h-[calc(100vh-72px)]" style={{ background: '#f1f1f0' }} />;

  return (
    <>
      {men.length >= MIN && (
        <HangerRail title="Men's Collection" products={menShown} formatPrice={formatPrice} onOpen={open(menShown)} onShopAll={() => openCollection('Men', menSub)}
          tagline={['Shirts, tees and jackets.', 'Picked for everyday style.']} variant="curve" tone="grey"
          filters={menSections} filter={menSub} onFilter={setMenSub} />
      )}
      {lookList && <ShopTheLook who="men" products={lookList} formatPrice={formatPrice} addToCart={addToCart} openProduct={openProduct} bundle={lookBundle} onEdit={onEditLook} />}
      {/* the shoes wheel right after the looks (finish the outfit), then Women and Accessories */}
      {shoes.length >= MIN && (
        <ShoeOrbit products={shoes} formatPrice={formatPrice} onOpen={open(shoes, false)} addToCart={addToCart} onShopAll={() => openCollection('Shoes')} />
      )}
      {women.length >= MIN && (
        <HangerRail title="Women's Collection" products={womenShown} formatPrice={formatPrice} onOpen={open(womenShown)} onShopAll={() => openCollection('Women', womenSub)}
          tagline={['Saree, three piece and more.', 'Made to stand out.']} variant="curve" tone="white"
          filters={womenSections} filter={womenSub} onFilter={setWomenSub} />
      )}
      {/* women's looks (a woman holding her bag out) right after the Women rail, before the Bags / Accessories rail */}
      {lookList && <ShopTheLook who="women" products={lookList} formatPrice={formatPrice} addToCart={addToCart} openProduct={openProduct} bundle={lookBundle} onEdit={onEditLook} />}
      {acc && (
        <HangerRail label="FINISH THE LOOK" title="Bags" products={acc.items} formatPrice={formatPrice} onOpen={open(acc.items)}
          onShopAll={() => openCollection(...acc.open)} tagline={['Bags that finish the look.', 'The last detail counts.']}
          variant={acc.key === 'Bags' ? 'straight' : 'curve'} hook={acc.key === 'Bags' ? 'straight' : 'wire'} sideView={acc.key === 'Bags' && bagSideOn(uploaded)}
          tone="blue" card="square" tabs={accTabs.length > 1 ? accTabs : null} activeTab={acc.key} onTab={setAccKey} />
      )}
      {/* couple looks (him + her, 15% off) in their own section below Bags; Men's / Women's looks link down here */}
      {lookList && <ShopTheLook who="couple" products={lookList} formatPrice={formatPrice} addToCart={addToCart} openProduct={openProduct} bundle={lookBundle} onEdit={onEditLook} />}

      {view && (
        <RailQuickView items={view.items} index={view.index} hanging={view.hanging} setIndex={(i) => setView((v) => ({ ...v, index: i }))}
          onClose={() => setView(null)} formatPrice={formatPrice} addToCart={addToCart} openProduct={openProduct} />
      )}
    </>
  );
}
