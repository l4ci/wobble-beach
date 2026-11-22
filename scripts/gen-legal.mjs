// Renders the static imprint and privacy pages (#1378): public/{impressum,datenschutz,imprint,privacy}/index.html.
// Text: src/i18n/legal/de.ts (binding) and en.ts; markup: legalPageHtml in src/ui/legal/pages.ts; style:
// src/styles/legal.css, inlined. No script: the pages work without JavaScript and need no CSP hash.
// Run: pnpm gen:legal writes; pnpm gen:legal --check fails when a page drifts (part of pnpm check).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { LEGAL_PAGES, legalPageHtml, legalTitle } from '../src/ui/legal/pages.ts';

const ORIGIN = 'https://wobble-beach.gg';
const css = readFileSync('src/styles/legal.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').trim();

const html = page => {
  const alt = LEGAL_PAGES[page.lang === 'de' ? 'en' : 'de'][page.kind];
  return `<!doctype html>
<html lang="${page.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${legalTitle(page)} · Wobble Beach</title>
<link rel="canonical" href="${ORIGIN}${page.path}">
<link rel="alternate" hreflang="${page.lang}" href="${ORIGIN}${page.path}">
<link rel="alternate" hreflang="${alt.lang}" href="${ORIGIN}${alt.path}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>
/* Same files as src/styles/fonts (latin subset); public/fonts holds copies because this page is not bundled. */
@font-face{font-family:Fredoka;font-weight:500 700;font-display:swap;src:url(/fonts/fredoka-latin.woff2) format("woff2")}
@font-face{font-family:"Luckiest Guy";font-weight:400;font-display:swap;src:url(/fonts/luckiest-guy-latin.woff2) format("woff2")}
body{margin:0;background:#f3e6c8}
${css}
</style></head>
<body>${legalPageHtml(page)}</body></html>
`;
};

const pages = Object.values(LEGAL_PAGES).flatMap(byKind => Object.values(byKind));
const fileOf = page => `public${page.path}index.html`;
if (process.argv.includes('--check')) {
  const stale = pages.filter(page => { try { return readFileSync(fileOf(page), 'utf8') !== html(page); } catch { return true; } });
  if (stale.length) { console.error(`${stale.map(fileOf).join(', ')} stale: run pnpm gen:legal`); process.exit(1); }
  console.log('legal pages are up to date');
} else {
  for (const page of pages) { mkdirSync(`public${page.path}`, { recursive: true }); writeFileSync(fileOf(page), html(page)); }
}
