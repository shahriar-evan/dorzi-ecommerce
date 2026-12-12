// Google sign-in for the whole site. Inside the Facebook / Instagram / Messenger app browser Google sign-in does not
// work (no Google account there, and Google blocks sign-in in app browsers), so there the visitor is asked to open
// the page in Chrome (Android opens it straight away) or Safari (iPhone: link copied + where to tap).
import { signInWithPopup } from 'firebase/auth';
import { askConfirm, showAlert } from './components/AlertCenter';

export const inAppBrowser = () => {
  try { return /FBAN|FBAV|FB_IAB|FBIOS|FB4A|Instagram|Messenger|MessengerLite|Line\/|MicroMessenger|TikTok|musical_ly|Bytedance/i.test(navigator.userAgent || ''); }
  catch (e) { return false; }
};
const isAndroid = () => /Android/i.test(navigator.userAgent || '');

// the same page in the phone's real browser; sell=1 opens the shop plans page again
function openInBrowser(path) {
  const url = new URL(path || (window.location.pathname + window.location.search), window.location.origin);
  if (isAndroid()) {
    const fallback = encodeURIComponent(url.href);
    window.location.href = `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${fallback};end`;
    return;
  }
  try { navigator.clipboard.writeText(url.href); } catch (e) { /* ignore */ }
  showAlert('Link copied. Tap ••• (top right) and choose "Open in browser" (or paste the link in Safari).\n\nলিংক কপি হয়েছে। উপরে ডানে ••• চেপে "Open in browser" বেছে নিন (বা Safari-তে লিংকটা পেস্ট করুন)।');
}

// throws { code: 'auth/popup-closed-by-user' } when the visitor is sent to the real browser, so callers stay quiet
export async function googleSignIn(auth, provider, { openPath } = {}) {
  if (inAppBrowser()) {
    const go = await askConfirm(
      'Google sign-in does not work inside the Facebook / Instagram app. Open this page in your browser and tap again.\n\nFacebook / Instagram অ্যাপের ভেতরে Google দিয়ে সাইন ইন হয় না। ব্রাউজারে খুলে আবার চাপুন।',
      { confirmText: isAndroid() ? 'Open in Chrome' : 'Copy link', cancelText: 'Cancel', danger: false },
    );
    if (go) openInBrowser(openPath);
    const err = new Error('Open in browser'); err.code = 'auth/popup-closed-by-user';
    throw err;
  }
  return signInWithPopup(auth, provider);
}
