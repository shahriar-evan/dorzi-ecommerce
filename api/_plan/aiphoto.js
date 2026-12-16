// POST /api/plan?action=ai-photo  (team only)
// Makes a FRONT or SIDE product photo with Google Gemini image editing ("Nano Banana") from a product photo, on a plain
// flat-colour background. The Admin product form (ShowcasePhotoField) then removes that background colour in the browser and
// the team member decides to use it or not (nothing is saved here).
//
// view 'look' (Shop the Look, OpenAI): see ./ailook.js.
// Body: { source: 'https://…' or 'data:image/…;base64,…', view: 'front' | 'side' | 'clean' (only remove the background), kind: 'garment' | 'shoe' | 'bag' | 'saree' | 'long' | 'panjabi',
//         bg: 'green' | 'magenta' | 'blue' | 'white' (the flat background colour to ask for; the browser removes it) }
// Answer: { image: 'data:image/png;base64,…', model } or { error, code } with code
//   'no-key' (GEMINI_API_KEY missing), 'bad-key', 'no-credit' (quota / billing finished), 'daily-limit', 'no-image', 'bad-source'.
//
// Environment: OPENROUTER_API_KEY (openrouter.ai, prepaid credits; used first when set, same Nano Banana models)
//   or GEMINI_API_KEY (Google AI Studio, billing on). Optional OPENROUTER_IMAGE_MODEL / GEMINI_IMAGE_MODEL,
//   optional AI_PHOTO_DAILY_LIMIT (none = no limit). The answer's "provider" tells the Admin box which credit page to link.
// Uses per day are counted in aiUsage/{YYYY-MM-DD} (server only; no client rule allows it).
import { FS, accessToken, val } from '../_sslc.js';
import { ownerEmails } from '../_owners.js';
import { makeLook, lookColor, cutoutLook } from './ailook.js';
import { quotaMsg } from '../_sslc.js';

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models';
const OPENROUTER = 'https://openrouter.ai/api/v1/chat/completions';
const orModels = () => [...new Set([process.env.OPENROUTER_IMAGE_MODEL, 'google/gemini-3.1-flash-image', 'google/gemini-2.5-flash-image', 'google/gemini-3.1-flash-lite-image'].filter(Boolean))];
const models = () => [...new Set([process.env.GEMINI_IMAGE_MODEL, 'gemini-nano-banana-2.1', 'gemini-3.1-flash-image', 'gemini-2.5-flash-image'].filter(Boolean))];
// no daily cap unless AI_PHOTO_DAILY_LIMIT is set (Evan 5 Dec 2026: unlimited; team only, uses are still counted)
const dailyLimit = () => { const n = parseInt(process.env.AI_PHOTO_DAILY_LIMIT || '', 10); return n > 0 ? n : Infinity; };

// The background is one flat colour that is far from the product's colours (the browser picks it), so the browser can
// cut it out cleanly afterwards: a white hoodie on white would lose its white parts.
const BACKGROUNDS = {
  green: 'solid flat pure chroma-key green (#00FF00)',
  magenta: 'solid flat pure magenta (#FF00FF)',
  blue: 'solid flat pure blue (#0000FF)',
  white: 'pure plain white (#FFFFFF)',
};
const keep = (bg) => 'Keep the exact same product: same colours, fabric, pattern, print, buttons, zips, stitching and every detail. '
  + 'Keep the exact same colour, shade, tone and fabric wash as in the photo: do not make it lighter, darker, brighter or a different hue. '
  + 'Buttons, pockets, zips and the placket stay only where they are on the real garment: in a side view the buttons are only on the front edge, never on the back or on both edges. '
  + 'Do not add, change, translate or invent any text, letters, numbers, logos or brand names; if a logo is not visible from this angle, leave that area plain. '
  + `No person, no mannequin, no hands, no props, no extra items. The whole background must be one ${bg} colour, with no shadow, no floor, no gradient, `
  + 'and that colour must not appear on the product or as a colour cast on it. '
  + 'Show the whole product centred with empty space around it, sharp focus, soft even studio light, photorealistic e-commerce product photo.';
// side view (Evan 16 Dec 2026): the hook came out turned and tilted; it must look like the front photo's hook, straight up
const SIDE_HOOK = 'Only the garment turns to the side: the hanger hook at the very top looks exactly as in a straight front photo, '
  + 'a thin metal question-mark hook seen flat with its curve fully visible, standing perfectly upright and centred directly above the collar. '
  + 'The hanger and the garment hang perfectly straight and vertical, not tilted, leaning, swinging or twisted. ';
const NO_RAIL = 'Only the hanger and its hook: no clothing rail, rod, bar, pipe, rope or line above or behind the hanger (the shop draws its own rail). '
  + 'Remove every hang tag, price tag, paper label, card, string, sticker or pin that hangs on or is attached to the garment in the photo; the inside neck label stays. ';
const LONG = 'The garment hangs straight down under its own weight and is shown at its FULL length: the shoulders on the hanger at the top, '
  + 'the whole body falling down to the bottom hem, which is completely inside the picture. Do not crop, shorten, fold, tuck or bunch up any part. '
  + 'Sleeves hang down along the sides. If the set has a matching scarf / hijab / niqab, drape it over the hanger and shoulders as in the photo, hanging naturally, '
  + 'never floating, never shaped like a head or a face. Keep every print, border, embroidery and trim crisp and clearly visible, high detail. ';
const PANJABI = 'It has a short stand-up band collar (mandarin collar) with the button placket below it, a long straight body down to the knees and long sleeves. '
  + 'It has NO hood, no lapels, no turned-down shirt collar, no cowl and no zip: it is not a hoodie, sweater or jacket. '
  + 'Keep the same fabric texture and pattern all over, including the top. ';
const prompts = (bg) => ({
  garment: {
    clean: 'Keep this exact same garment exactly as it is in the photo: same angle, same shape, same colours, print, logos and details. '
      + `Only remove everything around it (background, floor, wall, other items) and put it on a ${bg} background with no shadow. `
      + 'If a person wears it, remove the person and show only the garment. Do not add or change any text or logo. Photorealistic e-commerce product photo.',
    front: 'Show this exact same garment hanging on a simple wooden clothes hanger, seen straight from the front, hanging neatly and not folded. ' + NO_RAIL + keep(bg),
    side: 'Show this exact same garment hanging on a simple wooden clothes hanger, seen from the side as a full 90-degree side profile, '
      + 'so only one sleeve and the side seam face the camera. '
      + 'The front of the garment (collar opening, buttons / zip, hood front) must point to the RIGHT side of the picture, the back to the left. '
      + SIDE_HOOK + NO_RAIL + keep(bg),
  },
  // borka / abaya / gown (Evan 14 Dec 2026): the whole long garment hangs straight down, full length to the hem, sharp
  long: {
    front: 'Show this exact same long garment (borka / abaya / long gown) hanging on a simple wooden clothes hanger, seen straight from the front. '
      + LONG + NO_RAIL + keep(bg),
    side: 'Show this exact same long garment (borka / abaya / long gown) hanging on a simple wooden clothes hanger, seen from the side as a full 90-degree side profile, '
      + 'so only one sleeve and the side seam face the camera, the front edge pointing to the RIGHT side of the picture. '
      + LONG + SIDE_HOOK + NO_RAIL + keep(bg),
  },
  // panjabi / kurta (Evan 14 Dec 2026): the side view kept turning the top into a hooded sweater
  panjabi: {
    front: 'Show this exact same panjabi (long South Asian kurta) hanging on a simple wooden clothes hanger, seen straight from the front, hanging neatly and not folded. '
      + PANJABI + NO_RAIL + keep(bg),
    side: 'Show this exact same panjabi (long South Asian kurta) hanging on a simple wooden clothes hanger, seen from the side as a full 90-degree side profile, '
      + 'so only one sleeve and the side seam face the camera, the front placket edge pointing to the RIGHT side of the picture. '
      + PANJABI + 'At the top of the side view show only the slim band collar standing up around the neck and the shoulder line on the hanger. '
      + SIDE_HOOK + NO_RAIL + keep(bg),
  },
  // bags hang on the rail by their own strap / handle from a metal hook (the shop draws the hook)
  bag: {
    front: 'Show this exact same bag hanging straight down by its own strap or top handle, seen from the front. '
      + 'The strap / handle goes up to one single point at the top centre of the picture (where a hook will hold it) and the bag body hangs below it, '
      + 'its natural shape, not stuffed, not lying down. No hook, no hanger, no rail, no rope above the strap. ' + keep(bg),
    side: 'Show this exact same bag hanging straight down by its own strap or top handle, seen from the side as a full side profile (narrow view). '
      + 'The strap / handle goes up to one single point at the top centre of the picture (where a hook will hold it) and the bag body hangs below it. '
      + 'No hook, no hanger, no rail, no rope above the strap. ' + keep(bg),
  },
  // sarees hang folded over a slim hanger, like a saree shop display: long, narrow, border and pallu showing (Hanger Look → Women)
  saree: {
    clean: 'Keep this exact same saree exactly as it is in the photo: same colours, print, border and pallu. '
      + `Only remove everything around it (background, floor, wall, other items) and put it on a ${bg} background with no shadow. `
      + 'If a person wears it, remove the person and show only the saree. Do not add or change any text or logo. Photorealistic e-commerce product photo.',
    front: 'Show this exact same saree folded lengthwise and draped over a simple slim clothes hanger, like a saree shop display: '
      + 'a long, narrow, straight panel hanging down from the hanger, seen straight from the front, with soft vertical folds, '
      + 'the decorated border running down both long edges and the pallu design showing on the front. No blouse, no person, not worn, not wrapped around anything. '
      + NO_RAIL + keep(bg),
    side: 'Show this exact same saree folded lengthwise and draped over a simple slim clothes hanger, like a saree shop display, '
      + 'seen from the side as a narrow side profile: the fold over the hanger and the long panel hanging straight down, a little of the border showing. '
      + 'No blouse, no person, not worn. ' + NO_RAIL + keep(bg),
  },
  shoe: {
    clean: 'Keep this exact same shoe exactly as it is in the photo: same angle, same position, same size, same colours, laces, logos and sole. '
      + `Only remove everything around it (floor, rug, fur, shelf, box, hands, other shoes) and put it on a ${bg} background `
      + 'with no shadow. If the bottom of the sole sinks into a fluffy rug or fur, show the whole sole: continue it with the same colour, shape and texture '
      + 'as the visible part, ending in one clean, smooth, crisp bottom edge, with no fur strands, fuzz or rug left on or under it. '
      + 'Also remove paper stuffing inside the shoe, price tags and plastic tag loops or strings that are not part of the shoe. '
      + 'Do not redraw, restyle or change the shoe, do not add or change any text or logo. '
      + 'Sharp focus and fine detail on the upper, laces and stitching, the whole shoe in the picture with empty space around it. Photorealistic e-commerce product photo.',
    front: 'Show this exact same single shoe seen from the outer side (classic side profile, toe pointing left). ' + keep(bg),
    side: 'Show this exact same single shoe seen at a three-quarter angle from the front. ' + keep(bg),
  },
});

// The caller must be on the team: an active entry in admins/{email} (read with their own login, so the token is real),
// or the Owner (no entry needed: the read then answers 404, which Firestore only does for a valid login).
export async function teamCaller(req) {
  const auth = req.headers.authorization || '';
  const idToken = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  let claims = {};
  try { claims = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString('utf8')); } catch (e) { /* bad token */ }
  const email = String(claims.email || '').toLowerCase();
  if (!email) return { error: 'Please sign in.', status: 401 };
  const r = await fetch(`${FS}/documents/admins/${encodeURIComponent(email)}`, { headers: { Authorization: `Bearer ${idToken}` } });
  if (r.ok) {
    const f = Object.fromEntries(Object.entries((await r.json()).fields || {}).map(([k, v]) => [k, val(v)]));
    if (f.active === false) return { error: 'Your team access is off.', status: 403 };
    return { email, role: ['owner', 'manager'].includes(f.role) ? f.role : 'admin' };
  }
  if (r.status === 404 && claims.email_verified === true) {
    const owners = await ownerEmails(await accessToken());
    if (owners.has(email)) return { email, role: 'owner' };
  }
  let why = '';
  try { why = ((await r.json()).error || {}).status || ''; } catch (e) { /* no body */ }
  console.error('ai-photo team check', email, r.status, why, claims.email_verified);
  if (r.status === 429) return { error: quotaMsg(), status: 503 };
  return { error: `Only the team can use this (${r.status}${why ? ` ${why}` : ''}). You are signed in as ${email}, which is not a team account: sign out and sign in again with your Dorzi team / Owner Google account.`, status: 403 };
}

// { src } or { src: null, blocked } (the photo's website refused our server: 403 / 429)
async function readSourceInfo(source) {
  const s = String(source || '');
  const m = s.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (m) return { src: { mime: m[1] === 'image/jpg' ? 'image/jpeg' : m[1], data: m[2] } };
  if (!/^https:\/\/[^\s]+$/.test(s) || s.length > 2000) return { src: null };
  // supplier photos often come through a Next.js image link (site.com/_next/image?url=…): try the real photo first
  const tries = [];
  try {
    const u = new URL(s);
    const inner = u.pathname.endsWith('/_next/image') && u.searchParams.get('url');
    if (inner && /^https:\/\//.test(inner)) tries.push(inner);
    else if (inner && inner.startsWith('/')) tries.push(`${u.origin}${inner}`);
  } catch (e) { /* not a URL */ }
  tries.push(s);
  // last try: the free wsrv.nl image proxy (the site shows supplier photos through it too). Some supplier CDNs
  // (media.selfshop.com.bd) answer 403 to Vercel's servers but not to wsrv; it also turns .jfif / avif into a JPEG.
  if (!/^https:\/\/wsrv\.nl\//.test(s)) tries.push(`https://wsrv.nl/?url=${encodeURIComponent(tries[0])}&w=1536&output=jpg&q=90`);
  let blocked = false;
  // a shop CDN that answers 429 (too many requests) often works a moment later: try that link once more
  for (let k = 0; k < tries.length; k += 1) {
    const url = tries[k];
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 15000);
    try {
      const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'image/png,image/jpeg,image/webp;q=0.9,*/*;q=0.5' } });
      let type = String(r.headers.get('content-type') || '').split(';')[0].trim();
      if (!r.ok) {
        console.error('ai-photo source', url.slice(0, 160), r.status, type);
        if (r.status === 429 && tries.indexOf(url) === k && tries.length < 7) { await new Promise((ok) => setTimeout(ok, 1500)); tries.splice(k + 1, 0, url); }
        if (r.status === 403 || r.status === 429) blocked = true;
        continue;
      }
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > 8 * 1024 * 1024) { console.error('ai-photo source too big', url.slice(0, 160), buf.length); continue; }
      // some shops send a JPEG (.jfif) as text/plain or octet-stream: trust the file's first bytes, not the header
      const sniff = buf[0] === 0xff && buf[1] === 0xd8 ? 'image/jpeg'
        : buf[0] === 0x89 && buf[1] === 0x50 ? 'image/png'
          : buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP' ? 'image/webp' : '';
      if (sniff) type = sniff;
      if (!/^image\/(png|jpeg|webp)$/.test(type)) { console.error('ai-photo source type', url.slice(0, 160), type); continue; }
      return { src: { mime: type, data: buf.toString('base64') } };
    } catch (e) { console.error('ai-photo source', url.slice(0, 160), e.message); } finally { clearTimeout(t); }
  }
  return { src: null, blocked };
}
const readSource = async (source) => (await readSourceInfo(source)).src;

async function usage(token, day, add = 0) {
  const path = `${FS}/documents/aiUsage/${day}`;
  const r = await fetch(path, { headers: { Authorization: `Bearer ${token}` } });
  const now = r.ok ? Number(val(((await r.json()).fields || {}).count) || 0) : 0;
  if (!add) return now;
  await fetch(`${path}?updateMask.fieldPaths=count&updateMask.fieldPaths=updatedAt`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { count: { integerValue: String(now + add) }, updatedAt: { stringValue: new Date().toISOString() } } }),
  });
  return now + add;
}

// one Gemini call; { image } / { next: true } (model not available, try the next) / { error, code }
async function callGemini(key, model, src, prompt) {
  const r = await fetch(`${GEMINI}/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ inlineData: { mimeType: src.mime, data: src.data } }, { text: prompt }] }],
      generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
    }),
  });
  let j = {};
  try { j = await r.json(); } catch (e) { /* not json */ }
  if (r.ok) {
    const parts = (((j.candidates || [])[0] || {}).content || {}).parts || [];
    const img = parts.find((p) => (p.inlineData || p.inline_data) && /^image\//.test((p.inlineData || p.inline_data).mimeType || (p.inlineData || p.inline_data).mime_type || ''));
    if (!img) return { error: 'Gemini did not send a picture back (it may have refused this photo). Try again or use another photo.', code: 'no-image' };
    const d = img.inlineData || img.inline_data;
    return { image: `data:${d.mimeType || d.mime_type};base64,${d.data}` };
  }
  const msg = String((j.error && j.error.message) || '');
  const status = String((j.error && j.error.status) || '');
  if (r.status === 404 || /not found|is not supported|unknown model/i.test(msg)) return { next: true };
  if (r.status === 429 || status === 'RESOURCE_EXHAUSTED' || /billing|quota|credit|exceeded/i.test(msg)) {
    return { error: 'Your Gemini API credit / quota is finished (or billing is off).', code: 'no-credit' };
  }
  if (/api key|API_KEY/i.test(msg) || r.status === 401 || r.status === 403) return { error: 'The Gemini API key is not valid.', code: 'bad-key' };
  return { error: `Gemini could not make the picture (${r.status}). Try again.`, code: 'failed' };
}

// one OpenRouter call (OpenAI-style chat with image output); same answers as callGemini
async function callOpenRouter(key, model, src, prompt) {
  const r = await fetch(OPENROUTER, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'HTTP-Referer': 'https://dorzi.store', 'X-Title': 'Dorzi' },
    body: JSON.stringify({
      model,
      modalities: ['image', 'text'],
      messages: [{ role: 'user', content: [
        { type: 'image_url', image_url: { url: `data:${src.mime};base64,${src.data}` } },
        { type: 'text', text: prompt },
      ] }],
    }),
  });
  let j = {};
  try { j = await r.json(); } catch (e) { /* not json */ }
  const err = j.error || {};
  const msg = String(err.message || '');
  if (r.ok && !j.error) {
    const m = ((j.choices || [])[0] || {}).message || {};
    const url = (((m.images || [])[0] || {}).image_url || {}).url || '';
    if (!/^data:image\//.test(url)) return { error: 'The AI did not send a picture back (it may have refused this photo). Try again or use another photo.', code: 'no-image' };
    return { image: url };
  }
  const code = Number(err.code || r.status);
  if (code === 402 || /credit|insufficient|balance|limit exceeded|key limit/i.test(msg)) {
    return { error: 'Your OpenRouter credit is finished (or this key reached its limit).', code: 'no-credit' };
  }
  if (code === 401 || code === 403) return { error: 'The OpenRouter API key is not valid.', code: 'bad-key' };
  if (code === 404 || /not a valid model|model.*(not found|does not exist|unavailable)|no endpoints/i.test(msg)) return { next: true };
  if (code === 429) return { error: 'Too many AI requests right now. Wait a minute and try again.', code: 'failed' };
  return { error: `The AI could not make the picture (${code}). Try again.`, code: 'failed' };
}

// OpenAI image edit (gpt-image) for the same front / side / clean photo: used when OpenRouter's credit is finished
// (or no OpenRouter / Gemini key) and OPENAI_API_KEY is set (Evan, 5 Dec 2026: use the OpenAI credit).
// Same prompt and flat key-colour background, so the browser removes the background as before.
const OPENAI_EDITS = 'https://api.openai.com/v1/images/edits';
const OA_DEFAULT = ['gpt-image-2.6-sunburst', 'gpt-image-2.6-flare', 'gpt-image-2.5-sunburst', 'gpt-image-2']; // gpt-image-1.x were shut down (Oct / Dec 2026)
// the image models this key can use (newest first), from OpenAI's own list; the fixed names only when that list fails
async function oaModels(key) {
  let found = [];
  try {
    const r = await fetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${key}` } });
    const j = await r.json();
    found = (j.data || []).filter((m) => /image/i.test(m.id) && !/dall-e|preview|audio|realtime/i.test(m.id))
      .sort((a, b) => (Number(b.created) || 0) - (Number(a.created) || 0)).map((m) => m.id);
  } catch (e) { /* use the fixed names */ }
  return [...new Set([process.env.OPENAI_PHOTO_MODEL, ...found, ...OA_DEFAULT].filter(Boolean))].slice(0, 6);
}
// wide = a shoe 'clean' picture: landscape and already transparent (no key colour to cut out in the browser)
async function callOpenAIPhoto(key, model, src, prompt, square, fidelity = true, wide = false) {
  const form = new FormData();
  form.append('model', model);
  form.append('prompt', prompt);
  form.append('image[]', new Blob([Buffer.from(src.data, 'base64')], { type: src.mime }), `photo.${src.mime.split('/')[1].replace('jpeg', 'jpg')}`);
  form.append('size', wide ? '1536x1024' : square ? '1024x1024' : '1024x1536');
  form.append('background', wide ? 'transparent' : 'opaque');
  form.append('output_format', 'png');
  form.append('quality', process.env.OPENAI_PHOTO_QUALITY || 'medium');
  form.append('n', '1');
  if (fidelity) form.append('input_fidelity', 'high'); // keep the product's print / logo / colour
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 240000);
  try {
    const r = await fetch(OPENAI_EDITS, { method: 'POST', signal: ctrl.signal, headers: { Authorization: `Bearer ${key}` }, body: form });
    let j = {};
    try { j = await r.json(); } catch (e) { /* not json */ }
    const msg = String((j.error && j.error.message) || '');
    if (r.ok) {
      const b64 = ((j.data || [])[0] || {}).b64_json;
      return b64 ? { image: `data:image/png;base64,${b64}` } : { error: 'OpenAI did not send a picture back. Try again or use another photo.', code: 'no-image' };
    }
    if (fidelity && /input_fidelity/i.test(msg)) return callOpenAIPhoto(key, model, src, prompt, square, false, wide);
    console.log('OpenAI photo', model, r.status, msg.slice(0, 300));
    if (/verif/i.test(msg)) return { error: 'OpenAI asks you to verify your organization before it makes pictures: platform.openai.com/settings/organization/general → Verify Organization.', code: 'verify' };
    if (r.status === 429 && /quota|billing|credit/i.test(msg)) return { error: 'Your OpenAI credit is finished.', code: 'no-credit' };
    if (r.status === 401) return { error: 'The OpenAI API key is not valid.', code: 'bad-key' };
    if (r.status === 400 && /safety|moderation|rejected/i.test(msg)) return { error: 'OpenAI refused this photo. Try another photo.', code: 'no-image' };
    if (/model/i.test(msg) && (r.status === 403 || r.status === 404 || /does not exist|not found|invalid|not supported|unknown|access/i.test(msg))) return { next: true, msg };
    if (r.status === 429) return { error: 'Too many AI requests right now. Wait a minute and try again.', code: 'failed' };
    return { error: `OpenAI could not make the picture (${r.status}). Try again.`, code: 'failed' };
  } catch (e) {
    return { error: 'OpenAI took too long. Try again.', code: 'failed' };
  } finally { clearTimeout(t); }
}

export default async function aiPhoto(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only.' });
  // a customer trying another colour on a Shop the Look model (signed in, limited per day): ./ailook.js
  const bodyC = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  if (bodyC.view === 'look-color') return lookColor(req, res, { body: bodyC, readSource });
  const who = await teamCaller(req);
  if (who.error) return res.status(who.status).json({ error: who.error });
  const body0 = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  // Shop the Look: a model wearing several products (OpenAI), Owner / Manager only
  // (+ 'look-cutout': only remove the background of an uploaded model picture)
  if (body0.view === 'look' || body0.view === 'look-cutout') {
    if (who.role === 'admin') return res.status(403).json({ error: 'Only the Owner or a Manager can make looks.' });
    const token = await accessToken();
    const day = new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);
    const limit = dailyLimit();
    if ((await usage(token, day)) >= limit) return res.status(429).json({ error: `Today's AI photo limit (${limit}) is used up. Try again tomorrow.`, code: 'daily-limit' });
    return (body0.view === 'look' ? makeLook : cutoutLook)(req, res, { body: body0, readSource, token, day, usage });
  }
  const orKey = process.env.OPENROUTER_API_KEY;
  const key = process.env.GEMINI_API_KEY;
  const oaKey = process.env.OPENAI_API_KEY;
  const provider = orKey ? 'openrouter' : key ? 'gemini' : 'openai';
  if (!orKey && !key && !oaKey) return res.status(503).json({ error: 'AI photos are not set up yet (no OPENROUTER_API_KEY, GEMINI_API_KEY or OPENAI_API_KEY in Vercel).', code: 'no-key', provider: 'openrouter' });

  const body = body0;
  const view = ['front', 'side', 'clean'].includes(body.view) ? body.view : 'front';
  const kind = ['shoe', 'bag', 'saree', 'long', 'panjabi'].includes(body.kind) ? body.kind : 'garment';
  const bg = BACKGROUNDS[body.bg] || BACKGROUNDS.green;
  const prompt = prompts(bg)[kind][view];
  const info = await readSourceInfo(body.source);
  const src = info.src;
  if (!src && info.blocked) return res.status(400).json({ error: 'The website of this photo does not let our server download it. Pick another photo.', code: 'bad-source' });
  if (!src) return res.status(400).json({ error: 'This photo could not be opened. Use a JPG / PNG / WebP photo or link.', code: 'bad-source' });

  const token = await accessToken();
  const day = new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10); // Bangladesh day
  const limit = dailyLimit();
  if ((await usage(token, day)) >= limit) {
    return res.status(429).json({ error: `Today's AI photo limit (${limit}) is used up. Try again tomorrow.`, code: 'daily-limit' });
  }

  // OpenAI (when its key is set): after OpenRouter / Gemini run out of credit, or as the only key
  // shoes 'clean': always OpenAI when its key is set (Evan, 6 Dec 2026: clearest result, like Shop the Look),
  // on a transparent background, landscape
  const shoeClean = kind === 'shoe' && view === 'clean';
  const viaOpenAI = async () => {
    const tried = [];
    const oaPrompt = shoeClean ? prompts('fully transparent').shoe.clean : prompt;
    for (const model of await oaModels(oaKey)) {
      const out = await callOpenAIPhoto(oaKey, model, src, oaPrompt, kind === 'shoe', true, shoeClean);
      if (out.next) { tried.push(`${model}: ${String(out.msg || '').slice(0, 80)}`); continue; }
      if (out.error) return res.status(out.code === 'no-credit' ? 402 : 502).json({ error: out.error, code: out.code, provider: 'openai' });
      await usage(token, day, 1);
      return res.status(200).json({ image: out.image, model, provider: 'openai' });
    }
    return res.status(502).json({ error: `No OpenAI image model is available for this key. Tried: ${tried.join(' | ') || 'none'}`, code: 'failed', provider: 'openai' });
  };
  if (provider === 'openai' || (shoeClean && oaKey)) return viaOpenAI();

  const list = provider === 'openrouter' ? orModels() : models();
  for (const model of list) {
    const out = provider === 'openrouter'
      ? await callOpenRouter(orKey, model, src, prompt)
      : await callGemini(key, model, src, prompt);
    if (out.next) continue;
    if (out.error) {
      if (out.code === 'no-credit' && oaKey) return viaOpenAI();
      return res.status(out.code === 'no-credit' ? 402 : 502).json({ error: out.error, code: out.code, provider });
    }
    await usage(token, day, 1);
    return res.status(200).json({ image: out.image, model, provider });
  }
  if (oaKey) return viaOpenAI();
  const envName = provider === 'openrouter' ? 'OPENROUTER_IMAGE_MODEL' : 'GEMINI_IMAGE_MODEL';
  return res.status(502).json({ error: `No image model is available for this key. Set ${envName} in Vercel.`, code: 'failed', provider });
}
