import React, { useEffect, useRef, useState } from 'react';
import { getShowcase, MAX_HANG_COLOURS } from '../showcaseStore';
import { prepareShowcaseImage, urlToShowcaseImage, keyBgToShowcase, pickKeyColour, mirrorShowcaseImage } from '../utils/showcaseImage';
import { makeAiPhoto } from '../aiPhoto';
import { thumb } from './Img';
import { CUTOUTS, cutoutSrc, cutoutSideSrc } from '../data/cutouts';

// Admin product form: the background-free "home page photo" of a product (hanging rail / shoe wheel)
// plus up to 3 more angles (back, side) for the quick view.
// value = the pending change kept in the form until Save / Update:
//   null (no change), { image (front), side, hanger, extra: [] }, { off: true } (hide built-in), { remove: true } (delete uploaded).
// A transparent PNG / WebP uploaded as the main or a colour photo is added here by itself (see addAutoShowcase).
export const MAX_EXTRA = 3;
const builtIn = (id) => [...CUTOUTS.men, ...CUTOUTS.shoes, ...(CUTOUTS.shoeWall || [])].find((c) => c.id === String(id)) || null;

// a transparent main / colour / more photo was uploaded: first one = home page photo, then the extra angles
export const addAutoShowcase = (value, url) => {
  if (value && value.image) {
    const extra = value.extra || [];
    if (value.image === url || extra.includes(url) || extra.length >= MAX_EXTRA) return value;
    return { ...value, extra: [...extra, url] };
  }
  return { image: url, hanger: false, extra: [], auto: true };
};

// drag = { slot, onDrop(from, to), over, setOver } lets a photo be dragged onto another one to swap them (FRONT / SIDE / More)
const Thumb = ({ src, onRemove, big, onOpen, drag }) => (
  <div onDoubleClick={src && onOpen ? () => onOpen(src) : undefined} title={src && onOpen ? (drag ? 'Drag onto another photo to swap · double-click to see it big' : 'Double-click to see it big') : undefined}
    draggable={!!(drag && src)}
    onDragStart={drag && src ? (e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-showcase-slot', drag.slot); e.dataTransfer.setData('text/x-showcase-src', src); } : undefined}
    onDragOver={drag ? (e) => { if (e.dataTransfer.types.includes('text/x-showcase-slot')) { e.preventDefault(); drag.setOver(drag.slot); } } : undefined}
    onDragLeave={drag ? () => drag.setOver((o) => (o === drag.slot ? null : o)) : undefined}
    onDrop={drag ? (e) => { e.preventDefault(); drag.setOver(null); const from = e.dataTransfer.getData('text/x-showcase-slot'); if (from && from !== drag.slot) drag.onDrop(from, drag.slot); } : undefined}
    className={`relative ${big ? 'h-36 w-32' : 'h-20 w-16'} shrink-0 rounded border ${drag && drag.over === drag.slot ? 'border-[#D4AF37] ring-2 ring-[#D4AF37]' : 'border-gray-200'} flex items-center justify-center overflow-hidden ${src && drag ? 'cursor-grab' : src && onOpen ? 'cursor-zoom-in' : ''}`}
    style={{ backgroundColor: '#f1f1f0', backgroundImage: 'linear-gradient(45deg,#e4e4e2 25%,transparent 25%,transparent 75%,#e4e4e2 75%),linear-gradient(45deg,#e4e4e2 25%,transparent 25%,transparent 75%,#e4e4e2 75%)', backgroundSize: '16px 16px', backgroundPosition: '0 0,8px 8px' }}>
    {src ? <img src={src} alt="" className="max-h-full max-w-full object-contain" /> : <span className="text-[11px] text-gray-400 px-2 text-center">No home page photo</span>}
    {onRemove && (
      <button type="button" onClick={onRemove} aria-label="Remove this photo"
        className="absolute right-0.5 top-0.5 h-5 w-5 rounded-full bg-white/90 text-red-500 text-xs font-bold shadow">×</button>
    )}
  </div>
);

const LINKS = {
  key: 'https://aistudio.google.com/apikey',
  billing: 'https://console.cloud.google.com/billing',
  usage: 'https://aistudio.google.com/usage',
  vercel: 'https://vercel.com/shahriar-evans-projects/dorzi-ecommerce/settings/environment-variables',
  orCredits: 'https://openrouter.ai/settings/credits',
  orKeys: 'https://openrouter.ai/settings/keys',
};
const A = ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer" className="font-semibold text-[#B8921F] underline">{children}</a>;

// sources = the product's photos in the form (main, colour, more); kind = 'garment' | 'shoe' | 'bag' | 'saree'
// sourceNames = { photo url: colour name } (helps pick the AI background colour when a photo cannot be read)
// color + onAiForColor (Hanger Look): an AI photo made from another colour's photo is saved as that colour's own piece
// which AI prompt a product uses: shoe, bag, saree, long (borka / abaya / gown: full length), panjabi (band collar, no hood), else garment
export function aiKind(p = {}, shoes = false) {
  const cat = String(p.category || '');
  const name = String(p.name || '');
  if (shoes || p.gender === 'Shoes' || cat === 'Shoes') return 'shoe';
  if (cat === 'Bags') return 'bag';
  if (/^(Saree|Sharee)$/i.test(cat)) return 'saree';
  if (/^Borkh?a$/i.test(cat) || /\b(borkh?a|burqa|abaya|abhaya|gown)\b/i.test(name)) return 'long';
  if (/^Punjabi$/i.test(cat) || /\b(panjabi|punjabi|kurta)\b/i.test(name)) return 'panjabi';
  return 'garment';
}

export default function ShowcasePhotoField({ productId, value, onChange, isDarkMode, sources = [], sourceNames = {}, kind = 'garment', color = null, onAiForColor = null }) {
  const [saved, setSaved] = useState(null); // the Firestore entry of this product
  const [zoom, setZoom] = useState(''); // double-click a photo: shown big on top of the page (Esc / click closes)
  useEffect(() => {
    if (!zoom) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setZoom(''); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoom]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const mainRef = useRef(null);
  const moreRef = useRef(null);

  useEffect(() => {
    let live = true;
    setSaved(null); setErr('');
    if (productId) getShowcase(productId).then((d) => { if (live) setSaved(d); }).catch(() => {});
    return () => { live = false; };
  }, [productId]);

  const base = builtIn(productId);
  // what the home page shows after saving
  let shown = null;
  if (value && value.image) shown = { src: value.image, side: value.side || null, hanger: !!value.hanger, extra: value.extra || [], from: value.auto ? 'auto' : 'new' };
  else if (value && (value.remove || value.off)) shown = null;
  else if (saved && saved.image) shown = { src: saved.image, side: saved.side || null, hanger: !!saved.hanger, extra: saved.extra || [], from: 'uploaded' };
  else if (base && !(saved && saved.off)) shown = { src: cutoutSrc(base.id), side: base.side ? cutoutSideSrc(base.id) : null, hanger: !!base.hanger, extra: [], from: 'built-in' };

  // the current state as an editable value (a built-in picture is turned into a data URL first)
  // 📌 pin: shown first on the home rail (1 = first). From the pending change, else from the saved entry.
  const pinNow = value && (value.image || value.pinOnly) ? (Number(value.pin) || 0)
    : value && (value.off || value.remove) ? 0 : (Number(saved && saved.pin) || 0);
  const pinRef = useRef(pinNow);
  pinRef.current = pinNow;
  const setPin = (n) => {
    const pin = Math.max(0, Math.min(99, Math.round(Number(n) || 0)));
    pinRef.current = pin;
    if (value && value.image) onChange({ ...value, pin });
    else onChange({ pinOnly: true, pin });
  };

  // the latest state, also right after a change that the form has not shown yet (two quick clicks must not undo each other)
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const editable = async () => {
    const cur = shownRef.current;
    if (!cur) return null;
    const image = cur.from === 'built-in' ? await urlToShowcaseImage(cur.src) : cur.src;
    const side = cur.from === 'built-in' && cur.side ? await urlToShowcaseImage(cur.side) : cur.side;
    return { image, side, hanger: cur.hanger, extra: [...cur.extra], pin: pinRef.current };
  };
  const change = (next) => {
    shownRef.current = next && next.image ? { src: next.image, side: next.side || null, hanger: !!next.hanger, extra: next.extra || [], from: 'new' } : null;
    onChange(next);
  };

  // changes run one after another, so two quick clicks (Confirm front, Confirm side) never undo each other
  const queue = useRef(Promise.resolve());
  const run = (fn) => {
    queue.current = queue.current.then(async () => {
      setErr(''); setBusy(true);
      try { await fn(); } catch (ex) { setErr(ex.message || 'Could not use this picture.'); }
      setBusy(false);
    });
    return queue.current;
  };

  // drag a photo onto another (FRONT / SIDE / a More photo) to swap them
  const [overSlot, setOverSlot] = useState(null);
  const swapPhotos = (a, b) => run(async () => {
    const v = await editable();
    if (!v) return;
    const get = (s) => (s === 'front' ? v.image : s === 'side' ? v.side : v.extra[Number(s.slice(1))]);
    const put = (s, x) => { if (s === 'front') v.image = x; else if (s === 'side') v.side = x || null; else v.extra[Number(s.slice(1))] = x; };
    const A = get(a); const B = get(b);
    if (!A || ((a === 'front' || b === 'front') && !(A && B))) return;
    put(a, B); put(b, A);
    v.extra = v.extra.filter(Boolean);
    change(v);
  });
  const dragOf = (slot) => ({ slot, onDrop: swapPhotos, over: overSlot, setOver: setOverSlot });

  const pickMain = (e) => {
    const file = e.target.files && e.target.files[0]; e.target.value = '';
    if (!file) return;
    run(async () => {
      const image = await prepareShowcaseImage(file);
      change({ image, side: shown ? shown.side : null, hanger: shown ? shown.hanger : false, extra: shown ? [...shown.extra] : [] });
    });
  };
  const pickMore = (e) => {
    const files = Array.from(e.target.files || []); e.target.value = '';
    if (!files.length) return;
    run(async () => {
      const cur = await editable();
      if (!cur) throw new Error('Upload the home page photo first.');
      for (const f of files) {
        if (cur.extra.length >= MAX_EXTRA) break;
        cur.extra.push(await prepareShowcaseImage(f));
      }
      change(cur);
    });
  };
  const sideRef = useRef(null);
  const pickSide = (e) => {
    const file = e.target.files && e.target.files[0]; e.target.value = '';
    if (!file) return;
    run(async () => {
      const cur = await editable();
      if (!cur) throw new Error('Upload the front photo first.');
      change({ ...cur, side: await prepareShowcaseImage(file) });
    });
  };
  const removeSide = () => run(async () => { const cur = await editable(); change({ ...cur, side: null }); });
  // every side photo on the rail faces the same way (collar / buttons to the right); Flip mirrors one that does not
  const flipSide = () => run(async () => {
    const cur = await editable();
    if (!cur || !cur.side) return;
    change({ ...cur, side: await mirrorShowcaseImage(cur.side) });
  });
  // Flip under FRONT: mirrors the front photo (a shoe that points the other way from the rest)
  const flipFront = () => run(async () => {
    const cur = await editable();
    if (!cur || !cur.image) return;
    change({ ...cur, image: await mirrorShowcaseImage(cur.image) });
  });
  const removeExtra = (i) => run(async () => {
    const cur = await editable();
    cur.extra.splice(i, 1);
    change(cur);
  });
  const setHanger = (on) => run(async () => { const cur = await editable(); change({ ...cur, hanger: on }); });
  // Remove: an uploaded photo is deleted; a built-in one is switched off
  const removeAll = () => onChange(base ? { off: true } : { remove: true });

  // ---- Make with AI (api/plan.js?action=ai-photo) ----
  const WAIT = 30; // usual seconds; the counter goes down from here
  const [srcPick, setSrcPick] = useState(0);
  const [aiBusy, setAiBusy] = useState(null); // { view, at } while the AI works
  const [aiRes, setAiRes] = useState({}); // { front, side, clean }: each finished picture stays until used / discarded
  const [aiFrom, setAiFrom] = useState({}); // { view: the colour of the photo it was made from }
  // the colour of the AI front that went into THIS piece's FRONT slot: a side made from that colour belongs here too
  // (Evan 16 Dec 2026: the White & Navy front went to the empty main slot, then its side was sent to a White & Navy piece that has no front)
  const [mainFrom, setMainFrom] = useState(null);
  const otherColour = (v) => (onAiForColor && aiFrom[v] && aiFrom[v] !== color && aiFrom[v] !== mainFrom && shown && shown.src ? aiFrom[v] : null);
  const [aiErr, setAiErr] = useState(null); // { error, code, provider }
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    if (!aiBusy) return undefined;
    setSecs(0);
    const t = setInterval(() => setSecs(Math.floor((Date.now() - aiBusy.at) / 1000)), 250);
    return () => clearInterval(t);
  }, [aiBusy]);
  const source = sources[Math.min(srcPick, Math.max(0, sources.length - 1))];
  // shoes: only "Remove background" (same angle); clothes: make a front or a side view
  const views = kind === 'shoe' ? ['clean'] : ['front', 'side'];
  const VIEW_LABEL = { clean: 'Remove background', front: 'Make front photo', side: 'Make side photo' };
  const makeAi = async (view) => {
    if (!source || aiBusy) return;
    setAiErr(null);
    setAiBusy({ view, at: Date.now() });
    try {
      // ask for a flat background colour the product does not use, then cut that colour out here
      const bg = await pickKeyColour(source, sourceNames[source] || '');
      const raw = await makeAiPhoto({ source, view, kind, bg });
      const cut = await keyBgToShowcase(raw);
      setAiRes((r) => ({ ...r, [view]: cut }));
      setAiFrom((r) => ({ ...r, [view]: sourceNames[source] || null }));
    } catch (ex) { setAiErr({ error: ex.message || 'Could not make the picture.', code: ex.code || 'failed', provider: ex.provider || 'gemini' }); }
    setAiBusy(null);
  };
  // ---- free way (Evan 16 Dec 2026): when the AI credit is finished, make the picture by hand in the free Gemini app,
  // download it and drop it here: its plain background is removed in the browser and it waits for Confirm like an AI picture ----
  const [freeOpen, setFreeOpen] = useState(false);
  const [freeMsg, setFreeMsg] = useState('');
  const freeRef = useRef(null);
  const freeView = useRef('front');
  const freePrompt = (v) => {
    const what = kind === 'shoe' ? 'shoe' : (kind === 'bag' ? 'bag' : 'garment');
    const angle = v === 'clean' ? 'exactly as it is in the photo, same angle'
      : v === 'side' ? 'hanging on a simple wooden clothes hanger, turned a FULL 90 degrees: an exact side profile, like a shirt on a shop rail seen from the end of the rail. '
        + 'Only ONE sleeve and the side seam face the camera; the garment looks narrow, as thin as its side; the front and the buttons are NOT visible except the collar edge pointing to the RIGHT. '
        + 'Not a three-quarter view, not turned at an angle. Only the garment turns: the metal hanger hook at the very top stays exactly as in a straight front photo, '
        + 'a thin question-mark hook seen flat with its curve fully open to the camera, perfectly upright and centred above the collar (never seen edge-on as a thin line)'
        : 'hanging on a simple wooden clothes hanger, seen straight from the front, hanging neatly';
    return `Show this exact same ${what} ${angle}. Keep the exact same colours, fabric, pattern and every detail; do not add or change any text or logo. `
      + 'No person, no mannequin, no rail, no props. Solid flat pure green (#00FF00) background, no shadow. Photorealistic e-commerce product photo.';
  };
  const copyFree = async (v) => {
    try { await navigator.clipboard.writeText(freePrompt(v)); setFreeMsg(`${v === 'side' ? 'Side' : v === 'clean' ? 'Clean' : 'Front'} prompt copied ✓ paste it in Gemini with the photo.`); }
    catch (e) { setFreeMsg('Could not copy: select the prompt text and copy it by hand.'); }
  };
  // one click (Evan 17 Dec 2026): the picked photo + the prompt go to the clipboard together and Gemini opens;
  // in Gemini press ⌘V / Ctrl+V once. Gemini cannot be opened with a photo already attached (Google allows no such link).
  const photoPng = async (u) => {
    const r = await fetch(/^data:/.test(u) ? u : thumb(u, 700));
    if (!r.ok) throw new Error('photo');
    const bmp = await createImageBitmap(await r.blob());
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    c.getContext('2d').drawImage(bmp, 0, 0);
    return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('photo'))), 'image/png'));
  };
  // Evan's Gemini has two Skills with the prompts built in (Evan 17 Dec 2026): dorzi-front, dorzi-side. A link cannot
  // open a Skill or pre-fill text, so: the photo goes to the clipboard, Gemini opens, type @dorzi-front + Enter, ⌘V, send.
  // No Skill (another team member, or clean / shoes): falls back to photo first, prompt copied on coming back.
  const SKILL = { front: 'dorzi-front', side: 'dorzi-side' };
  const openGemini = (v) => {
    const text = freePrompt(v);
    const skill = kind !== 'shoe' && SKILL[v];
    let copied;
    try {
      // ClipboardItem takes a promise, so the write starts inside the click (the browser allows it only then)
      copied = navigator.clipboard.write([new ClipboardItem({ 'image/png': photoPng(source) })]);
    } catch (e) { copied = Promise.reject(e); }
    window.open('https://gemini.google.com/app', '_blank', 'noopener');
    if (skill) {
      copied.then(() => setFreeMsg(`Photo copied ✓ In Gemini type @${skill.slice(0, 7)} → pick ${skill} (Enter), press ⌘V (photo), send. No @${skill} in your Gemini? Press Copy ${v} prompt and paste it with the photo.`))
        .catch(() => setFreeMsg(`The photo could not be copied: save it with "open it →", attach it in Gemini, type @${skill} (Enter), send.`));
      return;
    }
    // on 'focus' only: the clipboard can be written only while this page has the focus
    const back = () => {
      window.removeEventListener('focus', back);
      navigator.clipboard.writeText(text)
        .then(() => setFreeMsg(`Step 2 ✓ the ${v} prompt is copied now: go back to Gemini, press ⌘V again, then send.`))
        .catch(() => setFreeMsg(`Press Copy ${v} prompt, then paste it in Gemini and send.`));
    };
    copied.then(() => {
      setFreeMsg(`Step 1 ✓ photo copied: in Gemini click the message box and press ⌘V (Ctrl+V). Then come back to this tab: the ${v} prompt is copied by itself.`);
      setTimeout(() => window.addEventListener('focus', back), 800);
    }).catch(() => { navigator.clipboard.writeText(text).catch(() => {}); setFreeMsg(`Only the ${v} prompt was copied (the photo could not be copied). Save the photo with "open it →" and attach it in Gemini.`); });
  };
  const pickFree = (v) => { freeView.current = v; if (freeRef.current) { freeRef.current.value = ''; freeRef.current.click(); } };
  const onFreeFile = async (e) => {
    const f = e.target.files && e.target.files[0];
    if (f) await applyFreeBlob(freeView.current, f);
  };
  // Paste (Evan 17 Dec 2026): in Gemini right-click the picture → Copy image, then Paste front / side here
  const pasteFree = async (v) => {
    try {
      const items = await navigator.clipboard.read();
      for (const it of items) {
        const type = it.types.find((t) => t.startsWith('image/'));
        if (type) { await applyFreeBlob(v, await it.getType(type)); return; }
      }
      setFreeMsg('No picture on the clipboard: in Gemini right-click the picture → Copy image, then press Paste again.');
    } catch (ex) { setFreeMsg('The browser did not allow reading the clipboard: press Allow when it asks, or use Upload.'); }
  };
  const applyFreeBlob = async (v, f) => {
    setFreeMsg('Removing the background…');
    try {
      const url = await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(new Error('Could not read the picture.')); r.readAsDataURL(f); });
      const cut = await keyBgToShowcase(url);
      setAiRes((r) => ({ ...r, [v]: cut }));
      setAiFrom((r) => ({ ...r, [v]: sourceNames[source] || null }));
      setFreeMsg(`Ready ✓ check it below and press Confirm ${v === 'clean' ? '' : v}.`);
    } catch (ex) { setFreeMsg(ex.message || 'Could not use this picture. Use one with a plain one-colour background.'); }
  };
  // ---- several colours at once (Evan 16 Dec 2026): tick colours → front + side for each, one after another → Confirm all ----
  const firstSrc = {};
  const colourList = [];
  sources.forEach((u) => { const c = sourceNames[u]; if (c && !firstSrc[c]) { firstSrc[c] = u; colourList.push(c); } });
  const [multi, setMulti] = useState([]); // ticked colours
  const [batch, setBatch] = useState(null); // { order: [colour], items: { colour: { front, side, err, saved } }, running }
  const makeMany = async () => {
    if (aiBusy || !multi.length) return;
    const order = multi.filter((c) => firstSrc[c]);
    const items = Object.fromEntries(order.map((c) => [c, {}]));
    setAiErr(null);
    setBatch({ order, items: { ...items }, running: true });
    all: for (const c of order) {
      for (const v of ['front', 'side']) {
        setAiBusy({ view: `many-${v}`, at: Date.now() });
        try {
          const src = firstSrc[c];
          const bg = await pickKeyColour(src, c);
          const raw = await makeAiPhoto({ source: src, view: v, kind, bg });
          items[c] = { ...items[c], [v]: await keyBgToShowcase(raw) };
        } catch (ex) {
          items[c] = { ...items[c], err: ex.message || 'Could not make the picture.' };
          setBatch((b) => ({ ...b, items: { ...items } }));
          // no AI credit / key: the rest would fail the same way
          if (ex.code === 'no-credit' || ex.code === 'no-key') { setAiErr({ error: ex.message || 'Could not make the picture.', code: ex.code, provider: ex.provider || 'gemini' }); break all; }
          break; // a failed front: no side for this colour
        }
        setBatch((b) => ({ ...b, items: { ...items } }));
      }
    }
    setAiBusy(null);
    setBatch((b) => ({ ...b, running: false }));
  };
  // Confirm all: a colour with no home photo here yet (or this piece's own colour) goes to FRONT / SIDE above (saved with Update);
  // every other colour is saved at once as its own piece on the rail
  const confirmAll = () => run(async () => {
    if (!batch) return;
    const items = { ...batch.items };
    for (const c of batch.order) {
      const it = items[c];
      if (!it || !it.front || it.saved) continue;
      const here = !onAiForColor || c === color || c === mainFrom || !(shownRef.current && shownRef.current.src);
      try {
        if (here) {
          const cur = (await editable()) || { image: null, side: null, hanger: false, extra: [] };
          const extra = [...cur.extra];
          const keepOld = (o) => { if (o && o !== it.front && o !== it.side && !extra.includes(o) && extra.length < MAX_EXTRA) extra.push(o); };
          keepOld(cur.image);
          if (it.side) keepOld(cur.side);
          change({ ...cur, image: it.front, side: it.side || cur.side, extra, hanger: true });
          setMainFrom(c);
        } else {
          await onAiForColor(c, 'front', it.front, true);
          if (it.side) await onAiForColor(c, 'side', it.side, true);
        }
        items[c] = { ...it, err: null, saved: here ? 'here' : 'piece' };
      } catch (ex) { items[c] = { ...it, err: ex.message || 'Could not save.' }; }
      setBatch((b) => ({ ...b, items: { ...items } }));
    }
  });
  const dropAi = (view) => { setAiRes((r) => { const n = { ...r }; delete n[view]; return n; }); setAiFrom((r) => { const n = { ...r }; delete n[view]; return n; }); };
  // Confirm: the AI front goes to Front, the AI side to Side (the other slot keeps what it has).
  // A photo that was already in that slot is not lost: it moves to "More photos" (while there is room).
  // why a Confirm did not work, shown right under that Confirm button (the form's own error line is far above it)
  const [confirmErr, setConfirmErr] = useState(null);
  const useAi = (view) => { setConfirmErr(null); return run(async () => {
    try { await useAiNow(view); } catch (ex) { setConfirmErr({ view, text: ex.message || 'Could not use this picture.' }); throw ex; }
  }); };
  const useAiNow = async (view) => {
    const cut = aiRes[view];
    if (!cut) return;
    // made from another colour's photo: it goes to that colour's piece (saved there), not this one
    const other = onAiForColor && aiFrom[view] && aiFrom[view] !== color && aiFrom[view] !== mainFrom && shownRef.current && shownRef.current.src ? aiFrom[view] : null;
    if (other) {
      try { await onAiForColor(other, view === 'side' ? 'side' : 'front', cut); dropAi(view); return; } catch (ex) {
        // a side whose colour has no piece of its own yet (its front went into this FRONT slot before a reload): it goes to this SIDE slot
        if (!(view === 'side' && /no front photo/.test(ex.message || ''))) throw ex;
      }
    }
    const as = view === 'side' ? 'side' : 'front';
    const cur = (await editable()) || { image: null, side: null, hanger: false, extra: [] };
    if (as === 'side' && !cur.image) throw new Error('Confirm the front photo first, then the side.');
    const old = as === 'side' ? cur.side : cur.image;
    const extra = old && old !== cut && !cur.extra.includes(old) && cur.extra.length < MAX_EXTRA ? [...cur.extra, old] : cur.extra;
    // the AI front / side of a garment already shows a wooden hanger
    change(as === 'side'
      ? { ...cur, side: cut, extra }
      : { ...cur, image: cut, extra, hanger: kind !== 'shoe' && view !== 'clean' ? true : cur.hanger });
    if (as === 'front') setMainFrom(aiFrom[view] || null);
    dropAi(view);
  };

  const label = shown && { auto: 'Taken from the transparent photo you uploaded above · saved when you press Save / Update',
    new: 'New photo · saved when you press Save / Update', uploaded: 'Uploaded photo', 'built-in': 'Built-in photo' }[shown.from];

  return (
    <div className={`rounded border border-dashed p-4 ${isDarkMode ? 'border-gray-700' : 'border-gray-300'}`}>
      <p className="text-xs font-semibold text-gray-500">Home page photo (no background)</p>
      <div className="mt-3 flex flex-wrap items-start gap-4">
        <div className="text-center">
          <Thumb src={shown && shown.src} big onOpen={setZoom} drag={shown ? dragOf('front') : null} />
          {shown && (
            <button type="button" disabled={busy} onClick={flipFront} title="Mirror the front photo (turn it to face the other way)"
              className="mt-1 w-32 rounded border border-gray-300 py-1 text-[11px] font-semibold text-gray-600 hover:border-[#D4AF37] hover:text-[#D4AF37] disabled:opacity-50">⇋ Flip</button>
          )}
          <p className="mt-1 text-[10px] font-semibold text-gray-500">FRONT</p>
        </div>
        {shown && (
          <div className="text-center">
            {shown.side ? (
              <>
                <Thumb src={shown.side} big onRemove={removeSide} onOpen={setZoom} drag={dragOf('side')} />
                <button type="button" disabled={busy} onClick={flipSide} title="Mirror the side photo: the collar / buttons must point to the RIGHT, like every piece on the rail"
                  className="mt-1 w-32 rounded border border-gray-300 py-1 text-[11px] font-semibold text-gray-600 hover:border-[#D4AF37] hover:text-[#D4AF37] disabled:opacity-50">⇋ Flip</button>
              </>
            ) : (
              <button type="button" disabled={busy} onClick={() => sideRef.current && sideRef.current.click()}
                className="h-36 w-32 rounded border border-dashed border-gray-300 text-[11px] font-semibold text-gray-500 px-2 hover:border-[#D4AF37] hover:text-[#D4AF37] disabled:opacity-50">
                + Side photo<br /><span className="font-normal">(optional)</span>
              </button>
            )}
            <p className="mt-1 text-[10px] font-semibold text-gray-500">SIDE</p>
            {shown.side && <p className="w-32 text-[10px] leading-tight text-gray-400">Collar / buttons must point RIGHT →</p>}
          </div>
        )}
        <div className="flex flex-col gap-2 text-xs">
          {label && <span className="text-gray-500 max-w-sm">{label}</span>}
          {value && (value.off || value.remove) && <span className="text-red-500">Will be removed when you press Save / Update</span>}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => mainRef.current && mainRef.current.click()}
              className="border border-[#D4AF37] text-[#D4AF37] font-semibold px-3 py-2 rounded hover:bg-[#D4AF37] hover:text-black transition disabled:opacity-50">
              {busy ? 'Preparing…' : shown ? 'Change photo' : 'Upload photo'}
            </button>
            {shown && (
              <button type="button" onClick={removeAll} className="border border-red-500 text-red-500 font-semibold px-3 py-2 rounded hover:bg-red-500 hover:text-white transition">Remove</button>
            )}
            {value && <button type="button" onClick={() => onChange(null)} className="px-3 py-2 rounded text-gray-500 hover:underline">Undo</button>}
          </div>
          {/* only clothes hang from the rail: shoes stand on a shelf, bags hang by their own strap (Evan 6 Dec 2026) */}
          {shown && kind !== 'shoe' && kind !== 'bag' && (
            <label className="flex items-center gap-2 text-gray-500">
              <input type="checkbox" checked={!!shown.hanger} disabled={busy} onChange={(e) => setHanger(e.target.checked)} />
              The photo already shows a hanger (do not draw ours)
            </label>
          )}
          {shown ? (
            <div className="flex flex-wrap items-center gap-2 text-gray-600">
              <label className="flex items-center gap-2 font-semibold">
                <input type="checkbox" checked={pinNow > 0} onChange={(e) => setPin(e.target.checked ? 1 : 0)} />
                📌 Pin first on the home page
              </label>
              {pinNow > 0 && (
                <label className="flex items-center gap-1">
                  Position
                  <input type="number" min="1" max="99" value={pinNow} onChange={(e) => setPin(Math.max(1, Number(e.target.value) || 1))}
                    className={`w-14 rounded border px-2 py-1 text-xs ${isDarkMode ? 'border-gray-700 bg-[#121212] text-white' : 'border-gray-300 bg-white text-black'}`} />
                  <span className="text-gray-400">(1 = first)</span>
                </label>
              )}
            </div>
          ) : (
            <span className="text-gray-400">📌 Add a home page photo first, then you can pin it to the front.</span>
          )}
          {err && <p className="max-w-sm text-red-500">{err}</p>}
        </div>
      </div>

      {shown && (
        <div className="mt-4">
          <p className="text-[11px] font-semibold text-gray-500">More photos for the quick view ({shown.extra.length}/{MAX_EXTRA}) · drag a photo onto FRONT / SIDE / another to swap</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {shown.extra.map((src, i) => <Thumb key={i} src={src} onRemove={() => removeExtra(i)} onOpen={setZoom} drag={dragOf(`e${i}`)} />)}
            {shown.extra.length < MAX_EXTRA && (
              <button type="button" disabled={busy} onClick={() => moreRef.current && moreRef.current.click()}
                className="h-20 w-16 rounded border border-dashed border-gray-300 text-xs font-semibold text-gray-500 hover:border-[#D4AF37] hover:text-[#D4AF37] disabled:opacity-50">+ More</button>
            )}
          </div>
        </div>
      )}
      {sources.length > 0 && (
        <div className={`mt-4 rounded border p-3 ${isDarkMode ? 'border-gray-700 bg-[#151515]' : 'border-amber-200 bg-amber-50/60'}`}>
          <p className={`text-xs font-semibold ${isDarkMode ? 'text-white' : 'text-gray-800'}`}>{kind === 'shoe' ? '✨ Remove background with AI' : '✨ Make with AI'} <span className="font-normal text-[11px] text-gray-500">· pick a photo · ~{WAIT}s · check colours / text before you use it</span></p>
          <div className="mt-2 flex flex-wrap gap-2">
            {sources.slice(0, 10).map((u, i) => (
              <button key={u.slice(0, 80) + i} type="button" disabled={!!aiBusy} onClick={() => setSrcPick(i)} onDoubleClick={() => setZoom(u)} title="Click to pick · double-click to see it big" aria-label={`Use photo ${i + 1}`}
                className={`relative h-16 w-16 overflow-hidden rounded bg-white transition ${i === srcPick ? 'border-[3px] border-red-600 ring-2 ring-red-600/30 scale-105' : 'border-2 border-transparent opacity-80 hover:opacity-100'}`}>
                <img src={thumb(u, 160)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                {i === srcPick && <span className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-red-600 text-[10px] font-bold text-white">✓</span>}
              </button>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            {views.map((v) => (
              <button key={v} type="button" disabled={!!aiBusy || busy} onClick={() => makeAi(v)}
                className="rounded bg-black px-3 py-2 font-semibold text-white hover:bg-gray-800 disabled:opacity-50">
                {aiBusy && aiBusy.view === v ? `Making… ${Math.max(0, WAIT - secs)}s` : VIEW_LABEL[v]}
              </button>
            ))}
          </div>
          {kind !== 'shoe' && colourList.length > 1 && (
            <div className={`mt-4 border-t pt-3 text-xs ${isDarkMode ? 'border-gray-700' : 'border-amber-200'}`}>
              <p className={`font-semibold ${isDarkMode ? 'text-white' : 'text-gray-800'}`}>Several colours at once <span className="font-normal text-[11px] text-gray-500">· tick the colours → front + side for each (2 AI pictures a colour, one after another) → check them → Confirm all. One product hangs in at most {MAX_HANG_COLOURS} colours.</span></p>
              <div className="mt-2 flex flex-wrap gap-2">
                {colourList.map((c) => {
                  const on = multi.includes(c);
                  return (
                    <label key={c} className={`flex cursor-pointer items-center gap-1.5 rounded border px-2 py-1 ${on ? 'border-[#D4AF37] bg-[#D4AF37]/10 font-semibold' : 'border-gray-300'} ${aiBusy ? 'opacity-60' : ''}`}>
                      <input type="checkbox" checked={on} disabled={!!aiBusy} onChange={() => setMulti((m) => (on ? m.filter((x) => x !== c) : [...m, c]))} />
                      <img src={thumb(firstSrc[c], 80)} alt="" className="h-7 w-7 rounded object-cover" />
                      {c}
                    </label>
                  );
                })}
              </div>
              <button type="button" disabled={!multi.length || !!aiBusy || busy} onClick={makeMany}
                className="mt-2 rounded bg-black px-3 py-2 font-semibold text-white hover:bg-gray-800 disabled:opacity-50">
                {batch && batch.running
                  ? `Making… ${batch.order.reduce((n, c) => n + (batch.items[c].front ? 1 : 0) + (batch.items[c].side ? 1 : 0), 0)}/${batch.order.length * 2} done`
                  : `Make front + side · ${multi.length} colour${multi.length === 1 ? '' : 's'}`}
              </button>
              {batch && (
                <div className="mt-3 space-y-3">
                  {batch.order.map((c) => {
                    const it = batch.items[c] || {};
                    return (
                      <div key={c} className="flex flex-wrap items-start gap-3">
                        <p className="w-28 pt-1 font-semibold">{c}</p>
                        {['front', 'side'].map((v) => (
                          <div key={v} className="text-center">
                            {it[v] ? <Thumb src={it[v]} onOpen={setZoom} /> : <div className="flex h-20 w-16 items-center justify-center rounded border border-dashed border-gray-300 text-[10px] text-gray-400">{batch.running && !it.err ? '…' : '—'}</div>}
                            <p className="mt-0.5 text-[10px] font-semibold uppercase text-gray-500">{v}</p>
                          </div>
                        ))}
                        <div className="max-w-xs pt-1">
                          {it.saved === 'here' && <p className="font-semibold text-green-600">✓ In FRONT / SIDE above · press Update to save</p>}
                          {it.saved === 'piece' && <p className="font-semibold text-green-600">✓ Saved as the {c} piece on the rail</p>}
                          {it.err && <p className="font-semibold text-red-600">{it.err}</p>}
                        </div>
                      </div>
                    );
                  })}
                  {!batch.running && (
                    <div className="flex flex-wrap gap-2">
                      <button type="button" disabled={busy || !batch.order.some((c) => batch.items[c].front && !batch.items[c].saved)} onClick={confirmAll}
                        className="rounded bg-[#D4AF37] px-4 py-2 font-bold text-black hover:opacity-90 disabled:opacity-50">✓ Confirm all</button>
                      <button type="button" disabled={busy} onClick={() => setBatch(null)} className="px-3 py-2 text-gray-500 hover:underline">{batch.order.every((c) => batch.items[c].saved) ? 'Close' : 'Discard all'}</button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          {aiBusy && (
            <div className="mt-3 max-w-sm">
              <div className="h-2 w-full overflow-hidden rounded-full bg-gray-200">
                <div className="h-full rounded-full bg-red-600 transition-[width] duration-300" style={{ width: `${Math.min(97, (secs / WAIT) * 100)}%` }} />
              </div>
              <p className="mt-1 text-[11px] text-gray-500">
                {secs < WAIT ? `About ${WAIT - secs}s left · the photo shows here when it is ready.` : 'Almost done… (taking a little longer than usual, please wait)'}
              </p>
            </div>
          )}
          {views.filter((v) => aiRes[v]).map((v) => (
            <div key={v} className="mt-3 flex flex-wrap items-start gap-3">
              <div className="text-center">
                <Thumb src={aiRes[v]} big onOpen={setZoom} />
                <p className="mt-1 text-[10px] font-semibold uppercase text-gray-500">{v === 'clean' ? 'AI photo' : `AI ${v}`}</p>
              </div>
              <div className="flex flex-col gap-2 text-xs">
                {otherColour(v)
                  ? <span className="font-semibold text-[#9A7A1A] dark:text-[#D4AF37]">Made from the {aiFrom[v]} photo: Confirm saves it as the {aiFrom[v]} piece on the rail (its own place; this one stays as it is).</span>
                  : <span className="text-gray-500">{v === 'clean' ? 'Background removed by AI.' : `AI ${v} photo, background removed.`} Does it match the real product? Confirm puts it in the {v === 'side' ? 'SIDE' : 'FRONT'} box above (the photo that was there moves to More photos).</span>}
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy} onClick={() => useAi(v)}
                    title={v === 'side' ? 'Puts this picture in the SIDE slot' : 'Puts this picture in the FRONT slot'}
                    className="rounded bg-[#D4AF37] px-4 py-2 font-bold text-black hover:opacity-90 disabled:opacity-50">✓ Confirm{v === 'clean' ? '' : ` ${v}`}{otherColour(v) ? ` · ${aiFrom[v]}` : ''}</button>
                  <button type="button" disabled={!!aiBusy} onClick={() => makeAi(v)} className="rounded border border-gray-300 px-3 py-2 disabled:opacity-50">Try again</button>
                  <button type="button" onClick={() => { dropAi(v); setConfirmErr(null); }} className="px-3 py-2 text-gray-500 hover:underline">Discard</button>
                </div>
                {confirmErr && confirmErr.view === v && <p className="max-w-sm rounded border border-red-300 bg-red-50 p-2 font-semibold text-red-700">{confirmErr.text}</p>}
              </div>
            </div>
          ))}
          {aiErr && (
            <div className="mt-3 rounded border border-red-300 bg-red-50 p-3 text-xs text-red-700 leading-relaxed">
              <p className="font-semibold">{aiErr.error}</p>
              {(aiErr.code === 'no-credit' || aiErr.code === 'no-key') && !freeOpen && (
                <button type="button" onClick={() => setFreeOpen(true)} className="mt-2 rounded bg-green-600 px-3 py-1.5 font-semibold text-white hover:bg-green-700">Free way: make it in the Gemini app ↓</button>
              )}
              {aiErr.code === 'no-credit' && aiErr.provider === 'openai' && (
                <p className="mt-1">Add credit, then try again: <A href="https://platform.openai.com/settings/organization/billing/overview">OpenAI → Billing →</A></p>
              )}
              {aiErr.code === 'no-credit' && aiErr.provider !== 'openai' && (aiErr.provider === 'openrouter' ? (
                <p className="mt-1">Buy more credit, then try again: <A href={LINKS.orCredits}>OpenRouter → Credits (buy) →</A> · if the key has a limit, raise it in <A href={LINKS.orKeys}>OpenRouter → Keys</A>.</p>
              ) : (
                <p className="mt-1">Add credit or turn billing on, then try again: <A href={LINKS.billing}>Google Cloud billing →</A> · <A href={LINKS.usage}>AI Studio usage →</A></p>
              ))}
              {aiErr.code === 'no-key' && (
                <p className="mt-1">Make a key at <A href={LINKS.orKeys}>OpenRouter → Keys</A> (buy credit at <A href={LINKS.orCredits}>Credits</A>), then add it as <b>OPENROUTER_API_KEY</b> in <A href={LINKS.vercel}>Vercel → Environment Variables</A> (Production) and redeploy.</p>
              )}
              {aiErr.code === 'bad-key' && (aiErr.provider === 'openrouter' ? (
                <p className="mt-1">Make a new key at <A href={LINKS.orKeys}>OpenRouter → Keys</A> and replace <b>OPENROUTER_API_KEY</b> in <A href={LINKS.vercel}>Vercel</A>.</p>
              ) : (
                <p className="mt-1">Make a new key at <A href={LINKS.key}>Google AI Studio → API keys</A> and replace <b>GEMINI_API_KEY</b> in <A href={LINKS.vercel}>Vercel</A>.</p>
              ))}
            </div>
          )}
          <div className="mt-3 text-xs">
            <button type="button" onClick={() => setFreeOpen((o) => !o)} className="font-semibold text-green-700 hover:underline">{freeOpen ? '▾' : '▸'} Free way (no AI credit): Gemini app by hand</button>
            {freeOpen && (
              <div className={`mt-2 rounded border p-3 leading-relaxed ${isDarkMode ? 'border-gray-700' : 'border-green-300 bg-green-50'}`}>
                <ol className="list-decimal space-y-1 pl-4">
                  <li className="list-none -ml-4 mb-2">
                    <span className="font-semibold">One click:</span>
                    <span className="ml-1 inline-flex flex-wrap gap-1">
                      {views.map((v) => <button key={v} type="button" disabled={!source} onClick={() => openGemini(v)} className="rounded bg-green-600 px-3 py-1 font-bold text-white hover:bg-green-700 disabled:opacity-50">Open in Gemini · {v === 'clean' ? 'clean' : v}</button>)}
                    </span>
                    <span className="block text-[11px] text-gray-600">Copies the picked photo and opens Gemini. There type <b>@dorzi-f</b> (front) or <b>@dorzi-s</b> (side) → Enter (the prompt is built in), ⌘V the photo, send. Then step 4. Or by hand:</span>
                  </li>
                  <li>Save the picked photo: <A href={source}>open it →</A> (right-click → Save image).</li>
                  <li>Open <A href="https://gemini.google.com/app">Gemini (free) →</A>, attach that photo and paste the prompt:
                    <span className="ml-1 inline-flex flex-wrap gap-1">
                      {views.map((v) => <button key={v} type="button" onClick={() => copyFree(v)} className="rounded border border-green-600 px-2 py-0.5 font-semibold text-green-700 hover:bg-green-600 hover:text-white">Copy {v === 'clean' ? '' : v} prompt</button>)}
                    </span>
                  </li>
                  <li>In Gemini right-click the picture → <b>Copy image</b>, then:
                    <span className="ml-1 inline-flex flex-wrap gap-1">
                      {views.map((v) => <button key={v} type="button" onClick={() => pasteFree(v)} className="rounded bg-green-600 px-2 py-0.5 font-semibold text-white hover:bg-green-700">Paste {v === 'clean' ? 'picture' : v}</button>)}
                    </span>
                    <span className="block">or download it and upload (the green background is removed here):</span>
                    <span className="ml-1 inline-flex flex-wrap gap-1">
                      {views.map((v) => <button key={v} type="button" onClick={() => pickFree(v)} className="rounded bg-green-600 px-2 py-0.5 font-semibold text-white hover:bg-green-700">Upload {v === 'clean' ? 'picture' : v}</button>)}
                    </span>
                  </li>
                  <li>Check it in the box above and press Confirm (then Update).</li>
                </ol>
                {freeMsg && <p className="mt-2 font-semibold text-green-800">{freeMsg}</p>}
                <p className="mt-1 text-[11px] text-gray-500">Gemini's free plan makes a few pictures a day. Always check colours and buttons match the real product.</p>
              </div>
            )}
            <input ref={freeRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={onFreeFile} />
          </div>
        </div>
      )}
      <input ref={mainRef} type="file" accept="image/png,image/webp" className="hidden" onChange={pickMain} />
      <input ref={moreRef} type="file" accept="image/png,image/webp" multiple className="hidden" onChange={pickMore} />
      <input ref={sideRef} type="file" accept="image/png,image/webp" className="hidden" onChange={pickSide} />
      {zoom && (
        <div role="dialog" aria-label="Photo" onClick={() => setZoom('')} className="fixed inset-0 z-[200] flex items-center justify-center bg-black/80 p-4 cursor-zoom-out">
          <img src={zoom} alt="" className="max-h-[90vh] max-w-[90vw] object-contain rounded"
            style={{ backgroundColor: '#f1f1f0', backgroundImage: 'linear-gradient(45deg,#e4e4e2 25%,transparent 25%,transparent 75%,#e4e4e2 75%),linear-gradient(45deg,#e4e4e2 25%,transparent 25%,transparent 75%,#e4e4e2 75%)', backgroundSize: '24px 24px', backgroundPosition: '0 0,12px 12px' }} />
          <button type="button" onClick={() => setZoom('')} aria-label="Close" className="absolute right-4 top-4 h-10 w-10 rounded-full bg-white text-black text-xl font-bold shadow">×</button>
        </div>
      )}
    </div>
  );
}
