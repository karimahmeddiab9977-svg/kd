// Renders the KD wordmark (vector paths from src/ui/Logo.tsx) to PNG icons with the preinstalled Chromium.
// Brand: ivory letters (#DDDCC5), burgundy counter (#611427) on deep charcoal slate (#1D2326).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = createRequire(process.execPath.replace(/bin\/node$/, 'lib/node_modules/'))('playwright')); }

const src = readFileSync(new URL('../src/ui/Logo.tsx', import.meta.url), 'utf8');
const get = (n) => src.match(new RegExp(`${n} = '([^']+)'`))[1];
const [K, D, C] = ['LOGO_K', 'LOGO_D', 'LOGO_COUNTER'].map(get);
mkdirSync('public/icons', { recursive: true });

// logoW: wordmark width in a 512 box. Maskable icons keep it inside the 80% safe circle (≤ ~367 wide).
const svg = (size, { rounded, logoW }) => {
  const s = logoW / 1610, h = 800 * s, x = (512 - logoW) / 2, y = (512 - h) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#242b2e"/><stop offset="1" stop-color="#171c1e"/></linearGradient></defs>
  <rect width="512" height="512" rx="${rounded ? 112 : 0}" fill="url(#bg)"/>
  <g transform="translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${s.toFixed(5)}) translate(-200 -200)">
    <path d="${K}" fill="#dddcc5"/><path d="${D}" fill="#dddcc5"/><path d="${C}" fill="#611427"/>
  </g>
</svg>`;
};

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const [name, size, opts] of [
  ['icon-192', 192, { rounded: true, logoW: 330 }],
  ['icon-512', 512, { rounded: true, logoW: 330 }],
  ['maskable-512', 512, { rounded: false, logoW: 300 }],
  ['apple-touch-icon', 180, { rounded: false, logoW: 320 }],
]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg(size, opts)}</body></html>`);
  await page.screenshot({ path: `public/icons/${name}.png`, omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
}
await browser.close();
writeFileSync('public/icons/icon.svg', svg(512, { rounded: true, logoW: 330 }));
// also export the bare wordmark for docs / other uses
writeFileSync('public/icons/wordmark.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="200 200 1610 800"><path d="${K}" fill="#1d2326"/><path d="${D}" fill="#1d2326"/><path d="${C}" fill="#611427"/></svg>`);
console.log('icons written');
