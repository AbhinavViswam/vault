// Generates the app's icon + splash assets from the chosen "Faceted V" mark.
import { writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';

import { KEYS } from './keys.mjs';
import { BG } from './marks.mjs';

const OUT = process.argv[2];
// Chosen mark: V-shaped shield with a keyhole.
const mark = (scale, color = '#fff') =>
  `<g transform="translate(50 52) scale(${scale}) translate(-50 -50)">${KEYS.keyhole(color)}</g>`;

function render(svg, size, file) {
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
  writeFileSync(`${OUT}/${file}`, png);
}

const svg = (body, defs = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><defs>${BG}${defs}</defs>${body}</svg>`;

// Legacy / Play-store icon: full-bleed gradient square (the launcher masks it).
render(svg(`<rect width="100" height="100" fill="url(#bg)"/>${mark(0.95)}`), 1024, 'icon.png');

// Adaptive icon (Android 8+): layers on a 108dp canvas, keep the mark inside the 66dp safe circle.
render(svg(`<rect width="100" height="100" fill="url(#bg)"/>`), 1024, 'android-icon-background.png');
render(svg(mark(0.55)), 1024, 'android-icon-foreground.png');
// Themed icon (Android 13+): the system recolours this single-colour shape.
render(svg(mark(0.55)), 1024, 'android-icon-monochrome.png');

// Splash / in-app brand tile: rounded gradient square with the mark.
render(svg(`<rect width="100" height="100" rx="24" fill="url(#bg)"/>${mark(0.85)}`), 512, 'splash-icon.png');

console.log('assets written to', OUT);
