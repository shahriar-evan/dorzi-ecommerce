import React, { useEffect, useState } from 'react';
import { signInWithEmailAndPassword, createUserWithEmailAndPassword, updateProfile, sendPasswordResetEmail, sendEmailVerification } from 'firebase/auth';
import { auth } from '../firebase';

// Sign-in box for the Facebook / Instagram / Messenger app browser (Google sign-in does not work there):
// email + password (Sign in / Create account) on the spot, or "Sign in with Google" = open the page in Chrome.
// askInAppSignIn({ onGoogle, android }) resolves with the sign-in result ({ user }) or null (closed / went to Chrome).
let current = null;
let listeners = [];
const emit = () => listeners.forEach((fn) => fn(current));

export function askInAppSignIn(opts = {}) {
  return new Promise((resolve) => {
    if (current) current.resolve(null);
    current = { id: Date.now(), ...opts, resolve };
    emit();
  });
}

const ERRORS = {
  'auth/invalid-credential': 'Wrong email or password. · ইমেইল বা পাসওয়ার্ড ভুল।',
  'auth/wrong-password': 'Wrong email or password. · ইমেইল বা পাসওয়ার্ড ভুল।',
  'auth/user-not-found': 'No account with this email. Tap "Create account". · এই ইমেইলে কোনো অ্যাকাউন্ট নেই।',
  'auth/invalid-email': 'Please enter a correct email. · সঠিক ইমেইল দিন।',
  'auth/email-already-in-use': 'This email already has an account. Tap "Sign in" (or sign in with Google). · এই ইমেইলে আগেই অ্যাকাউন্ট আছে।',
  'auth/weak-password': 'Password must be at least 6 characters. · পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের দিন।',
  'auth/too-many-requests': 'Too many tries. Please wait a few minutes. · কিছুক্ষণ পরে আবার চেষ্টা করুন।',
  'auth/network-request-failed': 'No internet connection. Please try again. · ইন্টারনেট সংযোগ দেখুন।',
  'auth/operation-not-allowed': 'Email sign-in is not available right now. Please use Google. · এখন ইমেইল দিয়ে সাইন ইন বন্ধ।',
};
const errText = (e) => ERRORS[e && e.code] || ('Could not sign in: ' + ((e && e.message) || 'please try again'));

export default function InAppSignIn({ isDarkMode }) {
  const [req, setReq] = useState(current);
  const [mode, setMode] = useState('signin'); // signin | create
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null); // { type: 'err' | 'ok', text }

  useEffect(() => {
    listeners.push(setReq);
    return () => { listeners = listeners.filter((l) => l !== setReq); };
  }, []);
  useEffect(() => { setMsg(null); setBusy(false); setPassword(''); }, [req && req.id]);

  if (!req) return null;

  const finish = (value) => {
    const r = current; current = null; emit();
    if (r) r.resolve(value);
  };
  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const em = email.trim();
    if (!em || !password) { setMsg({ type: 'err', text: 'Enter your email and password. · ইমেইল ও পাসওয়ার্ড দিন।' }); return; }
    if (mode === 'create' && !name.trim()) { setMsg({ type: 'err', text: 'Enter your name. · আপনার নাম দিন।' }); return; }
    setBusy(true); setMsg(null);
    try {
      if (mode === 'create') {
        const res = await createUserWithEmailAndPassword(auth, em, password);
        try { await updateProfile(res.user, { displayName: name.trim().slice(0, 60) }); } catch (er) { /* ignore */ }
        try { await sendEmailVerification(res.user); } catch (er) { /* ignore */ }
        finish(res);
      } else {
        finish(await signInWithEmailAndPassword(auth, em, password));
      }
    } catch (er) {
      setMsg({ type: 'err', text: errText(er) });
      setBusy(false);
    }
  };
  const forgot = async () => {
    const em = email.trim();
    if (!em) { setMsg({ type: 'err', text: 'Type your email first, then tap "Forgot password?". · আগে ইমেইল লিখুন।' }); return; }
    try {
      await sendPasswordResetEmail(auth, em);
      setMsg({ type: 'ok', text: 'If this email has an account, a password reset link was sent. Check your inbox. · ইমেইলে পাসওয়ার্ড রিসেট লিংক পাঠানো হয়েছে।' });
    } catch (er) { setMsg({ type: 'err', text: errText(er) }); }
  };
  const google = () => { const go = req.onGoogle; finish(null); if (go) go(); };

  const field = `w-full rounded-xl border px-4 py-3 text-[15px] outline-none transition focus:ring-2 focus:ring-[#D4AF37]/40 focus:border-[#D4AF37] ${isDarkMode ? 'bg-[#0e0e13] border-white/15 text-white placeholder-gray-500' : 'bg-gray-50 border-gray-300 text-black placeholder-gray-400'}`;
  const tab = (on) => `flex-1 py-2.5 rounded-lg text-xs font-bold uppercase tracking-[0.12em] transition ${on ? 'text-black shadow' : isDarkMode ? 'text-gray-400' : 'text-gray-500'}`;
  const gold = 'linear-gradient(135deg,#F2D675,#D4AF37 55%,#B8932A)';

  return (
    <div className="fixed inset-0 z-[320] flex items-center justify-center px-4 py-6 overflow-y-auto" role="dialog" aria-modal="true" aria-label="Sign in"
      style={{ background: 'rgba(0,0,0,.6)', backdropFilter: 'blur(6px)' }} onClick={() => finish(null)}>
      <div onClick={(e) => e.stopPropagation()}
        className={`relative w-full max-w-sm my-auto rounded-2xl overflow-hidden px-6 pt-7 pb-6 border shadow-2xl ${isDarkMode ? 'bg-[#15151a] border-white/10 text-white' : 'bg-white border-black/5 text-gray-900'}`}>
        <div className="absolute top-0 left-0 right-0 h-1" style={{ background: 'linear-gradient(90deg, transparent, #D4AF37, transparent)' }} />
        <button type="button" onClick={() => finish(null)} aria-label="Close"
          className={`absolute top-3 right-3 w-9 h-9 rounded-full flex items-center justify-center text-xl leading-none ${isDarkMode ? 'text-gray-400 hover:bg-white/5' : 'text-gray-500 hover:bg-gray-100'}`}>×</button>

        <p className="text-center text-[11px] font-bold uppercase tracking-[0.25em] mb-1 text-[#D4AF37]">{mode === 'create' ? 'Create account' : 'Sign in'}</p>
        <p className={`text-center text-[13px] leading-snug mb-4 ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>
          {mode === 'create' ? 'Make a Dorzi account with your email.' : 'Sign in with your email and password.'}<br />
          {mode === 'create' ? 'ইমেইল দিয়ে নতুন অ্যাকাউন্ট খুলুন।' : 'ইমেইল ও পাসওয়ার্ড দিয়ে সাইন ইন করুন।'}
        </p>

        <div className={`flex gap-1 p-1 rounded-xl mb-4 ${isDarkMode ? 'bg-white/5' : 'bg-gray-100'}`}>
          <button type="button" onClick={() => { setMode('signin'); setMsg(null); }} className={tab(mode === 'signin')} style={mode === 'signin' ? { background: gold } : undefined}>Sign in</button>
          <button type="button" onClick={() => { setMode('create'); setMsg(null); }} className={tab(mode === 'create')} style={mode === 'create' ? { background: gold } : undefined}>Create account</button>
        </div>

        <form onSubmit={submit} className="space-y-3">
          {mode === 'create' && (
            <input type="text" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name · আপনার নাম" className={field} />
          )}
          <input type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className={field} />
          <input type="password" autoComplete={mode === 'create' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)}
            placeholder={mode === 'create' ? 'Password (at least 6 characters)' : 'Password'} className={field} />
          {mode === 'signin' && (
            <div className="text-right -mt-1">
              <button type="button" onClick={forgot} className="text-xs font-semibold text-[#D4AF37] hover:underline">Forgot password?</button>
            </div>
          )}
          {msg && (
            <p className={`text-[13px] leading-snug rounded-lg px-3 py-2 ${msg.type === 'ok'
              ? (isDarkMode ? 'bg-emerald-500/10 text-emerald-400' : 'bg-emerald-50 text-emerald-700')
              : (isDarkMode ? 'bg-red-500/10 text-red-400' : 'bg-red-50 text-red-600')}`}>{msg.text}</p>
          )}
          <button type="submit" disabled={busy}
            className="w-full py-3.5 rounded-xl text-xs font-bold uppercase tracking-[0.18em] text-black transition hover:brightness-105 active:scale-[.98] disabled:opacity-60"
            style={{ background: gold, boxShadow: '0 8px 20px rgba(212,175,55,.35)' }}>
            {busy ? 'Please wait…' : mode === 'create' ? 'Create account' : 'Sign in'}
          </button>
        </form>

        <div className="my-5 flex items-center gap-3">
          <span className={`h-px flex-1 ${isDarkMode ? 'bg-white/10' : 'bg-gray-200'}`} />
          <span className={`text-[11px] font-semibold uppercase tracking-[0.2em] ${isDarkMode ? 'text-gray-500' : 'text-gray-400'}`}>or</span>
          <span className={`h-px flex-1 ${isDarkMode ? 'bg-white/10' : 'bg-gray-200'}`} />
        </div>

        <button type="button" onClick={google}
          className={`w-full py-3 rounded-xl border text-sm font-semibold inline-flex items-center justify-center gap-2.5 transition active:scale-[.98] ${isDarkMode ? 'border-white/15 hover:bg-white/5' : 'border-gray-300 hover:bg-gray-50'}`}>
          <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
            <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
            <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
            <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
            <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
          </svg>
          Sign in with Google
        </button>
        <p className={`mt-2 text-center text-[11px] leading-snug ${isDarkMode ? 'text-gray-500' : 'text-gray-400'}`}>
          {req.android ? 'Opens Chrome and goes to Google sign-in. · Chrome-এ খুলে Google সাইন ইনে যাবে।' : 'Copies the link to open in Safari, then Google sign-in. · লিংক কপি হবে, Safari-তে খুলুন।'}
        </p>
      </div>
    </div>
  );
}
