import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { assetPort } from './asset-port.mjs';

const server = await createServer({ configFile: false, logLevel: 'error', server: {
  host: '127.0.0.1', port: assetPort('body-parts'), strictPort: true, hmr: false,
}, optimizeDeps: { noDiscovery: true, entries: [] } });
await server.listen();
const browser = await chromium.launch();
after(async () => { await browser.close(); await server.close(); });
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/asset-item.html`);

test('freckles stay inside every deformed body and the canonical thumbnail', async () => {
  const result = await page.evaluate(async () => {
    const { freckles } = await import('/src/render/skins/parts/freckles.ts');
    const { PALETTES } = await import('/src/data/colors.ts');
    const { drawPartPass } = await import('/src/render/skins/part-pass.ts');
    const { buildBodyPath } = await import('/src/render/skins/body.ts');
    const { HEAD_SHAPES } = await import('/src/render/skins/head-shapes.ts');
    const { anchorFrames, blobGeometry } = await import('/src/render/skins/geometry.ts');
    const { SHEET_STATES } = await import('/src/render/skins/sheet.ts');
    const { drawItemThumb } = await import('/src/render/skins/thumbnail.ts');
    const canvas = size => {
      const c = document.createElement('canvas'); c.width = c.height = size;
      return c.getContext('2d', { willReadFrequently: true });
    };
    const ink = canvas(200), mask = canvas(200), issues = [];
    const states = [...SHEET_STATES, ...[-12, 12].map(sway => ({ label: `narrow/${sway}`, wob: -0.28, sway, shrinkT: 55 }))];
    let cases = 0, maxOutside = 0;
    for (const state of states) for (const shape of Object.values(HEAD_SHAPES)) for (const idx of [0, 1]) for (const zoom of [0.55, 1, 2]) {
      const g = blobGeometry({ ...state, wobT: 0 }, 0, 0);
      const frame = anchorFrames(g, 0, 0, idx, PALETTES.Orange, 0)['eye-line'];
      for (const ctx of [ink, mask]) {
        ctx.resetTransform(); ctx.clearRect(0, 0, 200, 200); ctx.setTransform(zoom, 0, 0, zoom, 100, 195);
      }
      mask.save(); mask.scale(g.sx * g.shr, g.sy * g.shr); buildBodyPath(mask, g, shape); mask.fill(); mask.restore();
      drawPartPass(ink, freckles, frame, 'front', { g, shape, x: 0, y: 0 });
      const a = ink.getImageData(0, 0, 200, 200).data, b = mask.getImageData(0, 0, 200, 200).data;
      let outside = 0, visible = 0;
      for (let n = 3; n < a.length; n += 4) {
        if (a[n] > 0) visible++;
        if (a[n] > 0 && b[n] === 0) outside++;
      }
      maxOutside = Math.max(maxOutside, outside); cases++;
      if (outside || !visible) issues.push({ state: state.label, shape: shape.id, idx, zoom, outside, visible });
    }
    for (const size of [32, 64, 128]) {
      const ctx = canvas(size);
      drawItemThumb(ctx, size, 'freckles', PALETTES.Orange);
      const worn = ctx.getImageData(0, 0, size, size).data;
      // Same crop, body and face; omit only the product ink.
      const draw = freckles.draw;
      try {
        freckles.draw = () => {}; ctx.clearRect(0, 0, size, size);
        drawItemThumb(ctx, size, 'freckles', PALETTES.Orange);
      } finally { freckles.draw = draw; }
      const bare = ctx.getImageData(0, 0, size, size).data;
      let outside = 0, changed = 0;
      for (let n = 0; n < worn.length; n += 4) {
        if (worn[n + 3] > 0 && bare[n + 3] === 0) outside++;
        if (worn[n] !== bare[n] || worn[n + 1] !== bare[n + 1] || worn[n + 2] !== bare[n + 2]) changed++;
      }
      cases++; maxOutside = Math.max(maxOutside, outside);
      if (outside || !changed) issues.push({ size, outside, changed });
    }
    // Measure the uncut group at 4px/world-px, independent of body clipping.
    const ctx = canvas(200); ctx.setTransform(4, 0, 0, 4, 100, 80);
    freckles.draw(ctx, { x: 0, y: 0, rot: 0, scale: 1, facing: 1, palette: PALETTES.Orange, gaze: 0 });
    const dots = ctx.getImageData(0, 0, 200, 200).data;
    let x0 = 200, x1 = 0, area = 0;
    for (let y = 0; y < 200; y++) for (let x = 0; x < 200; x++) {
      const alpha = dots[(y * 200 + x) * 4 + 3];
      if (alpha) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); area += alpha / 255 / 16; }
    }
    return { cases, maxOutside, issues, width: (x1 - x0) / 4, area };
  });
  console.log(JSON.stringify(result));
  assert.equal(result.issues.length, 0, `freckle pixels outside body or empty: ${JSON.stringify(result.issues.slice(0, 3))}`);
  // Main measured 41px wide and 92.91px² of ink. Keep the smaller group legible.
  assert.ok(result.width >= 30 && result.width <= 35, `freckle spread: ${result.width}px`);
  assert.ok(result.area >= 50 && result.area <= 70, `freckle dot area: ${result.area}px²`);
});
