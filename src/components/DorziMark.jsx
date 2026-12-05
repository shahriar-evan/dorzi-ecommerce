import React from 'react';

// The Dorzi logo (was Kyvro until Nov 2026; the component keeps its old name so nothing else has to change).
//   default : the full flat logo (yellow + white / black, new design 6 Dec 2026): shirt-collar "D" with a ring, button "O", "RZ", needle, stitched thread and spool (public/brand/dorzi-logo-*.webp, cut out of Evan's own logo picture: black background made transparent; the light-mode copy has the white parts turned black)
//   icon    : only the shirt-collar "D" (public/brand/dorzi-mark-*.webp), for tight spots and next to a Premium shop's own name
// Light mode: black letters + red (the gold parts are red since 28 Nov 2026). Dark mode: gold letters / white needles. The same on every store theme.
// Both pictures are always on the page (one hidden), so switching light / dark shows the right one at once.
// Size it with a height class (h-8, h-10 ...); the width follows. Files are made by .claude/logo-export/dorzi (make.py +
// mark.py from dorzi-logo-v6-source.jpg; the old v4 files are in old-v4/).
// ?v= changes when the pictures are redrawn, so browsers never keep an old copy.
const V = '5';
export default function DorziMark({ dark = false, className = '', title = 'Dorzi', icon = false }) {
  const kind = icon ? 'mark' : 'logo';
  return (
    <span className={`dorzi-mark inline-flex items-center ${className}`} role="img" aria-label={title}>
      <img src={`/brand/dorzi-${kind}-black.webp?v=${V}`} alt="" draggable={false} className={`h-full w-auto select-none ${dark ? 'hidden' : ''}`} />
      <img src={`/brand/dorzi-${kind}-gold.webp?v=${V}`} alt="" draggable={false} className={`h-full w-auto select-none ${dark ? '' : 'hidden'}`} />
    </span>
  );
}
