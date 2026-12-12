import { FS, accessToken, val, quotaMsg } from '../_sslc.js';
import { ownerEmails } from '../_owners.js';
// POST /api/plan?action=ai-photo with { view: 'look', sources: [2-4 product photos; couple up to 10], who: 'men' | 'women' | 'couple' (+ fors ['him'|'her' per photo], pose arm|hands|side|look), holdBag: 1-based index of a bag to hold out (women),
//   styleRef?: data URL of a model photo to recreate (pose, grip, crop; never its clothes), sameFace (default true): keep that photo's face, refShape: landscape | portrait | square }  (Owner / Manager)
// "Shop the Look" (home page): one standing model wearing exactly these products, full body, on a TRANSPARENT background,
// made with OpenAI image editing (gpt-image, several input pictures at once). Nothing is saved here: the Admin page shows
// the picture and the team member saves the look (looks/{id}) if it is right.
//
// Environment: OPENAI_API_KEY (platform.openai.com, prepaid credit). Optional OPENAI_IMAGE_MODEL, OPENAI_IMAGE_QUALITY
// (low | medium | high, default medium; the Admin can ask for 'high' = Premium). Counted in the same aiUsage/{day} as the other AI photos.
const OPENAI_EDITS = 'https://api.openai.com/v1/images/edits';
// gpt-image-1 / 1.5 / 1-mini were shut down by OpenAI (Oct 23 and Dec 1, 2026); gpt-image-2 ends Feb 10, 2027
const FIXED = ['gpt-image-2.6-sunburst', 'gpt-image-2.6-flare', 'gpt-image-2.5-sunburst', 'gpt-image-2'];
// the key's own image models (newest first, read once per server start) + the fixed names, so a new OpenAI model works without a code change
let listed = null;
async function models(key) {
  if (!listed) {
    listed = fetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${key}` } })
      .then((r) => r.json())
      .then((j) => (j.data || []).filter((m) => /^gpt-image/i.test(m.id) && !/^gpt-image-1/i.test(m.id))
        .sort((a, b) => (Number(b.created) || 0) - (Number(a.created) || 0)).map((m) => m.id))
      .catch(() => []);
  }
  return [...new Set([process.env.OPENAI_IMAGE_MODEL, ...FIXED, ...(await listed)].filter(Boolean))].slice(0, 6);
}
const quality = (q) => (['medium', 'high'].includes(q) ? q : ['low', 'medium', 'high'].includes(process.env.OPENAI_IMAGE_QUALITY) ? process.env.OPENAI_IMAGE_QUALITY : 'medium');

// a different person and pose each time (the Admin sends a number), so several looks do not look like one model
const MEN = ['short neat black hair, light stubble', 'textured medium black hair, clean shaven', 'short fade haircut, trimmed beard', 'wavy dark hair, clean shaven'];
const WOMEN = ['long straight black hair', 'shoulder-length wavy dark hair', 'hair in a neat low bun', 'long loose curls',
  'long voluminous dark brown waves with a soft side part', 'sleek high ponytail'];
const POSES = ['standing relaxed, one hand in a pocket', 'standing straight, arms relaxed at the sides', 'mid-step walking pose toward the camera', 'standing with weight on one leg, slight three-quarter turn'];
const WOMEN_POSES = ['standing with weight on one leg, slight three-quarter turn, one hand lightly touching her hair',
  'mid-step walking pose toward the camera, arms moving naturally', 'standing straight, one hand on her hip, chin slightly down',
  'body turned to the side, looking back over her shoulder at the camera'];
// women's looks with a bag: a different handbag campaign pose each time, the bag always big, sharp and fully visible
const BAG_POSES = [
  (k) => `body turned slightly to the side, one arm stretched straight out toward the camera holding the bag from input picture ${k} by its body, `
    + 'so the bag is close to the lens, large and sharp in the foreground, its chain / strap hanging down freely; the other arm relaxed; head tilted a little, looking into the camera',
  (k) => `standing facing the camera and holding the bag from input picture ${k} out toward the camera in one hand, `
    + 'that arm stretched forward so the bag hangs in front of her body at chest height, the other arm relaxed at her side',
  (k) => `holding the bag from input picture ${k} in both hands in front of her at waist height, presenting it to the camera, slight three-quarter turn`,
  (k) => `the bag from input picture ${k} on her shoulder by its strap, one hand on the strap, the other hand lifting the bag a little forward toward the camera`,
];
const BAG_RULE = ' (the bag large, sharp and fully visible: its whole shape, strap / handle and front design exactly as in its picture)';
// a jacket over a top: worn open, the top under it straight and clearly visible (the AI often twisted / hid the inner top)
const LAYER = (outer, inner) => `LAYERING: the item in input picture ${outer} is the OUTER layer and the item in input picture ${inner} is worn UNDER it. `
  + `Wear the outer layer OPEN (unbuttoned / unzipped), its two front sides falling straight and evenly on both sides. The top from picture ${inner} `
  + 'is fully visible in the opening from its collar down to its hem, sitting straight, flat and symmetric on the chest and centred on the body, '
  + 'its collar neat and on top of the jacket collar line, its hem visible below or at the jacket hem, never tucked into the jacket. '
  + 'Its pattern (stripes, checks, print) runs straight and level exactly as in its picture: horizontal stripes stay horizontal and parallel, '
  + 'never bent, twisted, slanted, wavy or pulled to one side. ';
// it must look like a real photo of a real person: the legs and feet went wrong most often (thin, bent, twisted, floating shoes)
const REAL = 'REALISM: this must look like an unedited real camera photo of a real person, not a render, illustration or doll. '
  + 'Real adult anatomy: about 7.5 heads tall, natural shoulder width, arms and legs of true human length and thickness, real knees and ankles. '
  + 'LEGS AND FEET: both legs straight and natural, weight on the feet, hips level; trousers with real volume, falling straight and breaking naturally on the shoes, '
  + 'the hem resting on the top of the shoe, never sucked in, tapered to a point or floating; ankles hidden or natural; '
  + 'both shoes the same real size, planted flat as if on a floor, toes pointing forward or slightly outward, a natural gap between the feet, '
  + 'correct left and right shoe, laces and sole exactly as in the shoe picture, no melted, merged, bent, sideways or missing shoes. '
  + 'Correct perspective from head to toe with the camera at chest height, no stretched or shrunken body parts. ';
const TAIL = 'TEXT ON THE CLOTHES: any words, letters, numbers or logos printed on an item must be copied EXACTLY as in its input picture: the same words '
  + 'spelled letter for letter, the same font, size, colour, place on the garment and direction, readable and never mirrored, scrambled, misspelled or '
  + 'shortened (for example a trouser printed "I LOVE MY GIRLFRIEND" must still read "I LOVE MY GIRLFRIEND"). If a text cannot be copied exactly, '
  + 'keep that area as in the picture rather than inventing letters. Do not add, translate or invent any other text, logo or brand name. No other clothing, bag, hat, glasses, jewellery or accessory that is not in the pictures '
  + '(if no trousers or shoes are given, use plain simple neutral ones). '
  + 'PRODUCT PHOTOS ARE ONLY FOR THE ITEM: take from each input picture only the product itself. Leave out everything else in it: hang tags, price tags, '
  + 'paper labels, stickers, ID cards, name badges, lanyards, safety pins, hangers, mannequins, the photo model\'s face, phone, bag, jewellery or other clothes. '
  + 'No card, tag or badge hanging on or clipped to any garment. '
  + 'Fully TRANSPARENT background: no floor, no wall, no shadow on the ground, no props, no text, no watermark. Ultra sharp, premium e-commerce campaign quality.';
const lookPrompt = (who, n, v = 0, bag = 0, roles = [], own = '') => {
  const person = who === 'women' ? `a young South Asian woman in her twenties, ${WOMEN[v % WOMEN.length]}` : `a young South Asian man in his twenties, ${MEN[v % 4]}`;
  const hasBag = who === 'women' && bag >= 1 && bag <= n;
  const pose = own ? `POSE AND STYLE: ${own}${hasBag ? ` (holding the bag from input picture ${bag}${BAG_RULE})` : ''}` : hasBag ? BAG_POSES[Math.floor(v / 4) % BAG_POSES.length](bag) + BAG_RULE
      : (who === 'women' ? WOMEN_POSES : POSES)[Math.floor(v / 4) % 4];
  const frame = 'full body from head to shoes, centred, with some empty space above the head and below the feet';
  const outer = roles.indexOf('outer') + 1;
  const inner = roles.indexOf('inner') + 1;
  const layer = outer && inner && outer <= n && inner <= n ? LAYER(outer, inner) : '';
  return `High-end fashion lookbook photograph of ${person}, ${pose}, ${frame}. `
  + 'Shot on a full-frame camera with an 85mm lens from chest height (so the legs and shoes keep true proportions), soft diffused studio key light '
  + 'with gentle fill, natural realistic shadows on the body and clothes. A real human: natural realistic face with true-to-life skin texture and pores, '
  + 'natural eyes and expression, realistic hair, correct hands with five fingers, natural body proportions. Calm confident expression, looking at the camera. '
  + REAL
  + `The person wears EXACTLY the ${n} items shown in the ${n} input pictures, all together as one outfit, with a natural fit and realistic fabric folds and drape: `
  + 'keep each item\'s exact colour, shade, fabric texture, pattern, print, stitching, buttons, zips, collar and pockets. '
  + layer
  + TAIL;
};
// style photo given: the look is an EDIT of that photo (sent first: input_fidelity high keeps it closest), products are pictures 2 … n+1.
// Everything stays as in the photo (person, pose, hands, crop); only the garments / bag that a product replaces change.
// sameFace (default on): the same face; off = a new face, the rest unchanged.
const styledPrompt = (who, n, bag = 0, roles = [], sameFace = true) => {
  const k = bag >= 1 && bag <= n ? bag + 1 : 0;
  const outer = roles.indexOf('outer') + 1;
  const inner = roles.indexOf('inner') + 1;
  const items = Array.from({ length: n }, (_, i) => i + 2).filter((x) => x !== k);
  return 'EDIT input picture 1 (a photo of a person). Keep picture 1 IDENTICAL in everything except the products listed below: '
  + (sameFace ? 'the same person with the same face, identity and features, ' : `the same body and look but a different, original ${who === 'women' ? 'young South Asian woman\'s' : 'young South Asian man\'s'} face, `)
  + 'the same hair, make-up, skin tone, body shape and size, the exact same pose, shoulders, arms, every hand and finger in the same place, '
  + 'the same size of hands and head, the same head tilt, gaze and expression, the same camera angle, lens perspective, distance and crop, '
  + 'the person the same size and in the same place in the frame, the same lighting. Do not re-pose, re-frame, zoom, enlarge or redraw the person. '
  + (k ? `BAG: replace the bag in picture 1 with the bag from input picture ${k}: in the same hand, with the same grip and fingers, at the same place, `
    + 'angle and distance from the camera, about the same size in the frame (scaled only as much as its real shape needs), its chain / strap / handle hanging the same way; '
    + `the bag itself looks exactly like picture ${k}: shape, colour, material, embroidery, hardware and strap. ` : '')
  + (items.length ? `CLOTHES: dress the person in the item${items.length > 1 ? 's' : ''} from input picture${items.length > 1 ? 's' : ''} ${items.join(', ')}, each one replacing `
    + 'the garment of the same kind in picture 1 (a coat replaces the coat, a top the top, trousers the trousers, shoes the shoes), with the same fit, length and drape as that garment '
    + 'and the exact colour, shade, fabric, pattern, print, stitching, buttons, collar and pockets of the product. ' : '')
  + 'Every garment or accessory of picture 1 that no product replaces stays exactly as it is. '
  + (outer && inner ? LAYER(outer + 1, inner + 1) : '')
  + 'A real, unedited-looking photo: true-to-life skin, natural eyes, correct hands with five fingers. '
  + TAIL;
};

// ---- Couple look: a man and a woman together in one picture (who 'couple'), each wearing their own products ----
// fors[i] = 'him' | 'her' for input picture i+1; pose = how they stand (Admin pick)
const COUPLE_POSES = {
  arm: 'standing close side by side, his arm resting around her shoulders, her hand lightly on his waist, both smiling softly and looking at each other',
  hands: 'standing side by side holding hands, bodies turned slightly toward each other, both looking at the camera with relaxed smiles',
  side: 'standing side by side shoulder to shoulder, relaxed and confident, both looking at the camera',
  look: 'standing close facing slightly toward each other, looking into each other\'s eyes with gentle smiles, his hand in his pocket',
  walk: 'walking toward the camera hand in hand, mid-step, relaxed and happy, both looking ahead',
  back: 'standing back to back, arms crossed loosely, both turning their heads toward the camera with confident smiles',
  lean: 'standing side by side, her head resting lightly on his shoulder, his arm around her waist, both looking at the camera',
  hug: 'he stands just behind her with his arms wrapped gently around her waist, both smiling at the camera',
  laugh: 'standing close and laughing together naturally, a candid happy moment, bodies turned toward each other',
  twirl: 'he holds her raised hand as she turns in a playful twirl, both smiling, full outfits clearly visible',
  forehead: 'standing close facing each other, foreheads gently touching, eyes closed, soft romantic mood',
};
// the Admin's own words for the pose / style (team only): one line, plain text, at most 240 characters
const ownPose = (t) => String(t || '').replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240);
const listOf = (nums) => (nums.length === 1 ? `picture ${nums[0]}` : `pictures ${nums.slice(0, -1).join(', ')} and ${nums[nums.length - 1]}`);
// roles (from the Admin, per item): 'outer' (coat / jacket), 'inner', 'bottom', 'shoes', 'bag' … → layering + every item visible
const couplePrompt = (fors, v = 0, pose = 'arm', offset = 0, roles = []) => {
  const pick = (side) => fors.map((f, i) => ((f === 'her') === (side === 'her') ? i : -1)).filter((i) => i >= 0);
  const num = (i) => i + 1 + offset;
  const he = offset ? 'the man' : `a young South Asian man in his twenties, ${MEN[v % 4]},`;
  const she = offset ? 'the woman' : `a young South Asian woman in her twenties, ${WOMEN[v % WOMEN.length]},`;
  const one = (side, who, other) => {
    const idx = pick(side);
    const outer = idx.filter((i) => roles[i] === 'outer').map(num);
    const shoes = idx.some((i) => roles[i] === 'shoes');
    const bags = idx.filter((i) => roles[i] === 'bag').map(num);
    const pr = side === 'her' ? 'her' : 'his';
    return `${side === 'her' ? 'HER' : 'HIM'}: ${who} wears ALL ${idx.length} item${idx.length > 1 ? 's' : ''} from input ${listOf(idx.map(num))} together (and nothing ${other} wears); every one of them must be clearly visible. `
      + (outer.length ? `The coat / jacket from input ${listOf(outer)} is ${pr} OUTER LAYER: worn ON TOP of ${pr} other clothes, open at the front so the outfit underneath still shows, `
        + `its full length, colour, fabric and collar exactly as in its picture; never leave it out, never replace it. ` : '')
      + (bags.length ? `${pr === 'her' ? 'She' : 'He'} holds the bag from input ${listOf(bags)} in one hand or on the shoulder, in front of the body and turned to the camera, `
        + `large, sharp and FULLY visible (its whole shape, handle / strap and front design exactly as in its picture), never hidden behind the other person or left out. `
        : `${pr === 'her' ? 'She' : 'He'} carries NO bag, purse or clutch. `)
      + (shoes ? '' : side === 'her'
        ? 'She has no shoes in the pictures: she wears simple plain flat closed shoes (juttis) in a neutral colour that suit her outfit. '
        : 'He has no shoes in the pictures: he wears simple plain neutral shoes. ');
  };
  return one('him', he, 'she') + one('her', she, 'he')
  + 'Never swap items between them; each item is worn by one person only, with a natural fit and realistic fabric folds and drape, '
  + 'keeping each item\'s exact colour, shade, fabric texture, pattern, print, stitching, buttons, zips, collar and pockets. '
  + 'FEET: real human feet in real shoes for both of them, both feet planted flat on the same floor level, the shoes the right size for each body, '
  + 'natural ankles, no bare, tiny, pointed, floating, sunk or doll-like feet; a long dress or trousers fall naturally onto the shoes. ';
};
// refs: { him: k, her: k } = input picture numbers of the style photos (after the products), sameFace: keep their faces
const coupleRefText = (refs, sameFace) => {
  const one = (k, who, pr) => `Input picture ${k} is only a STYLE REFERENCE for ${who}: copy ${pr} pose, body angle, arm and hand position, head tilt, expression and hairstyle`
    + `${sameFace ? `, and ${pr} face and identity` : ''}, but NOT ${pr} clothes or accessories (${who === 'HIM' ? 'he' : 'she'} wears only ${pr} products). `;
  return (refs.him ? one(refs.him, 'HIM', 'his') : '') + (refs.her ? one(refs.her, 'HER', 'her') : '')
    + 'Put the two of them together naturally in one photo. ';
};
const coupleLookPrompt = (fors, v = 0, pose = 'arm', own = '', refs = null, sameFace = true, roles = []) => 'High-end fashion lookbook photograph of a stylish young couple, '
  + `${own ? `POSE AND STYLE: ${own}` : refs && refs.him && refs.her ? 'each posed like their style reference picture' : (COUPLE_POSES[pose] || COUPLE_POSES.arm)}. Both full body from head to shoes, standing close together and centred, the two of them filling the width, `
  + 'with some empty space above the heads and below the feet. He stands on the RIGHT side of the picture and she on the LEFT side; he is a little taller than her. '
  + 'Shot on a full-frame camera with an 85mm lens from chest height, soft diffused studio key light with gentle fill, natural realistic shadows on the bodies and clothes. '
  + 'Two real humans: natural realistic faces with true-to-life skin texture, natural eyes and expressions, realistic hair, correct hands with five fingers each, '
  + 'natural adult proportions for both, every hand that touches the other person placed naturally. '
  + REAL.replace(/a real person/g, 'two real people')
  + couplePrompt(fors, v, pose, 0, roles)
  + (refs && (refs.him || refs.her) ? coupleRefText(refs, sameFace) : '')
  + TAIL;
// style photo with a couple: keep the photo, dress him and her in their own products
const coupleStyledPrompt = (fors, sameFace = true) => 'EDIT input picture 1 (a photo of a couple, a man and a woman). Keep picture 1 IDENTICAL in everything except their clothes and accessories: '
  + (sameFace ? 'the same two people with the same faces, ' : 'the same bodies and looks but different, original young South Asian faces, ')
  + 'the same hair, skin, body shapes, the exact same poses, arms, hands and fingers, the same camera angle, crop, size in the frame and lighting. '
  + 'CLOTHES: ' + couplePrompt(fors, 0, 'arm', 1)
  + 'Each product replaces the garment of the same kind on that person. Every garment of picture 1 that no product replaces stays as it is. '
  + 'A real, unedited-looking photo: true-to-life skin, natural eyes, correct hands with five fingers. '
  + TAIL;

function toBlob(src) {
  const buf = Buffer.from(src.data, 'base64');
  return new Blob([buf], { type: src.mime });
}

// { image } / { next } / { error, code }
async function callOpenAI(key, model, sources, prompt, q, fmt = 'png', fidelity = '', size = '1024x1536') {
  const form = new FormData();
  form.append('model', model);
  form.append('prompt', prompt);
  sources.forEach((s, i) => form.append('image[]', toBlob(s), `item${i + 1}.${s.mime.split('/')[1].replace('jpeg', 'jpg')}`));
  form.append('size', size);
  form.append('background', 'transparent');
  form.append('output_format', fmt);
  if (fmt === 'webp') form.append('output_compression', '80');
  form.append('quality', quality(q));
  form.append('n', '1');
  // keep the person (face, body) of the first picture as it is (colour try-on)
  if (fidelity) form.append('input_fidelity', fidelity);
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 280000); // Premium (high) can take 1-3 minutes
  try {
    const r = await fetch(OPENAI_EDITS, { method: 'POST', signal: ctrl.signal, headers: { Authorization: `Bearer ${key}` }, body: form });
    let j = {};
    try { j = await r.json(); } catch (e) { /* not json */ }
    const msg = String((j.error && j.error.message) || '');
    if (r.ok) {
      const b64 = ((j.data || [])[0] || {}).b64_json;
      if (!b64) return { error: 'OpenAI did not send a picture back. Try again or use other photos.', code: 'no-image' };
      return { image: `data:image/${fmt};base64,${b64}` };
    }
    if (fidelity && /input_fidelity/i.test(msg)) return { retryPlain: true };
    if (/model/i.test(msg) && (r.status === 404 || /does not exist|not found|invalid model|not supported|unknown/i.test(msg))) return { next: true, msg: `${r.status} ${msg}` };
    if (/verif/i.test(msg)) return { error: 'OpenAI asks you to verify your organization before it makes pictures: platform.openai.com/settings/organization/general → Verify Organization.', code: 'verify' };
    if (r.status === 429 && /quota|billing|credit/i.test(msg)) return { error: 'Your OpenAI credit is finished.', code: 'no-credit' };
    if (r.status === 401) return { error: 'The OpenAI API key is not valid.', code: 'bad-key' };
    if (r.status === 400 && /safety|moderation|rejected/i.test(msg)) return { error: 'OpenAI refused these photos. Try other products or photos.', code: 'no-image' };
    if (r.status === 429) return { error: 'Too many AI requests right now. Wait a minute and try again.', code: 'failed' };
    return { error: `OpenAI could not make the picture (${r.status}${msg ? `: ${msg.slice(0, 160)}` : ''}). Try again.`, code: 'failed' };
  } catch (e) {
    return { error: 'OpenAI took too long. Try again (a look with fewer products is faster).', code: 'failed' };
  } finally { clearTimeout(t); }
}

// readSource / usage come from aiphoto.js (shared), so the limits and photo checks stay the same
export async function makeLook(req, res, { body, readSource, token, day, usage }) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return res.status(503).json({ error: 'Shop the Look pictures need OPENAI_API_KEY in Vercel (Production).', code: 'no-key', provider: 'openai' });
  const couple = body.who === 'couple';
  const list = (Array.isArray(body.sources) ? body.sources : []).slice(0, couple ? 10 : 6);
  if (list.length < 1) return res.status(400).json({ error: 'Pick at least 2 products.', code: 'bad-source' });
  const sources = [];
  for (const s of list) {
    const src = await readSource(s);
    if (!src) return res.status(400).json({ error: 'A product photo could not be opened. Use JPG / PNG / WebP photos.', code: 'bad-source' });
    sources.push(src);
  }
  // optional style reference picture (data URL from the Admin): sent last, after the products
  const n = sources.length;
  const who = body.who === 'women' ? 'women' : 'men';
  const roles = (Array.isArray(body.roles) ? body.roles : []).slice(0, 10).map((r) => String(r || '').slice(0, 10));
  const fors = Array.from({ length: n }, (_, i) => (Array.isArray(body.fors) && body.fors[i] === 'her' ? 'her' : 'him'));
  if (couple && (!fors.includes('him') || !fors.includes('her'))) return res.status(400).json({ error: 'A couple look needs products for him and for her.', code: 'bad-source' });
  const pose = COUPLE_POSES[body.pose] ? body.pose : 'arm';
  const bag = parseInt(body.holdBag, 10) || 0;
  let prompt;
  let size = '1024x1536';
  if (body.styleRef) {
    const ref = await readSource(body.styleRef);
    if (!ref) return res.status(400).json({ error: 'The style photo could not be opened. Use a JPG / PNG / WebP picture.', code: 'bad-source' });
    sources.unshift(ref); // first = kept closest by input_fidelity high
    prompt = couple ? coupleStyledPrompt(fors, body.sameFace !== false) : styledPrompt(who, n, bag, roles, body.sameFace !== false);
    // keep the photo's own shape, so the person is not re-framed (the Admin then puts it in the 2:3 look frame)
    size = { landscape: '1536x1024', square: '1024x1024' }[body.refShape] || '1024x1536';
  } else if (couple) {
    // his / her style photos (optional): sent after the products, named in the prompt as references only
    const refs = {};
    for (const k of ['him', 'her']) {
      const v = body[k === 'him' ? 'styleHim' : 'styleHer'];
      if (!v) continue;
      const ref = await readSource(v);
      if (!ref) return res.status(400).json({ error: `The ${k === 'him' ? 'his' : 'her'} style photo could not be opened. Use a JPG / PNG / WebP picture.`, code: 'bad-source' });
      sources.push(ref); refs[k] = sources.length;
    }
    prompt = coupleLookPrompt(fors, Math.max(0, parseInt(body.variant, 10) || 0), pose, ownPose(body.poseText), refs, body.sameFace !== false, roles);
  } else prompt = couple ? coupleLookPrompt(fors, Math.max(0, parseInt(body.variant, 10) || 0), pose, ownPose(body.poseText))
    : lookPrompt(who, n, Math.max(0, parseInt(body.variant, 10) || 0), bag, roles, ownPose(body.poseText));
  const tried = [];
  for (const model of await models(key)) {
    // high input fidelity keeps the products' prints and text closer to the photos
    let out = await callOpenAI(key, model, sources, prompt, body.quality, 'png', 'high', size);
    if (out.retryPlain) out = await callOpenAI(key, model, sources, prompt, body.quality, 'png', '', size);
    if (out.next) { tried.push(`${model}: ${String(out.msg || '').slice(0, 120)}`); continue; }
    if (out.error) return res.status(out.code === 'no-credit' ? 402 : 502).json({ error: out.error, code: out.code, provider: 'openai' });
    await usage(token, day, 1);
    return res.status(200).json({ image: out.image, model, provider: 'openai' });
  }
  console.error('ailook: no model', tried.join(' | '));
  return res.status(502).json({ error: `OpenAI did not make the picture. OpenAI said: ${tried.join(' | ') || 'nothing'}`, code: 'failed', provider: 'openai' });
}

// ---- Remove the background of a model picture (Admin → Shop the Look → Upload picture → ✨ Remove background with AI) ----
// { view: 'look-cutout', source: data URL } from the Owner / a Manager: the same person, clothes and text, only the background
// goes (transparent PNG). Counts in the same daily AI limit as the looks.
export async function cutoutLook(req, res, { body, readSource, token, day, usage }) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return res.status(503).json({ error: 'This needs OPENAI_API_KEY in Vercel (Production).', code: 'no-key', provider: 'openai' });
  const src = await readSource(body.source);
  if (!src) return res.status(400).json({ error: 'This picture could not be opened. Use a JPG / PNG / WebP picture.', code: 'bad-source' });
  const prompt = 'Remove the background of this photo and nothing else. Keep the person exactly as they are, pixel for pixel: the same face, '
    + 'hair, skin, body, pose, hands and expression, and the same clothes, shoes and accessories with their exact colours, fabric, folds, '
    + 'prints, logos and any text letter for letter. Do not redraw, restyle, retouch, crop or move anything. Keep the whole person from head '
    + 'to feet. Everything that is not the person (walls, floor, furniture, other people, shadows on the ground) becomes fully TRANSPARENT.';
  const tried = [];
  for (const model of await models(key)) {
    let out = await callOpenAI(key, model, [src], prompt, 'medium', 'png', 'high');
    if (out.retryPlain) out = await callOpenAI(key, model, [src], prompt, 'medium');
    if (out.next) { tried.push(`${model}: ${String(out.msg || '').slice(0, 120)}`); continue; }
    if (out.error) return res.status(out.code === 'no-credit' ? 402 : 502).json({ error: out.error, code: out.code, provider: 'openai' });
    await usage(token, day, 1);
    return res.status(200).json({ image: out.image, model, provider: 'openai' });
  }
  console.error('ailook: no model', tried.join(' | '));
  return res.status(502).json({ error: `OpenAI did not make the picture. OpenAI said: ${tried.join(' | ') || 'nothing'}`, code: 'failed', provider: 'openai' });
}

// ---- Live colour change (customers): { view: 'look-color', lookId, productId, color } with the visitor's Firebase login
// The model of a saved look wears that product in another colour. A picture made once is kept in lookColors/{look_product_colour}
// (public read, server writes) and shown to everybody after that for free. New pictures: at most LOOK_COLOR_PER_USER (10)
// per signed-in account a day (aiLookUsage/{uid}_{day}, server only; the team has no limit) and LOOK_COLOR_DAILY_LIMIT (100) in all.

// v2: pictures made from the 2:3 frame with high input fidelity (the first ones changed the person)
export const colorKey = (lookId, productId, color) => `v2_${lookId}_${productId}_${String(color || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)}`;
const perUser = () => Math.max(1, parseInt(process.env.LOOK_COLOR_PER_USER || '10', 10) || 10);
const allDay = () => Math.max(1, parseInt(process.env.LOOK_COLOR_DAILY_LIMIT || '100', 10) || 100);
const fsVal = (v) => (typeof v === 'number' ? { integerValue: String(v) } : { stringValue: String(v) });

async function readDoc(token, path) {
  const r = await fetch(`${FS}/documents/${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const j = await r.json();
  return Object.fromEntries(Object.entries(j.fields || {}).map(([k, v]) => [k, val(v)]));
}
async function writeDoc(token, path, data) {
  const fields = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, fsVal(v)]));
  const r = await fetch(`${FS}/documents/${path}`, { method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) });
  if (!r.ok) throw new Error(`Could not save (${r.status}).`);
}
// the visitor's login is real when Firestore accepts it for their own users/{uid} (200, or 404 = no document yet)
async function visitor(req) {
  const auth = req.headers.authorization || '';
  const idToken = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  let c = {};
  try { c = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString('utf8')); } catch (e) { /* bad token */ }
  const uid = String(c.user_id || c.sub || '');
  if (!uid || !/^[A-Za-z0-9]{10,128}$/.test(uid)) return null;
  const r = await fetch(`${FS}/documents/users/${uid}`, { headers: { Authorization: `Bearer ${idToken}` } });
  if (r.status === 429) return { quota: true }; // the database's daily free limit, not a missing login
  if (r.status !== 200 && r.status !== 404) return null;
  const email = String(c.email || '').toLowerCase();
  let team = false;
  if (email) {
    const a = await fetch(`${FS}/documents/admins/${encodeURIComponent(email)}`, { headers: { Authorization: `Bearer ${idToken}` } });
    if (a.ok) { const f = ((await a.json()).fields || {}); team = !(f.active && f.active.booleanValue === false); }
    else if (c.email_verified === true) team = (await ownerEmails(await accessToken())).has(email);
  }
  return { uid, team };
}

// width / height of a PNG or WebP (base64 data), or null
function picSize(src) {
  try {
    const b = Buffer.from(src.data.slice(0, 200), 'base64');
    if (b.toString('ascii', 1, 4) === 'PNG') return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
    if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
      const t = b.toString('ascii', 12, 16);
      if (t === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
      if (t === 'VP8L') { const v = b.readUInt32LE(21); return { w: 1 + (v & 0x3fff), h: 1 + ((v >> 14) & 0x3fff) }; }
      if (t === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    }
  } catch (e) { /* not a picture */ }
  return null;
}

const PIECE = (p) => {
  const t = `${p.category || ''} ${p.name || ''}`;
  if (p.gender === 'Shoes' || /shoe|sneaker|loafer|sandal|boot/i.test(t)) return 'shoes';
  if (/pant|jogger|trouser|jeans|cargo|shorts/i.test(t) && !/sweatshirt/i.test(t)) return 'trousers';
  return 'top';
};

export async function lookColor(req, res, { body, readSource }) {
  const key = process.env.OPENAI_API_KEY;
  const lookId = String(body.lookId || ''); const productId = String(body.productId || ''); const color = String(body.color || '').slice(0, 60);
  if (!/^look-[0-9]{10,16}$/.test(lookId) || !/^[A-Za-z0-9_-]{1,60}$/.test(productId) || !color) return res.status(400).json({ error: 'Which colour?' });
  const token = await accessToken();
  const id = colorKey(lookId, productId, color);
  const have = await readDoc(token, `lookColors/${id}`);
  if (have && have.image) return res.status(200).json({ image: have.image, cached: true });
  const who = await visitor(req);
  if (who && who.quota) return res.status(503).json({ error: quotaMsg(), code: 'quota' });
  if (!who) return res.status(401).json({ error: 'Please sign in with Google to try colours on the model.', code: 'sign-in' });
  if (!key) return res.status(503).json({ error: 'Colour try-on is not set up yet.', code: 'no-key' });
  const look = await readDoc(token, `looks/${lookId}`);
  const product = await readDoc(token, `products/${productId}`);
  if (!look || look.active !== true || !(look.items || []).some((it) => it.id === productId)) return res.status(404).json({ error: 'This look is not available.' });
  if (!product || (product.status || 'approved') !== 'approved' || !(product.colors || []).includes(color)) return res.status(404).json({ error: 'This colour is not available.' });

  const day = new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);
  const mine = `aiLookUsage/${who.uid}_${day}`;
  const used = Number(((await readDoc(token, mine)) || {}).count || 0);
  if (!who.team && used >= perUser()) return res.status(429).json({ error: `You can try ${perUser()} new colours a day. Come back tomorrow! · আজকের ${perUser()}টি শেষ, কাল আবার চেষ্টা করুন।`, code: 'user-limit', left: 0 });
  const all = `aiLookUsage/all_${day}`;
  const total = Number(((await readDoc(token, all)) || {}).count || 0);
  if (total >= allDay()) return res.status(429).json({ error: 'Colour try-on is busy today. Please try again tomorrow.', code: 'daily-limit' });

  const fix = (u) => (/^\//.test(u || '') ? `https://www.dorzi.store${u}` : u);
  const model = await readSource(look.image);
  const item = await readSource(fix((product.colorImages || {})[color] || product.image));
  if (!model || !item) return res.status(400).json({ error: 'The pictures could not be opened.' });
  // the model picture must be in the 2:3 frame the AI uses, else the person gets cut or changed
  const sz = picSize(model);
  if (!sz || Math.abs(sz.w / sz.h - 2 / 3) > 0.02) return res.status(409).json({ error: 'This look is being updated. Please try again a little later.', code: 'needs-frame' });
  const kind = PIECE(product);
  const prompt = `This is a precise clothing edit, not a new photo. The FIRST picture is the original: keep it exactly as it is, pixel for pixel, `
    + `except ONE garment. Replace only the ${kind} the person wears with the exact ${kind} from the SECOND picture, in the colour "${color}": `
    + 'the same product with its exact colour, shade, fabric, pattern, stripes, print, collar, buttons and details, fitted naturally on the same body with realistic folds. '
    + 'Do NOT change the person: the very same face, identity, skin tone, hair, expression, body shape and height, pose, arms and hands. '
    + 'Do NOT change anything else: the other clothes, the shoes, the framing, the size and position of the person, the empty space above the head and below the feet. '
    + 'The whole person stays fully inside the picture from the top of the head to the shoes. Do not add or change any text or logo. '
    + 'Keep the fully transparent background with no floor and no shadow. Photorealistic.';
  for (const m of await models(key)) {
    let out = await callOpenAI(key, m, [model, item], prompt, 'medium', 'webp', 'high');
    if (out.retryPlain) out = await callOpenAI(key, m, [model, item], prompt, 'medium', 'webp');
    if (out.next || out.retryPlain) continue;
    if (out.error) return res.status(502).json({ error: out.code === 'no-credit' ? 'Colour try-on is not available right now.' : out.error, code: out.code });
    if (out.image.length > 950000) return res.status(502).json({ error: 'The picture came out too big. Try again.' });
    // the picture is paid for: hand it back even if keeping it fails
    try {
      await writeDoc(token, mine, { count: used + 1, updatedAt: new Date().toISOString() });
      await writeDoc(token, all, { count: total + 1, updatedAt: new Date().toISOString() });
      await writeDoc(token, `lookColors/${id}`, { lookId, productId, color, image: out.image, createdAt: new Date().toISOString(), by: who.uid });
    } catch (e) { console.error('look-color save', e.message); }
    return res.status(200).json({ image: out.image, left: who.team ? null : perUser() - used - 1 });
  }
  return res.status(502).json({ error: 'Colour try-on is not available right now.' });
}
