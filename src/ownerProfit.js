import { useSyncExternalStore } from 'react';

// Owner only: supplier costs for the profit line on product cards (PriceTag with a productId).
// App sets the map while the Owner is signed in to Admin and clears it (null) for everyone else,
// so Managers / Admins / customers never see a profit (hard rule 1).
let costs = null;
const subs = new Set();
export function setOwnerCosts(map) {
  const next = map && Object.keys(map).length ? map : null;
  if (next === costs) return;
  costs = next;
  subs.forEach((f) => f());
}
const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
export const useOwnerCosts = () => useSyncExternalStore(subscribe, () => costs, () => null);

// Highest cost of the product (all colours), so the card shows the smallest profit per piece
export function maxCost(sup) {
  if (!sup) return 0;
  const all = [Number(sup.supplierCost) || 0, ...Object.values(sup.colorCosts || {}).map(Number).filter((n) => n > 0)];
  return Math.max(0, ...all);
}
