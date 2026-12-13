// Renders the static imprint and privacy pages (#1378): public/{impressum,datenschutz,imprint,privacy}/index.html.
// Text: src/i18n/legal/de.ts (binding) and en.ts; markup: legalPageHtml in src/ui/legal/pages.ts; style:
// src/styles/legal.css, inlined. No script: the pages work without JavaScript and need no CSP hash.
// Run: pnpm gen:legal writes; pnpm gen:legal --check fails when a page drifts (part of pnpm check).
import { readFileSync } from 'node:fs';
import { writeOrCheck } from './generated-files.mjs';
import { LEGAL_PAGES, legalAlternates, legalPageHtml, legalTitle } from '../src/ui/legal/pages.ts';

const ORIGIN = 'https://wobble-beach.gg';
const css = readFileSync('src/styles/legal.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').trim();

const html = page => {
  return `<!doctype html>
<html lang="${page.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${legalTitle(page)} · Wobble Beach</title>
<link rel="canonical" href="${ORIGIN}${page.path}">
${legalAlternates(page, ORIGIN).map(alt => `<link rel="alternate" hreflang="${alt.lang}" href="${alt.href}">`).join('\n')}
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
writeOrCheck(Object.fromEntries(pages.map(page => [`public${page.path}index.html`, html(page)])), 'legal pages are', 'pnpm gen:legal');
