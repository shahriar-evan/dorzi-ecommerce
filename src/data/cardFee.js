// Card payments (ShadhinPay → Stripe, ~8.2% of what the customer pays) cost much more than bKash, so the customer pays
// the card charge on top. 9% covers Stripe's cut in full (8.2% is taken from the amount INCLUDING the fee).
// Card is only for Online Payment (the whole order); Cash on Delivery's delivery charge is bKash only. Shared by the checkout page and the server (api/_shadhinpay.js),
// so change the numbers here only.
export const CARD_MIN_TOTAL = 0; // ৳: card is offered when the online amount is at least this (0 = any order)
export const CARD_FEE_PCT = 9; // %: added to the amount when paying by card (Evan, 4 Dec 2026)

export const cardAllowed = (amount) => Number(amount) > 0 && Number(amount) >= CARD_MIN_TOTAL;
// whole taka, rounded up
export const cardFeeFor = (amount) => Math.ceil((Number(amount) || 0) * CARD_FEE_PCT / 100);
