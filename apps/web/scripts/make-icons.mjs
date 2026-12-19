/**
 * Draws the app icons into apps/web/public/. Run after changing the logo:
 *
 *   node apps/web/scripts/make-icons.mjs
 *
 * The letter is drawn as shapes, not text, so the icon looks the same on every phone
 * (a phone without the Space Grotesk font would otherwise draw a different "h").
 * Uses sharp from the API workspace (already installed by `npm install` at the repo root).
 */
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const out = (name) => fileURLToPath(new URL(`../public/${name}`, import.meta.url));

/** Navy background, a little lighter at the top left (team logo, 19 Dec 2026). */
const BG = `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">` +
  `<stop offset="0" stop-color="#1B2C5A"/><stop offset="1" stop-color="#121D3B"/></linearGradient></defs>`;

/** The mark on a 1024 × 1024 grid: a white "h" with a curled top, drawn as round-capped lines. */
const MARK = `<g fill="none" stroke="#FFFFFF" stroke-width="48" stroke-linecap="round" stroke-linejoin="round">` +
  `<path d="M515 755V377A110 110 0 0 0 295 377A98 98 0 0 0 381 469"/>` +
  `<path d="M515 597A106.5 106.5 0 0 1 728 597V755"/></g>`;

/**
 * @param rounded  true: rounded square with transparent corners ("any" icon, favicon).
 *                 false: full-bleed square, for maskable and Apple icons (the phone cuts its own shape).
 * @param scale    size of the mark; maskable icons keep it inside the central safe circle (radius 40 %).
 */
function svg({ rounded, scale }) {
  const t = 512 * (1 - scale);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">${BG}` +
    `<rect width="1024" height="1024" ${rounded ? 'rx="224"' : ''} fill="url(#bg)"/>` +
    `<g transform="translate(${t} ${t}) scale(${scale})">${MARK}</g></svg>`;
}

const png = (source, size, name) =>
  sharp(Buffer.from(source), { density: 72 * (size / 1024) * 2 }).resize(size, size).png().toFile(out(name));

const any = svg({ rounded: true, scale: 1 });
await writeFile(out('icon.svg'), any + '\n');
await png(any, 192, 'icon-192.png');
await png(any, 512, 'icon-512.png');
await png(svg({ rounded: false, scale: 0.8 }), 512, 'icon-maskable-512.png');
await png(svg({ rounded: false, scale: 1 }), 180, 'apple-touch-icon.png');
// Link preview card (WhatsApp, Telegram, Facebook, X): 1200 × 630, the mark on navy, no words,
// so it stays right when the app is renamed (the name comes from the page title instead).
const OG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630">${BG}` +
  `<rect width="1200" height="630" fill="url(#bg)"/>` +
  `<circle cx="1040" cy="120" r="210" fill="#FFFFFF" fill-opacity="0.05"/><circle cx="150" cy="560" r="170" fill="#FFFFFF" fill-opacity="0.04"/>` +
  `<rect x="395" y="110" width="410" height="410" rx="96" fill="#FFFFFF" fill-opacity="0.06"/>` +
  `<g transform="translate(395 110) scale(0.4)">${MARK}</g></svg>`;
await sharp(Buffer.from(OG), { density: 144 }).resize(1200, 630).png().toFile(out('og-image.png'));
console.log('Icons and the link preview card written to apps/web/public/');
