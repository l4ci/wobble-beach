// Renders public/404.html: the static server 404 page (served by deploy/Caddyfile `handle_errors`, no SPA boot).
// The 0 is the menu logo ball: markup from src/ui/components/logo.ts (ballHtml), CSS read from main-menu.css.
// Copy lives in this file (en/de); language comes from the path prefix /de/ /en/, else the browser language.
// English is the root language (x-default): `html lang`, and the first text when no script runs.
// Run: pnpm gen:not-found writes; pnpm gen:not-found --check fails when public/404.html drifts (part of pnpm check).
import { readFileSync } from 'node:fs';
import { writeOrCheck } from './generated-files.mjs';
import { ballHtml, SPIN } from '../src/ui/components/logo.ts';

const COPY = {
  de: { lang: 'de', title: 'Ball im Aus!', text: 'Diese Seite ist im Sand versunken. Vielleicht hat sie jemand beim Baggern erwischt.', back: 'Zurück ans Netz', href: '/de/' },
  en: { lang: 'en', title: 'Ball out of bounds!', text: 'This page sank into the sand. Maybe someone dug it a bit too hard.', back: 'Back to the net', href: '/en/' },
};

// The ball rules come from the menu CSS, so a menu change shows up as a stale public/404.html in `--check`.
const menuCss = readFileSync('src/styles/screens/main-menu.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/ ?([{};]) ?/g, '$1');
const ballRules = menuCss.match(/\.logo-ball[^{}]*\{[^{}]*\}|@keyframes logo-(?:bob|spin)\{(?:[^{}]*\{[^{}]*\})*\}/g) ?? [];
for (const needed of ['.logo-ball{', '@keyframes logo-bob{', '@keyframes logo-spin{']) {
  if (!ballRules.some(rule => rule.startsWith(needed))) throw new Error(`main-menu.css has no ${needed} rule to copy into the 404 page`);
}
const ballCss = ballRules.join('\n');
const block = c => `<section lang="${c.lang}" data-lang="${c.lang}"><h1>${c.title}</h1><p>${c.text}</p><a class="btn" href="${c.href}">${c.back}</a></section>`;

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>404 · Wobble Beach</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/luckiest-guy-latin.woff2" as="font" type="font/woff2" crossorigin>
<style>
/* Same files as src/styles/fonts (latin subset); public/fonts holds copies because this page is not bundled. */
@font-face{font-family:Fredoka;font-weight:500 700;font-display:swap;src:url(/fonts/fredoka-latin.woff2) format("woff2")}
@font-face{font-family:"Luckiest Guy";font-weight:400;font-display:swap;src:url(/fonts/luckiest-guy-latin.woff2) format("woff2")}
:root{--ink:#1d2340;--sun:#ffd21f}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:16px;font-family:Fredoka,system-ui,sans-serif;color:var(--ink);background:linear-gradient(#8fd3ff 0 55%,#f3e6c8 55%)}
main{background:#fff;border:4px solid var(--ink);border-radius:22px;padding:22px;box-shadow:0 6px 0 var(--ink);max-width:420px;text-align:center}
.code{margin:0;font-family:"Luckiest Guy",Impact,sans-serif;font-size:72px;line-height:1.1;color:#fff;-webkit-text-stroke:.1em var(--ink);paint-order:stroke fill;text-shadow:0 .06em 0 var(--ink)}
h1{margin:8px 0 4px;font-size:22px}p{margin:0 0 16px;font-size:16px;font-weight:500}
.btn{display:inline-block;background:var(--sun);border:3px solid var(--ink);border-radius:999px;padding:8px 22px;font-weight:700;color:var(--ink);text-decoration:none;box-shadow:0 3px 0 var(--ink)}
.btn:focus-visible{outline:3px solid var(--ink);outline-offset:3px}
/* Ball: the .logo-ball rules of src/styles/screens/main-menu.css, read at generation time */
${ballCss}
@media (prefers-reduced-motion:reduce){.logo-ball,.logo-ball .core{animation:none}}
</style></head>
<body><main>
<p class="code" aria-hidden="true">4${ballHtml('nf-ball', 'wb-nf')}4</p>
${block(COPY.en)}
${block(COPY.de)}
</main>
<script>
// Language: /de/ or /en/ prefix, else browser language. Without script both texts show.
(function () {
  var m = /^\\/(de|en)(\\/|$)/.exec(location.pathname);
  var l = m ? m[1] : /^de/i.test(navigator.language || '') ? 'de' : 'en';
  var s = document.querySelectorAll('[data-lang]');
  for (var i = 0; i < s.length; i++) if (s[i].getAttribute('data-lang') !== l) s[i].hidden = true;
  document.documentElement.lang = l;
  // Tap/click spin, same physics as bindLogoSpin in src/ui/components/logo.ts.
  var ball = document.getElementById('nf-ball'), spin = ball.querySelector('.spin');
  var angle = 0, vel = 0, pop = 0, last = 0, run = false;
  function frame(now) {
    var dt = Math.min((now - last) / 1000, 0.05); last = now;
    angle = (angle + vel * dt) % 360; vel = vel * Math.exp(-dt * ${SPIN.friction}); if (vel < ${SPIN.stop}) vel = 0; pop = Math.max(0, pop - dt * 5);
    spin.style.transform = 'rotate(' + angle + 'deg)'; ball.style.scale = String(1 + 0.18 * Math.sin(pop * Math.PI));
    if (vel > 0 || pop > 0) requestAnimationFrame(frame); else run = false;
  }
  ball.addEventListener('pointerdown', function () {
    vel = Math.min(vel + ${SPIN.kick}, ${SPIN.max}); pop = 1;
    if (!run) { run = true; last = performance.now(); requestAnimationFrame(frame); }
  });
})();
</script>
</body></html>
`;
writeOrCheck({ 'public/404.html': html }, 'public/404.html is', 'pnpm gen:not-found');
