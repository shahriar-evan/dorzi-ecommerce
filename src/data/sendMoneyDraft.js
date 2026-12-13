// bKash Send Money box at checkout: kept in this tab (sessionStorage) for 2 hours while it is open, so a customer
// who goes to the bKash app and comes back (even if the phone reloaded the page) finds the checkout as they left it.
export const SEND_MONEY_KEY = 'dorzi_sendmoney';
export function readSendMoneyDraft() {
  try {
    const d = JSON.parse(sessionStorage.getItem(SEND_MONEY_KEY) || 'null');
    return d && Date.now() - Number(d.at) < 2 * 3600e3 ? d : null;
  } catch (e) { return null; }
}
export function saveSendMoneyDraft(form) {
  try { sessionStorage.setItem(SEND_MONEY_KEY, JSON.stringify({ at: Date.now(), form })); } catch (e) { /* ignore */ }
}
export function clearSendMoneyDraft() { try { sessionStorage.removeItem(SEND_MONEY_KEY); } catch (e) { /* ignore */ } }
