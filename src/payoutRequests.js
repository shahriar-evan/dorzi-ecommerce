import { getApp } from "firebase/app";
import { getFirestore, collection, doc, setDoc, updateDoc, deleteDoc, onSnapshot, query, where } from "firebase/firestore";
import "./firebase";

const db = getFirestore(getApp());

// Seller payout requests: the seller writes an amount, picks one of their payout accounts and confirms, once a cycle.
// payoutRequests/{uid}_{cycle} = { uid, email, name, amount, account, accountLabel, cycle, status, at, note?, decidedAt?, decidedBy? }
// cycle: 'W2026-12-07' (the Monday of that week, Premium = weekly payout) or 'M2026-12' (that month, Basic / Pro).
// The seller creates and reads their own (and may cancel one that is not paid); the Owner reads all and marks paid / rejected.

const BD_OFFSET = 6 * 3600 * 1000; // Bangladesh time, UTC+6
const pad = (n) => String(n).padStart(2, "0");

export function payoutCycle(weekly, now = Date.now()) {
  const d = new Date(now + BD_OFFSET);
  if (!weekly) return `M${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
  const back = (d.getUTCDay() + 6) % 7; // days since Monday
  const m = new Date(d.getTime() - back * 86400000);
  return `W${m.getUTCFullYear()}-${pad(m.getUTCMonth() + 1)}-${pad(m.getUTCDate())}`;
}

// when the next cycle opens (next Monday / the 1st of next month), as 'YYYY-MM-DD' in Bangladesh time
export function nextCycleDate(weekly, now = Date.now()) {
  const d = new Date(now + BD_OFFSET);
  if (!weekly) {
    const n = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
    return `${n.getUTCFullYear()}-${pad(n.getUTCMonth() + 1)}-01`;
  }
  const ahead = 7 - ((d.getUTCDay() + 6) % 7);
  const n = new Date(d.getTime() + ahead * 86400000);
  return `${n.getUTCFullYear()}-${pad(n.getUTCMonth() + 1)}-${pad(n.getUTCDate())}`;
}

export function watchMyPayoutRequests(uid, onData, onError) {
  if (!uid) { onData([]); return () => {}; }
  return onSnapshot(query(collection(db, "payoutRequests"), where("uid", "==", uid)),
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), (err) => onError && onError(err));
}

export function watchAllPayoutRequests(onData, onError) {
  return onSnapshot(collection(db, "payoutRequests"),
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), (err) => onError && onError(err));
}

export async function requestPayout({ uid, email, name, amount, account, accountLabel, weekly }) {
  const cycle = payoutCycle(weekly);
  await setDoc(doc(db, "payoutRequests", `${uid}_${cycle}`), {
    uid,
    email: String(email || "").toLowerCase(),
    name: String(name || "").slice(0, 100),
    amount: Math.round(Number(amount)),
    account,
    accountLabel: String(accountLabel || "").slice(0, 120),
    cycle,
    status: "pending",
    at: new Date().toISOString(),
  });
}

export const cancelPayoutRequest = (id) => deleteDoc(doc(db, "payoutRequests", id));

export const decidePayoutRequest = (id, status, note, staff) => updateDoc(doc(db, "payoutRequests", id), {
  status, note: String(note || "").slice(0, 200), decidedAt: new Date().toISOString(), decidedBy: (staff && staff.email) || "",
});

// What the seller sees of their own payout accounts (masked), so they can pick one in a request.
// payoutAccounts/{uid} = { list: [{ key: 'bkash1' | 'bkash2' | 'bank1' | 'bank2', label }], updatedAt }
export const ACCOUNT_KEYS = ["bkash1", "bkash2", "bank1", "bank2"];
export const GENERIC_ACCOUNTS = [
  { key: "bkash1", label: "bKash number 1" }, { key: "bkash2", label: "bKash number 2" },
  { key: "bank1", label: "Bank account 1" }, { key: "bank2", label: "Bank account 2" },
];

export const savePayoutAccounts = (uid, list) => setDoc(doc(db, "payoutAccounts", uid), {
  list: list.slice(0, 4).map((x) => ({ key: x.key, label: String(x.label).slice(0, 120) })),
  updatedAt: new Date().toISOString(),
});

export function watchPayoutAccounts(uid, onData) {
  if (!uid) { onData(null); return () => {}; }
  return onSnapshot(doc(db, "payoutAccounts", uid), (s) => onData(s.exists() ? s.data().list || [] : null), () => onData(null));
}

// the real account details for a request, from the Owner's copy of sellerPayout/{uid}
export function accountDetails(p, key) {
  if (!p) return "";
  if (key === "bkash1") return p.bkash ? `bKash ${p.bkash}${p.bkashName ? ` (${p.bkashName})` : ""}` : "";
  if (key === "bkash2") return p.bkash2 ? `bKash ${p.bkash2}${p.bkash2Name ? ` (${p.bkash2Name})` : ""}` : "";
  const b = (p.banks || [])[key === "bank2" ? 1 : 0];
  return b ? `${b.bank} · ${b.account} · ${b.holder} · ${b.branch}${b.routing ? ` · routing ${b.routing}` : ""}` : "";
}
