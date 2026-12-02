// Key-shaped "V" variants, drawn in a 100×100 box.

/** Points along segment a→b with rectangular teeth cut into the side `side` (+1/-1). */
function teethEdge(a, b, teeth, depth, side) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy * side;
  const ny = ux * side;
  const pts = [a];
  for (const [t0, t1, d] of teeth) {
    const p0 = [a[0] + ux * len * t0, a[1] + uy * len * t0];
    const p1 = [a[0] + ux * len * t1, a[1] + uy * len * t1];
    const dd = depth * d;
    pts.push(p0, [p0[0] + nx * dd, p0[1] + ny * dd], [p1[0] + nx * dd, p1[1] + ny * dd], p1);
  }
  pts.push(b);
  return pts;
}
const poly = (pts) => `M${pts.map((p) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join(' L')} Z`;

export const KEYS = {
  // 1. Faceted V whose right arm is a key blade (teeth on its outer edge).
  teeth: (c = '#fff') => {
    const edge = teethEdge([78, 28], [50, 74], [[0.3, 0.42, 1], [0.5, 0.6, 0.6], [0.68, 0.8, 1]], 7, 1);
    return `
      <path d="M22 28 H38 L54 62 L50 74 Z" fill="${c}"/>
      <path d="M62 28 ${poly(edge).replace('M', 'L').replace(' Z', '')} L46 62 Z" fill="${c}" fill-opacity="0.62"/>`;
  },

  // 2. A key: round bow with a V cut out of it, blade running down with teeth.
  bowV: (c = '#fff') => `
    <mask id="cut"><rect width="100" height="100" fill="#fff"/>
      <path d="M38 24 L50 44 L62 24" fill="none" stroke="#000" stroke-width="7.5" stroke-linecap="round" stroke-linejoin="round"/>
    </mask>
    <circle cx="50" cy="31" r="20" fill="${c}" mask="url(#cut)"/>
    <path d="M45 48 H55 V86 L50 91 L45 86 Z" fill="${c}"/>
    <path d="M55 64 H64 V70 H55 Z M55 76 H61 V82 H55 Z" fill="${c}"/>`,

  // 3. V-shaped shield with a keyhole — a vault door you look into.
  keyhole: (c = '#fff') => `
    <mask id="kh"><rect width="100" height="100" fill="#fff"/>
      <circle cx="50" cy="42" r="7.5" fill="#000"/>
      <path d="M46 46 L54 46 L56.5 60 L43.5 60 Z" fill="#000"/>
    </mask>
    <path d="M20 24 Q20 20 24 20 H76 Q80 20 80 24 L53.5 76 Q50 82 46.5 76 Z" fill="${c}" mask="url(#kh)"/>`,

  // 4. Bold V that continues into a key blade: the V is the key's head.
  vKey: (c = '#fff') => `
    <path d="M26 18 L50 52 L74 18" fill="none" stroke="${c}" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M44.5 50 H55.5 V84 Q55.5 89 50 89 Q44.5 89 44.5 84 Z" fill="${c}"/>
    <path d="M55 64 H64 V70.5 H55 Z M55 75.5 H61 V82 H55 Z" fill="${c}"/>`,
};
