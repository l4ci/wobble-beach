// Native Canvas contract checks for the contact-sheet pipeline; no screenshot tolerance.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';
import { assetPort } from './asset-port.mjs';
import { chromium } from '@playwright/test';
import { PNG } from 'pngjs';
import { writeSheetResult } from '../../scripts/asset-sheet-report.mjs';

const server = await createServer({ configFile: false, logLevel: 'error', server: {
  host: '127.0.0.1', port: assetPort('sheet'), strictPort: true, hmr: false, watch: null,
}, optimizeDeps: { noDiscovery: true, entries: [] } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/asset-sheet.html`);
  await page.waitForFunction(() => window.__ready);
  const result = await page.evaluate(async () => {
    const { PARTS } = await import('/src/render/skins/registry.ts');
    const { ITEMS } = await import('/src/data/items.ts');
    const { HEAD_SHAPES } = await import('/src/render/skins/head-shapes.ts');
    const { renderSheet } = await import('/src/render/skins/sheet.ts');
    const original = PARTS.cap.draw;
    const diagnostics = {};
    try {
      // Fits the slot, but deliberately never mirrors its right-side rectangle.
      PARTS.cap.draw = (ctx, f) => { ctx.fillStyle = f.tint?.fill ?? '#123456'; ctx.fillRect(f.x + 4, f.y - 8, 12, 8); };
      diagnostics.asymmetric = window.__sheet('cap');
      // Fully outside the frame in both directions, independently of mirror errors.
      PARTS.cap.draw = (ctx, f) => ctx.fillRect(f.x + 80, f.y, 4, 4);
      diagnostics.outside = window.__sheet('cap');
      // Verify variants are checked, not only the base item.
      PARTS.cap.draw = (ctx, f) => { ctx.fillStyle = f.tint?.fill ?? '#123456'; ctx.fillRect(f.x + (f.tint ? 80 : -4), f.y, 8, 8); };
      diagnostics.variantOutside = window.__sheet('cap');
      // Symmetric drawing under a nonzero sway must use the same deformation phase.
      PARTS.cap.draw = (ctx, f) => {
        ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
        ctx.fillStyle = f.tint?.fill ?? '#123456'; ctx.fillRect(-5, -8, 10, 8); ctx.restore();
      };
      diagnostics.symmetric = window.__sheet('cap');
      PARTS.cap.draw = (ctx, f) => { ctx.fillStyle = f.tint?.fill ?? '#123456'; ctx.fillRect(f.x - 20, f.y + 12, 40, 6); };
      diagnostics.face = window.__sheet('cap');
      PARTS.cap.draw = (ctx, f) => { ctx.fillStyle = '#123456'; ctx.fillRect(f.x - 5, f.y - 8, 10, 8); };
      diagnostics.weakColor = window.__sheet('cap');
      PARTS.cap.draw = (ctx, f) => {
        ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
        ctx.fillStyle = f.tint?.fill ?? '#123456'; ctx.fillRect(-12, f.rot ? 18 : -8, 24, 8); ctx.restore();
      };
      diagnostics.warningOnly = window.__sheet('cap');
      PARTS.cap.draw = () => {};
      diagnostics.empty = window.__sheet('cap');
    } finally { PARTS.cap.draw = original; }
    const cap = renderSheet('cap');
    return { diagnostics, width: cap.canvas.width, height: cap.canvas.height,
      expectedTiles: 7 + 1 + Object.keys(HEAD_SHAPES).length - 1 + ITEMS.filter(i => i.part === 'cap').length - 1,
      tiles: cap.tiles, metrics: cap.metrics, roundeyes: window.__sheet('roundeyes') };
  });
  // Persist only measurements, never PNG/base64 data.
  const summary = { width: result.width, height: result.height, tiles: result.tiles?.length,
    asymmetric: result.diagnostics.asymmetric.issues, metrics: result.metrics };
  mkdirSync('tmp/asset-sheets', { recursive: true });
  writeFileSync('tmp/asset-sheets/tracer.json', JSON.stringify(summary, null, 2) + '\n');
  assert.ok(result.diagnostics.asymmetric.ok, 'fixture must render through the real bridge');
  assert.ok(result.diagnostics.asymmetric.issues.some(i => i.messages.some(m => /Spiegel/.test(m))), 'an unmirrored in-frame part must fail the mirror rule');
  assert.ok(result.diagnostics.outside.issues.some(i => i.messages.some(m => /Slot-Rahmen/.test(m))), 'outside part must fail frame rule');
  assert.ok(result.diagnostics.variantOutside.issues.some(i => i.item.includes(':') && i.messages.some(m => /Slot-Rahmen/.test(m))), 'every variant must pass the frame rule');
  assert.ok(!result.diagnostics.symmetric.issues.some(i => i.messages.some(m => /Spiegel/.test(m))), 'registered symmetric geometry must not produce an idle-phase mirror error');
  assert.ok(result.diagnostics.empty.issues.length > 0, 'empty part must fail');
  assert.equal(result.tiles?.length, result.expectedTiles, 'compact strip contains each state, opposite facing, additional shape and variant once');
  assert.ok(result.width <= 1920 && result.height < 1200, 'strip wraps within a readable PR image');
  for (const [name, expected] of [['asymmetric', 1], ['outside', 1], ['variantOutside', 1], ['symmetric', 0], ['empty', 1]]) {
    const messages = [], output = { log: s => messages.push(s), error: s => messages.push(s), warn: s => messages.push(s) };
    const file = `tmp/asset-sheets/fixture-${name}.png`;
    assert.equal(writeSheetResult(result.diagnostics[name], file, output), expected, `${name}: CLI exit status`);
    assert.equal(readFileSync(file).subarray(1, 4).toString(), 'PNG', `${name}: PNG must be written before reporting failure`);
    if (name === 'asymmetric') assert.ok(messages.some(s => /FEHLER cap.*Spiegel-Abweichung 100/.test(s)), 'CLI diagnostic names rule, item and percentage');
  }
  assert.ok(result.diagnostics.face.issues.some(i => i.messages.some(m => /Ruhe-Gesicht/.test(m))), 'in-frame mirrored accessory covering resting face must fail specifically on face coverage');
  assert.ok(!result.diagnostics.face.issues.some(i => i.messages.some(m => /Slot-Rahmen|Spiegel/.test(m))), 'face fixture independently passes frame and mirror');
  assert.ok(result.diagnostics.weakColor.issues.some(i => i.messages.some(m => /Farb/.test(m))), 'unchanged sold variant must fail color rule');
  assert.equal(result.diagnostics.warningOnly.issues.length, 0, 'extreme coverage must not become a hard error');
  assert.ok(result.diagnostics.warningOnly.warnings.some(m => /Extrem-Gesicht.*%/.test(m)), 'extreme face warning has an actual percentage');
  assert.ok(result.diagnostics.warningOnly.warnings.some(m => /Körperkontakt.*%/.test(m)), 'body contact is advisory with an actual percentage');
  const warningMessages = [], warningOutput = Object.fromEntries(['log', 'warn', 'error'].map(k => [k, s => warningMessages.push(s)]));
  assert.equal(writeSheetResult(result.diagnostics.warningOnly, 'tmp/asset-sheets/fixture-warning-only.png', warningOutput), 0, 'warning-only CLI status');
  const warningPixels = PNG.sync.read(readFileSync('tmp/asset-sheets/fixture-warning-only.png')).data;
  let amberTextPixels = 0;
  for (let n = 0; n < warningPixels.length; n += 4) if (warningPixels[n] === 138 && warningPixels[n + 1] === 83 && warningPixels[n + 2] === 0 && warningPixels[n + 3] === 255) amberTextPixels++;
  assert.ok(amberTextPixels > 0, 'warning text must appear as actual amber pixels in the written PNG');
  assert.ok(warningMessages.some(s => /WARNUNG.*Extrem-Gesicht/.test(s)), 'warning-only terminal diagnostic');
  for (const name of ['face', 'weakColor']) assert.equal(writeSheetResult(result.diagnostics[name], `tmp/asset-sheets/fixture-${name}.png`, warningOutput), 1, `${name}: CLI exit 1`);
  assert.ok(!result.roundeyes.issues.some(i => i.messages.some(m => /Spiegel/.test(m))), 'round eyes must mirror their actual alpha contour in every expression');
  console.log(JSON.stringify(summary));
} finally { await browser?.close(); await server.close(); }
