import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { assetPort } from './asset-port.mjs';
const server = await createServer({ configFile: false, logLevel: 'error', server: {
  host: '127.0.0.1', port: assetPort('santa-beard'), strictPort: true, hmr: false, watch: null,
}, optimizeDeps: { noDiscovery: true, entries: [] } });
await server.listen();
const browser = await chromium.launch();
after(async () => { await browser.close(); await server.close(); });
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/asset-item.html`);
await page.waitForFunction(() => window.__ready === true);
test('Santa beard is wide, long and full at court, inventory and large preview sizes', async () => {
  const measurements = await page.evaluate(async () => {
    const { santabeard } = await import('/src/render/skins/parts/santabeard.ts');
    const { PALETTES } = await import('/src/data/colors.ts');
    const rows = [];
    for (const scale of [0.55, 1, 1.6]) for (const facing of [1, -1]) for (const expression of ['neutral', 'jump', 'smash', 'lost', 'cheer']) {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 240;
      santabeard.draw(canvas.getContext('2d'), { x: 120, y: 90, rot: 0, scale, facing, expression, gaze: 0, palette: PALETTES.Orange });
      const data = canvas.getContext('2d').getImageData(0, 0, 240, 240).data;
      let x0 = 240, x1 = 0, y0 = 240, y1 = 0, white = 0;
      for (let y = 0; y < 240; y++) for (let x = 0; x < 240; x++) {
        const n = (y * 240 + x) * 4;
        if (data[n + 3] > 40) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }
        if (data[n] >= 240 && data[n + 1] >= 235 && data[n + 2] >= 225 && data[n + 3] >= 240) white++;
      }
      rows.push({ scale, facing, expression, width: x1 - x0, height: y1 - y0, white });
    }
    return rows;
  });
  console.log(JSON.stringify(measurements));
  for (const row of measurements) {
    assert.ok(row.width >= 48 * row.scale - 1, `beard too narrow: ${JSON.stringify(row)}`);
    assert.ok(row.height >= 38 * row.scale - 1, `beard too short: ${JSON.stringify(row)}`);
    assert.ok(row.white >= 900 * row.scale ** 2, `beard too hollow: ${JSON.stringify(row)}`);
  }
});

test('the canonical 64px wardrobe crop contains all the white beard fur', async () => {
  const whiteBorder = await page.evaluate(async () => {
    const { drawItemThumb } = await import('/src/render/skins/thumbnail.ts');
    const { PALETTES } = await import('/src/data/colors.ts');
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d'); drawItemThumb(ctx, 64, 'santabeard', PALETTES.Orange);
    const data = ctx.getImageData(0, 0, 64, 64).data;
    let white = 0;
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (x === 0 || x === 63 || y === 0 || y === 63) {
      const n = (y * 64 + x) * 4;
      if (data[n] >= 240 && data[n + 1] >= 235 && data[n + 2] >= 225 && data[n + 3] >= 240) white++;
    }
    return white;
  });
  assert.equal(whiteBorder, 0, 'white fur must not be cropped at a thumbnail edge');
});


test('every beard follows facing and stays within the deformed figure silhouette', async () => {
  const result = await page.evaluate(async () => {
    const { PARTS } = await import('/src/render/skins/registry.ts');
    const { PALETTES } = await import('/src/data/colors.ts');
    const { drawPartPass } = await import('/src/render/skins/part-pass.ts');
    const { buildBodyPath } = await import('/src/render/skins/body.ts');
    const { HEAD_SHAPES } = await import('/src/render/skins/head-shapes.ts');
    const { anchorFrames, blobGeometry } = await import('/src/render/skins/geometry.ts');
    const { SHEET_STATES } = await import('/src/render/skins/sheet.ts');
    const ids = ['santabeard', 'walrus', 'handlebar', 'pencil', 'chevron', 'fumanchu'];
    const canvas = () => { const c = document.createElement('canvas'); c.width = c.height = 180; return c.getContext('2d', { willReadFrequently: true }); };
    const ink = canvas(), mask = canvas(), issues = [], directions = [];
    for (const id of ids) {
      // A side-view beard must change when facing flips around its own mouth anchor.
      for (const expression of ['neutral', 'jump', 'smash', 'lost', 'cheer']) {
      const rasters = [];
      for (const facing of [1, -1]) {
        ink.setTransform(1, 0, 0, 1, 0, 0); ink.clearRect(0, 0, 180, 180);
        PARTS[id].draw(ink, { x: 90, y: 90, rot: 0, scale: 1, facing, expression, gaze: 0, palette: PALETTES.Orange });
        rasters.push(ink.getImageData(0, 0, 180, 180).data);
      }
      let changed = 0;
      for (let n = 3; n < rasters[0].length; n += 4) if (rasters[0][n] !== rasters[1][n]) changed++;
      let weight = 0, sumX = 0, sumY = 0, sumXX = 0, sumXY = 0, tipWeight = 0, tipSumX = 0;
      for (let y = 0; y < 180; y++) for (let x = 0; x < 180; x++) {
        const w = rasters[0][(y * 180 + x) * 4 + 3], dx = x + 0.5 - 90, dy = y + 0.5 - 90;
        if (dy >= 30) { tipWeight += w; tipSumX += w * dx; }
        weight += w; sumX += w * dx; sumY += w * dy; sumXX += w * dx * dx; sumXY += w * dx * dy;
      }
      const centerX = sumX / weight;
      const slope = (sumXY / weight - centerX * sumY / weight) / (sumXX / weight - centerX ** 2);
      directions.push({ id, expression, changed, centerX, slope, tipX: tipSumX / tipWeight });
      }
      for (const state of SHEET_STATES) for (const shape of Object.values(HEAD_SHAPES)) for (const idx of [0, 1]) for (const expression of ['neutral', 'jump', 'smash', 'lost', 'cheer']) for (const zoom of [0.55, 1.5]) {
        const g = blobGeometry({ ...state, wobT: 0 }, 0, 0);
        const f = anchorFrames(g, 0, 0, idx, PALETTES.Orange, 0, expression).mouth;
        for (const ctx of [ink, mask]) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, 180, 180); ctx.setTransform(zoom, 0, 0, zoom, 90, 170); }
        mask.save(); mask.scale(g.sx * g.shr, g.sy * g.shr); buildBodyPath(mask, g, shape); mask.fill(); mask.restore();
        drawPartPass(ink, PARTS[id], f, 'front', { g, shape, x: 0, y: 0 });
        const a = ink.getImageData(0, 0, 180, 180).data, b = mask.getImageData(0, 0, 180, 180).data;
        let outside = 0, visible = 0;
        for (let n = 3; n < a.length; n += 4) { if (a[n] > 0) visible++; if (a[n] > 0 && b[n] === 0) outside++; }
        if (outside || !visible) issues.push({ id, state: state.label, shape: shape.id, idx, expression, zoom, outside, visible });
      }
    }
    return { directions, issues };
  });
  console.log(JSON.stringify({ directions: result.directions, outsideCases: result.issues.length, examples: result.issues.slice(0, 3) }));
  for (const row of result.directions) {
    assert.ok(row.changed > 10, `front-facing beard: ${JSON.stringify(row)}`);
    assert.ok(row.centerX > 0.4, `beard must shift toward the face direction: ${JSON.stringify(row)}`);
    if (row.id === 'santabeard') assert.ok(row.tipX > 2, `full beard tip must lean forward: ${JSON.stringify(row)}`);
    else assert.ok(row.slope < -0.04, `moustache must tilt toward the face direction: ${JSON.stringify(row)}`);
  }
  assert.equal(result.issues.length, 0, `beard pixels outside figure: ${JSON.stringify(result.issues.slice(0, 3))}`);
});

test('every beard variant stays inside the canonical wardrobe thumbnail silhouette', async () => {
  const result = await page.evaluate(async () => {
    const { PARTS } = await import('/src/render/skins/registry.ts');
    const { ITEMS } = await import('/src/data/items.ts');
    const { drawItemThumb } = await import('/src/render/skins/thumbnail.ts');
    const { PALETTES } = await import('/src/data/colors.ts');
    const ids = ['santabeard', 'walrus', 'handlebar', 'pencil', 'chevron', 'fumanchu'];
    const issues = []; let cases = 0;
    for (const item of ITEMS.filter(i => ids.includes(i.part))) for (const size of [64, 128]) {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d');
      drawItemThumb(ctx, size, item.id, PALETTES.Orange);
      const worn = ctx.getImageData(0, 0, size, size).data;
      // Keep the canonical item crop and body; omit only this product's ink.
      const part = PARTS[item.part], draw = part.draw;
      try {
        part.draw = () => {}; ctx.clearRect(0, 0, size, size);
        drawItemThumb(ctx, size, item.id, PALETTES.Orange);
      } finally { part.draw = draw; }
      const bare = ctx.getImageData(0, 0, size, size).data;
      let outside = 0;
      for (let n = 3; n < worn.length; n += 4) if (worn[n] > 0 && bare[n] === 0) outside++;
      if (outside) issues.push({ item: item.id, size, outside });
      cases++;
    }
    return { cases, issues };
  });
  assert.equal(result.cases, 74);
  assert.deepEqual(result.issues, []);
});
