// Renders public/*.png from the SVG/HTML below with Playwright's chromium.
// Run: node scripts/gen-seo-assets.mjs (output is committed; not part of the build).
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const icon = readFileSync('public/favicon.svg', 'utf8');
const wobble = (x, y, s, fill) => `<g transform="translate(${x} ${y}) scale(${s})">
<ellipse cx="0" cy="62" rx="52" ry="9" fill="rgba(0,0,0,.18)"/>
<path d="M-48 40Q-52-30 0-44Q52-30 48 40Q0 62-48 40Z" fill="${fill}" stroke="#1d2340" stroke-width="5"/>
<circle cx="-17" cy="-6" r="13" fill="#fff" stroke="#1d2340" stroke-width="4"/><circle cx="17" cy="-6" r="13" fill="#fff" stroke="#1d2340" stroke-width="4"/>
<circle cx="-14" cy="-4" r="5.5" fill="#1d2340"/><circle cx="20" cy="-4" r="5.5" fill="#1d2340"/>
<path d="M-14 22q14 12 28 0" fill="none" stroke="#1d2340" stroke-width="5" stroke-linecap="round"/></g>`;
const og = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b4fa8"/><stop offset="1" stop-color="#cfeeff"/></linearGradient>
<radialGradient id="u"><stop offset="0" stop-color="#fff5c8"/><stop offset=".35" stop-color="#ffe182"/><stop offset="1" stop-color="#ffc878" stop-opacity="0"/></radialGradient></defs>
<rect width="1200" height="630" fill="url(#s)"/>
<circle cx="1010" cy="130" r="150" fill="url(#u)"/>
<rect y="380" width="1200" height="40" fill="#3aa6d8"/><rect y="400" width="1200" height="230" fill="#f1d28a"/><rect y="400" width="1200" height="3" fill="rgba(255,255,255,.5)"/>
<path d="M450 308H750M450 360H750" stroke="#1d2340" stroke-width="3"/><path d="M450 308V360M750 308V360M500 308V360M550 308V360M600 308V360M650 308V360M700 308V360" stroke="#1d2340" stroke-width="1.5"/>
<rect x="442" y="300" width="16" height="200" rx="6" fill="#fff" stroke="#1d2340" stroke-width="4"/><rect x="742" y="300" width="16" height="200" rx="6" fill="#fff" stroke="#1d2340" stroke-width="4"/>
${wobble(300, 470, 1.6, '#ffd34d')}${wobble(900, 470, 1.6, '#ff7a6b')}
<text x="600" y="190" text-anchor="middle" font-family="'Luckiest Guy', Impact, 'Arial Black', sans-serif" font-size="150" fill="#fff" stroke="#1d2340" stroke-width="12" paint-order="stroke" letter-spacing="4">WOBBLE BEACH</text>
<text x="600" y="255" text-anchor="middle" font-family="Fredoka, system-ui, sans-serif" font-weight="700" font-size="44" fill="#1d2340">Beach-Volleyball im Browser</text>
</svg>`;

const browser = await chromium.launch();
async function shot(markup, w, h, out) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  await page.setContent(`<html><body style="margin:0;background:transparent">${markup}</body></html>`);
  await page.evaluate(() => document.fonts.ready);
  writeFileSync(out, await page.screenshot({ omitBackground: true }));
  await page.close();
}
const sized = (px) => icon.replace('<svg ', `<svg width="${px}" height="${px}" `);
await shot(sized(32), 32, 32, 'public/favicon-32.png');
await shot(sized(180), 180, 180, 'public/apple-touch-icon.png');
await shot(og, 1200, 630, 'public/og-image.png');
await browser.close();
