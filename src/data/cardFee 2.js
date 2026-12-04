// Card payments (ShadhinPay → Stripe) cost much more than bKash, so the card button only shows on bigger orders
// and the customer pays the extra card charge on top. Shared by the checkout page and the server (api/_shadhinpay.js),
// so change the numbers here only.
export const CARD_MIN_TOTAL = 5000; // ৳: card is offered when the online amount is at least this
export const CARD_FEE_PCT = 6; // %: added to the amount when paying by card (Stripe ~8.2% vs bKash ~2.1%)

export const cardAllowed = (amount) => Number(amount) >= CARD_MIN_TOTAL;
// whole taka, rounded up
export const cardFeeFor = (amount) => Math.ceil((Number(amount) || 0) * CARD_FEE_PCT / 100);
