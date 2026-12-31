// Renders the SEO/brand assets in public/ with Playwright's chromium:
//   favicon.svg (ball on sky and beach), favicon-32.png, apple-touch-icon.png (W●B), og-image.png,
//   plus docs/brand/logo.png (transparent logo for the README).
// Ball and lettering come straight from the menu logo (src/ui/components/logo.ts, main-menu.css),
// fonts from the visual-test copies, so no network is needed.
// Run: node scripts/gen-seo-assets.mjs (output is committed; not part of the build).
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { build } from 'vite';
import { BALL_DEFS, BALL_PANELS, BALL_TOP, logoWord } from '../src/ui/components/logo.ts';

const INK = '#1d2340', SKY = '#5fc8ff', SAND = '#f4d58a';

// ---------- favicon.svg: only the ball, on rounded sky and beach (64×64) ----------
const ball = (cx, cy, size) => {
  const s = size / 100, x = cx - size / 2, y = cy - size / 2;
  return `<circle cx="${cx}" cy="${cy + 1.5}" r="${47.5 * s}" fill="${INK}"/>`   // flat shadow as in the logo
    + `<g transform="translate(${x} ${y}) scale(${s})">${BALL_PANELS}${BALL_TOP}</g>`;
};
const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
<defs><clipPath id="wb-fav"><rect width="64" height="64" rx="14"/></clipPath>${BALL_DEFS}</defs>
<g clip-path="url(#wb-fav)"><rect width="64" height="64" fill="${SKY}"/><rect y="41" width="64" height="23" fill="${SAND}"/>
<ellipse cx="32" cy="48.6" rx="18.75" ry="2.75" fill="rgba(120,80,30,.28)"/></g>
${ball(32, 30.1, 42.5)}
</svg>
`;
writeFileSync('public/favicon.svg', favicon);

// ---------- HTML assets (lettering needs the web fonts and the menu CSS) ----------
const fontsCss = readFileSync('tests/visual/fonts/fonts.css', 'utf8');
const menuCss = readFileSync('src/styles/screens/main-menu.css', 'utf8');
const page = (body, extraCss = '') => `<!doctype html><html><head><meta charset="utf-8"><style>${fontsCss}
:root{--ink:${INK};--sun:#ffd21f}${menuCss}
*,*::before,*::after{animation:none!important;transition:none!important}
html,body{margin:0;background:transparent}
.logo{position:static;transform:none;font-size:inherit}
.logo .w{display:block}
${extraCss}</style></head><body>${body}</body></html>`;

// App icon: drawn at 512 px, scaled losslessly to 180 px. Square and borderless,
// because iOS masks the corners itself (otherwise the mask clips an outline).
// Maskable (Android): the same background to the edges, sun and logo inside the central circle of 80 %.
const appIcon = (px, maskable = false) => page(`<div class="ic${maskable ? ' mask' : ''}"><div class="sun"></div><div class="shadow"></div>
  <div class="logo tight" style="font-size:172px;transform:translate(4px,30px) rotate(-5deg);margin-top:-36px">${logoWord('W●B', 'w1')}</div></div>`, `
.ic{width:512px;height:512px;position:relative;overflow:hidden;display:grid;place-items:center;background:linear-gradient(${SKY} 0 64%,${SAND} 64%);transform:scale(${px / 512});transform-origin:0 0}
.ic .sun{position:absolute;right:58px;top:50px;width:70px;height:70px;border-radius:50%;background:#ffe866;box-shadow:0 0 0 12px rgba(255,232,102,.35)}
.ic .shadow{position:absolute;left:50%;top:76%;width:300px;height:44px;margin-left:-150px;border-radius:50%;background:rgba(120,80,30,.28)}
.logo.tight .w>*{margin:0 -.045em}
.ic.mask .sun{right:116px;top:104px}
.ic.mask .logo{scale:.82}
.ic.mask .shadow{width:240px;margin-left:-120px;top:72%}`);

// OG image: the previous beach scene without the old lettering, with the menu logo on top.
const FIGURES = [{ x: 300, y: 500, scale: 2.4 }, { x: 900, y: 500, scale: 2.4 }];
const figureShadow = (x, y) => `<ellipse cx="${x}" cy="${y + 4}" rx="100" ry="16" fill="rgba(0,0,0,.18)"/>`;
const scene = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" style="position:absolute;inset:0">
<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b4fa8"/><stop offset="1" stop-color="#cfeeff"/></linearGradient>
<radialGradient id="u"><stop offset="0" stop-color="#fff5c8"/><stop offset=".35" stop-color="#ffe182"/><stop offset="1" stop-color="#ffc878" stop-opacity="0"/></radialGradient></defs>
<rect width="1200" height="630" fill="url(#s)"/>
<circle cx="1010" cy="130" r="150" fill="url(#u)"/>
<rect y="380" width="1200" height="40" fill="#3aa6d8"/><rect y="400" width="1200" height="230" fill="#f1d28a"/><rect y="400" width="1200" height="3" fill="rgba(255,255,255,.5)"/>
<path d="M450 308H750M450 360H750" stroke="${INK}" stroke-width="3"/><path d="M450 308V360M750 308V360M500 308V360M550 308V360M600 308V360M650 308V360M700 308V360" stroke="${INK}" stroke-width="1.5"/>
<rect x="442" y="300" width="16" height="200" rx="6" fill="#fff" stroke="${INK}" stroke-width="4"/><rect x="742" y="300" width="16" height="200" rx="6" fill="#fff" stroke="${INK}" stroke-width="4"/>
${FIGURES.map(f => figureShadow(f.x, f.y)).join('')}
<text x="600" y="611" text-anchor="middle" font-family="Fredoka, system-ui, sans-serif" font-weight="700" font-size="36" fill="${INK}">Beach-Volleyball im Browser</text>
</svg>`;
const og = page(`<div class="og">${scene}<canvas id="fig" width="1200" height="630" style="position:absolute;inset:0"></canvas><div class="logo" style="font-size:118px">${logoWord('W●BBLE', 'w1')}${logoWord('BEACH', 'w2')}</div></div>`, `
.og{position:relative;width:1200px;height:630px;overflow:hidden}
.og .logo{position:absolute;left:0;right:0;top:22px;text-align:center;transform:rotate(-4deg)}`);

// README logo: transparent, 2× for sharp display; margin for outline, shadow and tilt.
const readme = page(`<div class="pad"><div class="logo" style="font-size:80px;transform:rotate(-4deg)">${logoWord('W●BBLE', 'w1')}${logoWord('BEACH', 'w2')}</div></div>`, `
.pad{display:inline-block;padding:28px 30px 34px}`);

// ---------- game renderer for the og figures ----------
const figuresBundle = (await build({
  configFile: false, logLevel: 'silent',
  build: { write: false, minify: false, lib: { entry: 'scripts/og-figures.entry.ts', formats: ['iife'], name: 'ogFigures' } },
})).flatMap(r => r.output).find(o => o.type === 'chunk').code;

// ---------- render ----------
const browser = await chromium.launch();
async function shot(html, w, h, out, opts = {}) {
  const p = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: opts.scale ?? 1 });
  await p.route('http://assets.local/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/__fonts__/')) return route.fulfill({ body: readFileSync(`tests/visual/fonts/${url.pathname.slice(11)}`), contentType: 'font/woff2' });
    return route.fulfill({ body: html, contentType: 'text/html' });
  });
  await p.goto('http://assets.local/');
  await p.evaluate(() => document.fonts.ready);
  if (!(await p.evaluate(() => document.fonts.check('80px "Luckiest Guy"')))) throw new Error('Luckiest Guy not loaded');
  if (opts.figures) await p.evaluate(([code, spots]) => { (0, eval)(code); ogFigures.paintOgFigures(document.getElementById('fig'), spots); }, [figuresBundle, FIGURES]);
  const clip = opts.fit ? await p.locator(opts.fit).boundingBox() : undefined;
  writeFileSync(out, await p.screenshot({ omitBackground: true, ...(clip ? { clip } : {}) }));
  await p.close();
}
const svgPage = (px) => `<html><body style="margin:0;background:transparent">${favicon.replace('<svg ', `<svg width="${px}" height="${px}" `)}</body></html>`;
await shot(svgPage(32), 32, 32, 'public/favicon-32.png');
await shot(appIcon(180), 180, 180, 'public/apple-touch-icon.png');
await shot(appIcon(192), 192, 192, 'public/icon-192.png');
await shot(appIcon(512), 512, 512, 'public/icon-512.png');
await shot(appIcon(512, true), 512, 512, 'public/icon-maskable-512.png');
await shot(og, 1200, 630, 'public/og-image.png', { figures: true });
await shot(readme, 1000, 500, 'docs/brand/logo.png', { scale: 2, fit: '.pad' });
await browser.close();
