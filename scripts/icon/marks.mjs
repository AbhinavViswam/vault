// Vault "V" icon variants. Marks are drawn in a 100×100 box, centred.
export const BG = `
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#8b5cf6"/>
    <stop offset="0.55" stop-color="#7c3aed"/>
    <stop offset="1" stop-color="#4c1d95"/>
  </linearGradient>`;

export const MARKS = {
  // 1. Bold geometric V with rounded ends.
  bold: (c = '#fff') => `
    <path d="M27 30 L50 72 L73 30" fill="none" stroke="${c}" stroke-width="15" stroke-linecap="round" stroke-linejoin="round"/>`,

  // 2. A coin dropping into the V — "money goes into your vault".
  coin: (c = '#fff') => `
    <path d="M24 40 L50 76 L76 40" fill="none" stroke="${c}" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="50" cy="31" r="10.5" fill="${c}"/>`,

  // 3. Faceted V — two folded planes, the right one slightly translucent.
  facet: (c = '#fff') => `
    <path d="M22 28 H38 L54 62 L50 74 Z" fill="${c}"/>
    <path d="M62 28 H78 L50 74 L46 62 Z" fill="${c}" fill-opacity="0.62"/>`,

  // 4. V inside a ring — a nod to a round vault door.
  ring: (c = '#fff') => `
    <circle cx="50" cy="50" r="34" fill="none" stroke="${c}" stroke-width="6"/>
    <path d="M36 38 L50 64 L64 38" fill="none" stroke="${c}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>`,
};

/** Full launcher-style icon (rounded square) for previews. */
export function iconSvg(mark, size = 512) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">
  <defs>${BG}</defs>
  <rect width="100" height="100" rx="23" fill="url(#bg)"/>
  <g transform="translate(50 50) scale(0.78) translate(-50 -50)">${MARKS[mark]()}</g>
</svg>`;
}
