// Google sign-in for the whole site. Inside the Facebook / Instagram / Messenger app browser Google sign-in does not
// work (no Google account there, and Google blocks sign-in in app browsers), so there a sign-in box opens instead
// (InAppSignIn.jsx): email + password (Sign in / Create account) right there, or "Sign in with Google", which opens
// the page in Chrome (Android straight away; iPhone: link copied + where to tap) with ?gsi=1, and that page goes
// straight on to Google (autoGoogleFromLink).
import { signInWithPopup, signInWithRedirect } from 'firebase/auth';
import { showAlert } from './components/AlertCenter';
import { askInAppSignIn } from './components/InAppSignIn';

export const inAppBrowser = () => {
  try { return /FBAN|FBAV|FB_IAB|FBIOS|FB4A|Instagram|Messenger|MessengerLite|Line\/|MicroMessenger|TikTok|musical_ly|Bytedance/i.test(navigator.userAgent || ''); }
  catch (e) { return false; }
};
export const isAndroid = () => /Android/i.test(navigator.userAgent || '');

// the same page in the phone's real browser, with gsi=1 so it goes on to Google sign-in by itself
export function openInBrowser(path) {
  const url = new URL(path || (window.location.pathname + window.location.search), window.location.origin);
  url.searchParams.set('gsi', '1');
  if (isAndroid()) {
    const fallback = encodeURIComponent(url.href);
    window.location.href = `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${fallback};end`;
    return;
  }
  try { navigator.clipboard.writeText(url.href); } catch (e) { /* ignore */ }
  showAlert('Link copied. Tap ••• (top right) and choose "Open in browser" (or paste the link in Safari).\n\nলিংক কপি হয়েছে। উপরে ডানে ••• চেপে "Open in browser" বেছে নিন (বা Safari-তে লিংকটা পেস্ট করুন)।');
}

// Sign-in result like signInWithPopup's ({ user }). In an app browser: the email / password result, or throws
// { code: 'auth/popup-closed-by-user' } when the box is closed or the visitor goes to Chrome, so callers stay quiet.
export async function googleSignIn(auth, provider, { openPath } = {}) {
  if (inAppBrowser()) {
    const result = await askInAppSignIn({ onGoogle: () => openInBrowser(openPath), android: isAndroid() });
    if (result) return result;
    const err = new Error('Sign-in closed'); err.code = 'auth/popup-closed-by-user';
    throw err;
  }
  return signInWithPopup(auth, provider);
}

// read once at start-up (before the URL is cleaned): did this page come from the app browser's "Sign in with Google"?
export const cameForGoogle = () => {
  try { return new URLSearchParams(window.location.search).get('gsi') === '1'; } catch (e) { return false; }
};

// removes gsi=1 from the address and, if nobody is signed in yet, goes straight to Google (a redirect needs no tap,
// a popup would be blocked). Google brings the visitor back to the same page, signed in.
export async function autoGoogleFromLink(auth, provider) {
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('gsi');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  } catch (e) { /* ignore */ }
  if (inAppBrowser()) return;
  try { await auth.authStateReady(); } catch (e) { /* ignore */ }
  if (auth.currentUser) return;
  try { await signInWithRedirect(auth, provider); } catch (e) { console.warn('Google sign-in not opened:', e && e.message); }
}
